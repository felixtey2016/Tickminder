import {monthlyAllowance} from './monthly-allowance';
import type {Account} from './auth';
import {operationalStudentVisible} from './group-data';
import {learningDb} from './learning-server';
import {isOwnerAccount,OWNER_EMAIL} from './owner';
import {adminPermissionPredicate} from './admin-permission-access';
import {accountSessionPredicate,transferAccountSession} from './account-session';

const invoiceReadGrants=new WeakMap<object,string>();
type ParentReadCapability={studentId:string;studentName:string;scope:{sql:string;args:unknown[]}};
const parentReadGrants=new WeakMap<object,ParentReadCapability>();
import {BillingError,parseIncludedSessions,DEFAULT_BILLING_POLICY,billingDate,billingMonth,malaysiaDate,parseBillingAmount,policyOnDate,rateOnDate,billHourlyCents,roundRatioCents,type BillingContext,type BillingPolicy,type BillingRate,type BillingRateResponse,type BillingLine,type BillingPreview,type BillingSummary} from './billing';

const ownerSql=`EXISTS(SELECT 1 FROM accounts ba JOIN tuition_groups bg ON bg.id=? AND bg.active=1 WHERE ba.id=? AND ba.role='admin' AND ba.disabled_at IS NULL AND lower(trim(ba.email))=? AND substr(ba.id,1,6)<>'local:' AND NOT EXISTS(SELECT 1 FROM local_credentials lc WHERE lc.account_id=ba.id AND lc.must_change_password=1))`;
const managerSql=`EXISTS(SELECT 1 FROM accounts ba JOIN tuition_groups bg ON bg.id=? AND bg.active=1 WHERE ba.id=? AND ba.role='admin' AND ba.disabled_at IS NULL AND ((lower(trim(ba.email))=? AND substr(ba.id,1,6)<>'local:') OR (ba.group_id=bg.id AND bg.chief_admin_id=ba.id)) AND NOT EXISTS(SELECT 1 FROM local_credentials lc WHERE lc.account_id=ba.id AND lc.must_change_password=1))`;
const str=(v:unknown)=>typeof v==='string'?v.trim():'';
function context(actor:Account){if((actor.role!=='admin'&&!(actor.role==='parent'&&parentReadGrants.has(actor)))||!actor.groupId||!/^[a-z0-9-]{1,64}$/.test(actor.groupId))throw new BillingError('没有权限查看或修改财务资料',403);return{group:actor.groupId,args:[actor.groupId,actor.id,OWNER_EMAIL]};}
function readAuthority(actor:Account){const c=context(actor),session=accountSessionPredicate(actor),parent=parentReadGrants.get(actor);if(parent)return parent.scope;if(isOwnerAccount(actor))return{sql:`(${ownerSql}) AND (${session.sql})`,args:[...c.args,...session.args]};const permission=adminPermissionPredicate(actor,invoiceReadGrants.get(actor)||'fees.view');return{sql:`EXISTS(SELECT 1 FROM accounts fee_actor JOIN tuition_groups fee_group ON fee_group.id=fee_actor.group_id AND fee_group.active=1 WHERE fee_actor.id=? AND fee_actor.group_id=? AND fee_actor.role='admin' AND fee_actor.disabled_at IS NULL AND NOT EXISTS(SELECT 1 FROM local_credentials fee_credential WHERE fee_credential.account_id=fee_actor.id AND fee_credential.must_change_password=1)) AND (${permission.sql}) AND (${session.sql})`,args:[actor.id,c.group,...permission.args,...session.args]};}
async function read<T>(actor:Account,sql:string,...args:unknown[]):Promise<T[]>{const permission=readAuthority(actor);return(await learningDb().prepare(`SELECT * FROM (${sql}) WHERE ${permission.sql}`).bind(...args,...permission.args).all<T>()).results||[];}
export async function requireBillingViewer(actor:Account){const c=context(actor),permission=readAuthority(actor),allowed=await learningDb().prepare(`SELECT 1 AS allowed WHERE ${permission.sql}`).bind(...permission.args).first();if(!allowed)throw new BillingError('没有权限查看或修改财务资料',403);return c.group;}
// The tuition filter uses operational roster names, including inactive students.
// Do not read invoices, synchronize billing identities, or load course/fee records.
export async function billingStudentOptions(actor:Account):Promise<{students:string[]}>{
 const group=await requireBillingViewer(actor);
 const rows=await read<{name:string}>(actor,`SELECT s.name FROM students s WHERE s.group_id=? AND ${operationalStudentVisible('s.group_id','s.name')} ORDER BY s.name`,group);
 await requireBillingViewer(actor);
 return{students:[...new Set(rows.map(row=>row.name))].sort()};
}
function writeAuthority(actor:Account){if(actor.role!=='admin')throw new BillingError('没有权限查看或修改财务资料',403);const c=context(actor),session=accountSessionPredicate(actor);return{sql:`(${managerSql}) AND (${session.sql})`,args:[...c.args,...session.args]};}
export async function requireBillingManager(actor:Account){const c=context(actor),permission=writeAuthority(actor),allowed=await learningDb().prepare(`SELECT 1 AS allowed WHERE ${permission.sql}`).bind(...permission.args).first();if(!allowed)throw new BillingError('收费设置仅对平台最高管理员及本集团最高管理员开放。',403);return c.group;}
const policyColumns='id,revision,currency,hour_rounding AS hourRounding,attendance_basis AS attendanceBasis,monthly_partial AS monthlyPartial,effective_from AS effectiveFrom,created_at AS createdAt';
const rateColumns='v.id,v.rate_id AS rateId,v.revision,v.mode,v.amount_cents AS amountCents,v.included_sessions AS includedSessions,v.currency,v.effective_from AS effectiveFrom,v.created_at AS createdAt,v.subject_snapshot AS subject';
export async function billingPolicies(actor:Account){const group=context(actor).group;return read<BillingPolicy>(actor,`SELECT ${policyColumns} FROM billing_policy_versions WHERE group_id=? ORDER BY effective_from DESC,revision DESC`,group);}
function current<T extends {effectiveFrom:string}>(versions:T[]){return versions.find(v=>v.effectiveFrom<=malaysiaDate(new Date().toISOString()))||null;}
async function versions(actor:Account,studentId:string,subjectKey:string){return read<BillingRate>(actor,`SELECT ${rateColumns} FROM billing_rate_versions v JOIN billing_rates r ON r.id=v.rate_id AND r.group_id=v.group_id WHERE r.group_id=? AND r.student_id=? AND r.subject_key=? ORDER BY v.effective_from DESC,v.revision DESC LIMIT 50`,context(actor).group,studentId,subjectKey);}
export async function billingRateSettings(actor:Account,planKey:string):Promise<BillingRateResponse>{
 const group=await requireBillingManager(actor);if(!planKey||planKey.length>512)throw new BillingError('请选择有效的学生科目安排');
 const rows=await read<Omit<BillingContext,'history'|'currentRate'|'revision'|'collectionTiming'|'collectionRevision'>>(actor,`SELECT b.id AS studentId,b.student_name AS student,bs.subject_key AS subjectKey,p.subject,s.syllabus_id AS syllabusId,s.grade,(s.active=1 AND p.active=1) AS active
 FROM plans p JOIN students s ON s.group_id=p.group_id AND s.name=p.student JOIN billing_students b ON b.group_id=s.group_id AND b.student_name=s.name
 JOIN billing_subjects bs ON bs.group_id=b.group_id AND bs.student_id=b.id AND bs.subject_key=CASE WHEN p.subject_id IS NOT NULL THEN 'id:'||s.syllabus_id||':'||p.subject_id ELSE 'label:'||lower(trim(p.subject)) END WHERE p.group_id=? AND p.key=?`,group,planKey);
 if(!rows[0]){await requireBillingManager(actor);throw new BillingError('学生科目安排不存在或已改变',404);}
 const selected=rows[0],[history,policies,currentRates,collection]=await Promise.all([versions(actor,selected.studentId,selected.subjectKey),billingPolicies(actor),read<BillingRate>(actor,`SELECT ${rateColumns} FROM billing_rate_versions v JOIN billing_rates r ON r.id=v.rate_id AND r.group_id=v.group_id WHERE r.group_id=? AND r.student_id=? AND r.subject_key=? AND v.effective_from<=? ORDER BY v.effective_from DESC,v.revision DESC LIMIT 1`,group,selected.studentId,selected.subjectKey,malaysiaDate(new Date().toISOString())),read<{timing:'advance'|'arrears';revision:number}>(actor,'SELECT timing,revision FROM prepayment_collection_settings WHERE group_id=? AND student_id=? AND subject_key=?',group,selected.studentId,selected.subjectKey)]);
 await requireBillingManager(actor);
 return{context:{...selected,active:Boolean(selected.active),collectionTiming:collection[0]?.timing||'arrears',collectionRevision:collection[0]?.revision||0,revision:Math.max(0,...history.map(v=>v.revision)),currentRate:currentRates[0]||null,history},policy:current(policies),policyRevision:Math.max(0,...policies.map(p=>p.revision)),policyHistory:policies};
}
function rev(value:unknown){if(!Number.isSafeInteger(value)||Number(value)<0)throw new BillingError('资料版本无效，请刷新后重试',409);return Number(value);}
function opId(value:unknown){const id=str(value);if(!/^[A-Za-z0-9_-]{16,100}$/.test(id))throw new BillingError('操作编号无效，请重新打开窗口');return id;}
async function hash(value:unknown){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');}
function futureDate(value:unknown,revision:number){const date=billingDate(value);if(revision>0&&date<=malaysiaDate(new Date().toISOString()))throw new BillingError('新版本须从明天或以后生效，历史收费依据会保留');return date;}
async function replay(actor:Account,operation:string,requestHash:string){const rows=await read<{requestHash:string;actorId:string;resultJson:string}>(actor,'SELECT request_hash AS requestHash,actor_id AS actorId,result_json AS resultJson FROM billing_operations WHERE group_id=? AND operation_id=?',context(actor).group,operation);if(!rows[0])return null;if(rows[0].requestHash!==requestHash||rows[0].actorId!==actor.id)throw new BillingError('操作编号已用于其他更改，请刷新后重试',409);return JSON.parse(rows[0].resultJson);}
export async function saveBilling(actor:Account,data:Record<string,unknown>){
 if(data.action==='saveCollectionTiming')return saveCollectionTiming(actor,data);
 if(data.action==='saveAdjustment'||data.action==='clearAdjustment')return saveAdjustment(actor,data);
 const group=await requireBillingManager(actor),action=str(data.action),revision=rev(data.revision),operation=opId(data.operationId),effectiveFrom=billingDate(data.effectiveFrom),now=new Date().toISOString(),id=crypto.randomUUID();
 if('groupId'in data&&data.groupId!==group)throw new BillingError('没有权限修改其他补习集团的财务资料',403);
 const db=learningDb(),c=writeAuthority(actor),guard='EXISTS(SELECT 1 FROM billing_operations WHERE group_id=? AND operation_id=? AND request_hash=?)';
 let value:Record<string,unknown>,statements:D1PreparedStatement[],requestHash:string,result:Record<string,unknown>;
 if(action==='savePolicy'){
  if(data.currency!=='MYR'||!['minute','quarter_up'].includes(str(data.hourRounding))||!['personal','teaching'].includes(str(data.attendanceBasis))||!['manual','daily'].includes(str(data.monthlyPartial)))throw new BillingError('请完整选择计费规则');
  value={action,revision,currency:'MYR',hourRounding:data.hourRounding,attendanceBasis:data.attendanceBasis,monthlyPartial:data.monthlyPartial,effectiveFrom};requestHash=await hash(value);const old=await replay(actor,operation,requestHash);if(old){await requireBillingManager(actor);return old;}futureDate(effectiveFrom,revision);
  result={ok:true,revision:revision+1,versionId:id};
  statements=[db.prepare(`INSERT OR IGNORE INTO billing_policies(group_id,revision,updated_at) SELECT ?,0,? WHERE ${c.sql} AND ?=0`).bind(group,now,...c.args,revision),
   db.prepare(`INSERT INTO billing_operations(group_id,operation_id,actor_id,action,request_hash,result_json,created_at) SELECT ?,?,?,?,?,?,? WHERE ${c.sql} AND EXISTS(SELECT 1 FROM billing_policies WHERE group_id=? AND revision=?) AND NOT EXISTS(SELECT 1 FROM billing_policy_versions WHERE group_id=? AND effective_from>=?)`).bind(group,operation,actor.id,action,requestHash,JSON.stringify(result),now,...c.args,group,revision,group,effectiveFrom),
   db.prepare(`INSERT INTO billing_policy_versions(id,group_id,revision,currency,hour_rounding,attendance_basis,monthly_partial,effective_from,actor_id,created_at) SELECT ?,?,?,'MYR',?,?,?,?,?,? WHERE ${guard}`).bind(id,group,revision+1,data.hourRounding,data.attendanceBasis,data.monthlyPartial,effectiveFrom,actor.id,now,group,operation,requestHash),
   db.prepare(`UPDATE billing_policies SET revision=?,current_version_id=?,updated_at=? WHERE group_id=? AND revision=? AND ${guard}`).bind(revision+1,id,now,group,revision,group,operation,requestHash)];
 }else if(action==='saveRate'){
  const studentId=str(data.studentId),subjectKey=str(data.subjectKey),mode=str(data.mode),amountCents=parseBillingAmount(data.amount);
  if(!studentId||!subjectKey||!['hour','lesson','month'].includes(mode))throw new BillingError('请选择有效的学生科目和收费方式');
  const includedSessions=parseIncludedSessions(mode,data.includedSessions);
  value={action,revision,studentId,subjectKey,mode,amountCents,effectiveFrom,...(mode==='month'?{includedSessions}:{})};requestHash=await hash(value);const old=await replay(actor,operation,requestHash);if(old){await requireBillingManager(actor);return old;}futureDate(effectiveFrom,revision);
  const subject=(await read<{subject:string}>(actor,`SELECT bs.subject FROM billing_subjects bs JOIN billing_students b ON b.id=bs.student_id AND b.group_id=bs.group_id JOIN students s ON s.group_id=b.group_id AND s.name=b.student_name WHERE bs.group_id=? AND bs.student_id=? AND bs.subject_key=? AND s.active=1 AND EXISTS(SELECT 1 FROM plans p WHERE p.group_id=s.group_id AND p.student=s.name AND p.active=1 AND CASE WHEN p.subject_id IS NOT NULL THEN 'id:'||s.syllabus_id||':'||p.subject_id ELSE 'label:'||lower(trim(p.subject)) END=bs.subject_key)`,group,studentId,subjectKey))[0];
  if(!subject)throw new BillingError('学生科目安排已停用或已改变，请刷新',409);
  const rateId=(await read<{id:string}>(actor,'SELECT id FROM billing_rates WHERE group_id=? AND student_id=? AND subject_key=?',group,studentId,subjectKey))[0]?.id||crypto.randomUUID();result={ok:true,revision:revision+1,versionId:id,rateId};
  const liveSubject=`EXISTS(SELECT 1 FROM billing_subjects bs JOIN billing_students b ON b.id=bs.student_id AND b.group_id=bs.group_id JOIN students s ON s.group_id=b.group_id AND s.name=b.student_name WHERE bs.group_id=? AND bs.student_id=? AND bs.subject_key=? AND s.active=1 AND EXISTS(SELECT 1 FROM plans p WHERE p.group_id=s.group_id AND p.student=s.name AND p.active=1 AND CASE WHEN p.subject_id IS NOT NULL THEN 'id:'||s.syllabus_id||':'||p.subject_id ELSE 'label:'||lower(trim(p.subject)) END=bs.subject_key))`;
  statements=[db.prepare(`INSERT OR IGNORE INTO billing_rates(id,group_id,student_id,subject_key,revision,updated_at) SELECT ?,?,?,?,0,? WHERE ${c.sql} AND ${liveSubject} AND ?=0`).bind(rateId,group,studentId,subjectKey,now,...c.args,group,studentId,subjectKey,revision),
   db.prepare(`INSERT INTO billing_operations(group_id,operation_id,actor_id,action,request_hash,result_json,created_at) SELECT ?,?,?,?,?,?,? WHERE ${c.sql} AND ${liveSubject} AND EXISTS(SELECT 1 FROM billing_rates WHERE group_id=? AND id=? AND revision=?) AND NOT EXISTS(SELECT 1 FROM billing_rate_versions WHERE group_id=? AND rate_id=? AND effective_from>=?)`).bind(group,operation,actor.id,action,requestHash,JSON.stringify(result),now,...c.args,group,studentId,subjectKey,group,rateId,revision,group,rateId,effectiveFrom),
   db.prepare(`INSERT INTO billing_rate_versions(id,group_id,rate_id,revision,mode,amount_cents,included_sessions,currency,effective_from,subject_snapshot,actor_id,created_at) SELECT ?,?,?,?,?,?,?,'MYR',?,?,?,? WHERE ${guard}`).bind(id,group,rateId,revision+1,mode,amountCents,includedSessions,effectiveFrom,subject.subject,actor.id,now,group,operation,requestHash),
   db.prepare(`UPDATE billing_rates SET revision=?,current_version_id=?,updated_at=? WHERE group_id=? AND id=? AND revision=? AND ${guard}`).bind(revision+1,id,now,group,rateId,revision,group,operation,requestHash)];
  // Initial policy activation belongs to this successful rate operation. A rejected
  // live permission/revision check must not create policy records on its own.
  const policyId=crypto.randomUUID(),defaults=DEFAULT_BILLING_POLICY;
  statements.push(
   db.prepare(`INSERT OR IGNORE INTO billing_policies(group_id,revision,updated_at) SELECT ?,0,? WHERE ${guard} AND NOT EXISTS(SELECT 1 FROM billing_policy_versions WHERE group_id=?)`).bind(group,now,group,operation,requestHash,group),
   db.prepare(`INSERT INTO billing_policy_versions(id,group_id,revision,currency,hour_rounding,attendance_basis,monthly_partial,effective_from,actor_id,created_at) SELECT ?,?,1,?,?,?,?,(SELECT min(value) FROM (SELECT ? AS value UNION ALL SELECT effective_from FROM billing_rate_versions WHERE group_id=?)),?,? WHERE ${guard} AND EXISTS(SELECT 1 FROM billing_policies WHERE group_id=? AND revision=0) AND NOT EXISTS(SELECT 1 FROM billing_policy_versions WHERE group_id=?)`).bind(policyId,group,defaults.currency,defaults.hourRounding,defaults.attendanceBasis,defaults.monthlyPartial,effectiveFrom,group,actor.id,now,group,operation,requestHash,group,group),
   db.prepare(`UPDATE billing_policies SET revision=1,current_version_id=?,updated_at=? WHERE group_id=? AND revision=0 AND EXISTS(SELECT 1 FROM billing_policy_versions WHERE id=? AND group_id=?) AND ${guard}`).bind(policyId,now,group,policyId,group,group,operation,requestHash),
   db.prepare(`INSERT INTO audit(group_id,id,lesson_id,actor_id,action,after_json,at) SELECT ?,?,'billing',?,'billing.defaultPolicy',?,? WHERE EXISTS(SELECT 1 FROM billing_policy_versions WHERE id=? AND group_id=?) AND ${guard}`).bind(group,crypto.randomUUID(),actor.id,JSON.stringify({versionId:policyId,revision:1,source:'initialRate',rateOperationId:operation}),now,policyId,group,group,operation,requestHash)
  );
 }else throw new BillingError('未知财务操作');
 statements.push(db.prepare(`INSERT INTO audit(group_id,id,lesson_id,actor_id,action,after_json,at) SELECT ?,?,'billing',?,?,?,? WHERE ${guard}`).bind(group,crypto.randomUUID(),actor.id,'billing.'+action,JSON.stringify({versionId:id,revision:revision+1}),now,group,operation,requestHash));
 const saved=await db.batch(statements);if(!saved[1].meta.changes)throw new BillingError('资料或权限已改变，请刷新后重试',409);return result;
}


// Collection timing is independent of immutable price versions.
async function saveCollectionTiming(actor:Account,data:Record<string,unknown>){
 const group=await requireBillingManager(actor),revision=rev(data.revision),operation=opId(data.operationId),studentId=str(data.studentId),subjectKey=str(data.subjectKey),timing=str(data.timing),action='saveCollectionTiming';
 if('groupId'in data&&data.groupId!==group)throw new BillingError('没有权限修改其他补习集团的财务资料',403);
 if(!studentId||!subjectKey||!['advance','arrears'].includes(timing))throw new BillingError('请选择有效的收款时点');
 const requestHash=await hash({action,revision,studentId,subjectKey,timing}),old=await replay(actor,operation,requestHash);if(old){await requireBillingManager(actor);return old;}
 const db=learningDb(),c=writeAuthority(actor),now=new Date().toISOString(),result={ok:true,revision:revision+1,timing,studentId,subjectKey};
 const liveSubject=`EXISTS(SELECT 1 FROM billing_subjects bs JOIN billing_students b ON b.id=bs.student_id AND b.group_id=bs.group_id JOIN students s ON s.group_id=b.group_id AND s.name=b.student_name WHERE bs.group_id=? AND bs.student_id=? AND bs.subject_key=? AND s.active=1 AND EXISTS(SELECT 1 FROM plans p WHERE p.group_id=s.group_id AND p.student=s.name AND p.active=1 AND CASE WHEN p.subject_id IS NOT NULL THEN 'id:'||s.syllabus_id||':'||p.subject_id ELSE 'label:'||lower(trim(p.subject)) END=bs.subject_key))`;
 const guard='EXISTS(SELECT 1 FROM billing_operations WHERE group_id=? AND operation_id=? AND request_hash=? AND actor_id=?)',guardArgs=[group,operation,requestHash,actor.id];
 const statements=[db.prepare(`INSERT INTO billing_operations(group_id,operation_id,actor_id,action,request_hash,result_json,created_at) SELECT ?,?,?,?,?,?,? WHERE ${c.sql} AND ${liveSubject} AND coalesce((SELECT revision FROM prepayment_collection_settings WHERE group_id=? AND student_id=? AND subject_key=?),0)=?`).bind(group,operation,actor.id,action,requestHash,JSON.stringify(result),now,...c.args,group,studentId,subjectKey,group,studentId,subjectKey,revision),
 db.prepare(`INSERT INTO prepayment_collection_settings(group_id,student_id,subject_key,timing,revision,updated_by,updated_at) SELECT ?,?,?,?,?,?,? WHERE ${guard} ON CONFLICT(group_id,student_id,subject_key) DO UPDATE SET timing=excluded.timing,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=excluded.updated_at WHERE prepayment_collection_settings.revision=?`).bind(group,studentId,subjectKey,timing,revision+1,actor.id,now,...guardArgs,revision),
 db.prepare(`INSERT INTO audit(group_id,id,lesson_id,actor_id,action,after_json,at) SELECT ?,?,'billing',?,'billing.saveCollectionTiming',?,? WHERE ${guard}`).bind(group,crypto.randomUUID(),actor.id,JSON.stringify({studentId,subjectKey,timing,revision:revision+1}),now,...guardArgs)];
 try{const saved=await db.batch(statements);if(!saved[0].meta.changes)throw new BillingError('资料或权限已改变，请刷新后重试',409);}catch(error){const repeated=await replay(actor,operation,requestHash);if(repeated){await requireBillingManager(actor);return repeated;}throw error;}
 return result;
}

type Source={id:string;student:string;subject:string;teacherName:string;plannedStart:string;plannedEnd:string;actualStart:string|null;actualEnd:string|null;status:string;attendanceKind:string|null;chargeable:number|null;reviewedAt:string|null;replacementFor:string|null;sessionId:string|null;sessionStatus:string|null;classroomId:string|null;classroomTitle:string|null;teachingStatus:string|null;teachingStart:string|null;teachingEnd:string|null;sessionReviewedAt:string|null;attendanceStatus:string|null;arrivedAt:string|null;leftAt:string|null;subjectId:string|null};
type Subject={studentId:string;student:string;subjectKey:string;subject:string;subjectId:string|null;syllabusId:string|null;identityCreatedAt:string;active:number;createdAt:string;hasPlan:number;planCreatedAt:string|null};
function futureUnstarted(source:Source,asOf:number){const pending=source.status==='scheduled'||source.teachingStatus==='pending'||['pending','scheduled'].includes(source.attendanceStatus||source.attendanceKind||'');return !source.teachingStart&&!source.actualStart&&pending&&Date.parse(source.plannedStart)>asOf;}
function seconds(start:string|null,end:string|null){if(!start||!end)return null;const value=(Date.parse(end)-Date.parse(start))/1000;return Number.isSafeInteger(value)&&value>0&&value<=86400?value:null;}
function addWarning(line:BillingLine,warning:string){if(!line.warnings.includes(warning))line.warnings.push(warning);line.status='pending';line.amountCents=null;line.estimatedAmountCents=null;}
// Re-tag nested SELECT results at the JSON boundary. SQLite versions differ
// on whether a scalar subquery carries the JSON subtype into json_object.
export const billingBasisSql=`WITH f AS(SELECT ? AS gid,? AS sid,? AS lo,? AS hi), b AS(SELECT bs.* FROM billing_students bs,f WHERE bs.group_id=f.gid AND bs.id=f.sid)
 SELECT json_patch(json_object(
 'student',json((SELECT json_object('name',s.name,'active',s.active,'syllabus',s.syllabus_id,'created',s.created_at) FROM students s,b,f WHERE s.group_id=f.gid AND s.name=b.student_name)),
 'plans',json((SELECT json_group_array(j) FROM(SELECT json_object('key',p.key,'subject',p.subject,'sid',p.subject_id,'active',p.active,'created',p.created_at) AS j FROM plans p,b,f WHERE p.group_id=f.gid AND p.student=b.student_name ORDER BY p.key))),
 'lessons',json((SELECT json_group_array(j) FROM(SELECT json_object('id',l.id,'session',l.session_id,'start',l.planned_start,'end',l.planned_end,'actualStart',l.actual_start,'actualEnd',l.actual_end,'subject',l.subject,'teacher',l.teacher_name,'status',l.status,'attendance',l.attendance_kind,'chargeable',l.chargeable,'review',l.reviewed_at,'replacement',l.replacement_for,'updated',l.updated_at) AS j FROM lessons l LEFT JOIN class_sessions bx ON bx.group_id=l.group_id AND bx.id=l.session_id,b,f WHERE l.group_id=f.gid AND l.student=b.student_name AND (coalesce(bx.actual_start,l.actual_start,l.planned_start)>=f.lo AND coalesce(bx.actual_start,l.actual_start,l.planned_start)<f.hi OR l.replacement_for IN(SELECT x.id FROM lessons x LEFT JOIN class_sessions sx ON sx.group_id=x.group_id AND sx.id=x.session_id WHERE x.group_id=f.gid AND x.student=b.student_name AND coalesce(sx.actual_start,x.actual_start,x.planned_start)>=f.lo AND coalesce(sx.actual_start,x.actual_start,x.planned_start)<f.hi) OR l.id IN(SELECT x.replacement_for FROM lessons x LEFT JOIN class_sessions sx ON sx.group_id=x.group_id AND sx.id=x.session_id WHERE x.group_id=f.gid AND x.student=b.student_name AND coalesce(sx.actual_start,x.actual_start,x.planned_start)>=f.lo AND coalesce(sx.actual_start,x.actual_start,x.planned_start)<f.hi)) ORDER BY l.id))),
 'sessions',json((SELECT json_group_array(j) FROM(SELECT json_object('id',cs.id,'rev',cs.revision,'status',cs.status,'teaching',cs.teaching_status,'start',cs.actual_start,'end',cs.actual_end,'review',cs.attendance_reviewed_at,'class',cs.classroom_id,'classSubject',c.subject_id,'classSyllabus',c.syllabus_id,'participant',cp.attendance_status,'arrival',cp.arrived_at,'leave',cp.left_at) AS j FROM class_sessions cs JOIN lessons l ON l.group_id=cs.group_id AND l.session_id=cs.id LEFT JOIN class_session_participants cp ON cp.group_id=l.group_id AND cp.lesson_id=l.id LEFT JOIN classrooms c ON c.group_id=cs.group_id AND c.id=cs.classroom_id,b,f WHERE l.group_id=f.gid AND l.student=b.student_name AND coalesce(cs.actual_start,l.actual_start,l.planned_start)>=f.lo AND coalesce(cs.actual_start,l.actual_start,l.planned_start)<f.hi ORDER BY l.id))),
 'rates',json((SELECT json_group_array(j) FROM(SELECT json_patch(json_object('id',v.id,'rev',v.revision,'mode',v.mode,'amount',v.amount_cents,'date',v.effective_from,'key',r.subject_key),CASE WHEN v.included_sessions IS NOT NULL THEN json_object('includedSessions',v.included_sessions) ELSE '{}' END) AS j FROM billing_rate_versions v JOIN billing_rates r ON r.group_id=v.group_id AND r.id=v.rate_id,f WHERE r.group_id=f.gid AND r.student_id=f.sid AND v.effective_from<date(f.hi,'+8 hours') ORDER BY v.id))),
 'policies',json((SELECT json_group_array(j) FROM(SELECT json_object('id',p.id,'rev',p.revision,'round',p.hour_rounding,'attendance',p.attendance_basis,'monthly',p.monthly_partial,'date',p.effective_from) AS j FROM billing_policy_versions p,f WHERE p.group_id=f.gid AND p.effective_from<date(f.hi,'+8 hours') ORDER BY p.id))),
 'subjects',json((SELECT json_group_array(j) FROM(SELECT json_object('id',s.id,'key',s.subject_key,'subject',s.subject,'syllabus',s.syllabus_id) AS j FROM billing_subjects s,f WHERE s.group_id=f.gid AND s.student_id=f.sid ORDER BY s.id)))
 ),CASE WHEN EXISTS(SELECT 1 FROM billing_rate_versions v JOIN billing_rates r ON r.group_id=v.group_id AND r.id=v.rate_id,f WHERE r.group_id=f.gid AND r.student_id=f.sid AND v.included_sessions IS NOT NULL AND v.effective_from<date(f.hi,'+8 hours')) THEN json_object('allowanceSchedule',json((WITH RECURSIVE chain(id) AS (
 SELECT l.id FROM lessons l,b,f WHERE l.group_id=f.gid AND l.student=b.student_name AND l.planned_start>=f.lo AND l.planned_start<f.hi
 UNION SELECT p.id FROM lessons p JOIN lessons c ON c.group_id=p.group_id AND c.student=p.student AND c.replacement_for=p.id JOIN chain x ON x.id=c.id,b,f WHERE p.group_id=f.gid AND p.student=b.student_name)
 SELECT json_group_array(j) FROM(SELECT json_object('id',l.id,'start',l.planned_start,'end',l.planned_end,'subject',l.subject,'replacement',l.replacement_for,'status',l.status,'sessionStatus',cs.status,'teachingStatus',cs.teaching_status,'subjectId',c.subject_id,'syllabusId',c.syllabus_id) AS j FROM lessons l JOIN chain x ON x.id=l.id LEFT JOIN class_sessions cs ON cs.group_id=l.group_id AND cs.id=l.session_id LEFT JOIN classrooms c ON c.group_id=cs.group_id AND c.id=cs.classroom_id,b,f WHERE l.group_id=f.gid AND l.student=b.student_name ORDER BY l.id)))) ELSE '{}' END) AS snapshot FROM f`;
export function billingMonthBounds(month:string){const from=month+'-01',until=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,10);return{start:new Date(from+'T00:00:00+08:00').toISOString(),end:new Date(until+'T00:00:00+08:00').toISOString()};}
async function basisSnapshot(actor:Account,studentId:string,month:string){const bounds=billingMonthBounds(month);return(await read<{snapshot:string}>(actor,billingBasisSql,context(actor).group,studentId,bounds.start,bounds.end))[0]?.snapshot||'';}
type Adjustment={id:string;studentId:string;lineId:string;revision:number;amountCents:number|null;basisHash:string;reason:string;createdAt:string};
// Keep the original adjustment input stable. Display-only lesson fields must
// not invalidate existing adjustments or be removed from the visible line.
function adjustmentBasisLine(line:BillingLine){
 const original={...line};
 delete original.plannedStart;
 delete original.plannedEnd;
 delete original.actualStart;
 delete original.actualEnd;
 delete original.lessonStatus;
 delete original.sessionStatus;
 return original;
}
async function applyAdjustments(actor:Account,studentId:string,month:string,lines:BillingLine[],includeBasis:boolean,snapshots:Map<string,string>|undefined,adjustments:Adjustment[]){
 if(!includeBasis&&!adjustments.length)return;
 const snapshot=await basisSnapshot(actor,studentId,month);
 snapshots?.set(studentId,snapshot);
 for(const line of lines){const adjustment=adjustments.find(item=>item.lineId===line.id);if(!includeBasis&&!adjustment)continue;
  const basisHash=await hash({line:adjustmentBasisLine(line),snapshot});
  line.basisHash=basisHash;line.originalAmountCents=line.amountCents;line.adjustmentRevision=adjustment?.revision||0;line.adjustment=null;if(!adjustment)continue;
  line.adjustment={id:adjustment.id,amountCents:adjustment.amountCents,reason:adjustment.reason,createdAt:adjustment.createdAt,stale:adjustment.basisHash!==basisHash};
  if(includeBasis)line.adjustmentHistory=adjustments.filter(item=>item.lineId===line.id).slice(0,20).map(item=>({id:item.id,amountCents:item.amountCents,reason:item.reason,createdAt:item.createdAt}));
  if(adjustment.amountCents===null)continue;
  if(adjustment.basisHash!==basisHash){addWarning(line,'adjustment_stale');continue;}
  const blocked=line.warnings.filter(warning=>!['monthly_partial_review','monthly_enrolment_unconfirmed','monthly_exception_review','monthly_extra_review','monthly_allowance_period_review'].includes(warning));
  if(blocked.length){addWarning(line,'adjustment_requires_review');continue;}
  line.amountCents=adjustment.amountCents;line.status=adjustment.amountCents===0?'exempt':'ready';line.warnings=[];
 }
}
async function saveAdjustment(actor:Account,data:Record<string,unknown>){
 const group=await requireBillingManager(actor),month=billingMonth(data.month),studentId=str(data.studentId),lineId=str(data.lineId),revision=rev(data.revision),operation=opId(data.operationId),reason=str(data.reason),expectedBasis=str(data.expectedBasis);
 if('groupId'in data&&data.groupId!==group)throw new BillingError('没有权限修改其他补习集团的财务资料',403);
 if(!studentId||!lineId||lineId.length>512||!reason||reason.length>1000||!/^[a-f0-9]{64}$/.test(expectedBasis))throw new BillingError('请填写调整原因，并刷新费用明细后重试');
 const amountCents=data.action==='clearAdjustment'?null:str(data.amount).match(/^0(?:\.0{1,2})?$/)?0:parseBillingAmount(data.amount),value={action:data.action,month,studentId,lineId,revision,amountCents,reason,expectedBasis},requestHash=await hash(value),old=await replay(actor,operation,requestHash);if(old){await requireBillingManager(actor);return old;}
 const snapshots=new Map<string,string>(),preview=await billingPreview(actor,month,1,1,studentId,undefined,snapshots),line=preview.detail?.lines.find(item=>item.id===lineId);if(!line||line.basisHash!==expectedBasis||line.adjustmentRevision!==revision)throw new BillingError('费用依据或调整记录已改变，请刷新后重试',409);
 if(data.action!=='clearAdjustment'&&(line.warnings.some(warning=>!['monthly_partial_review','monthly_enrolment_unconfirmed','monthly_exception_review','monthly_extra_review','monthly_allowance_period_review','adjustment_stale','adjustment_requires_review'].includes(warning))||line.originalAmountCents===0&&line.mode!=='month'&&amountCents!==0))throw new BillingError('请先处理考勤、费率或补课提醒，再调整金额',409);
 const snapshot=snapshots.get(studentId)||'',bounds=billingMonthBounds(month),db=learningDb(),c=writeAuthority(actor),id=crypto.randomUUID(),now=new Date().toISOString(),result={ok:true,revision:revision+1,adjustmentId:id},guard='EXISTS(SELECT 1 FROM billing_operations WHERE group_id=? AND operation_id=? AND request_hash=?)';
 const statements=[db.prepare(`INSERT INTO billing_operations(group_id,operation_id,actor_id,action,request_hash,result_json,created_at) SELECT ?,?,?,?,?,?,? WHERE ${c.sql} AND coalesce((SELECT max(revision) FROM billing_adjustments WHERE group_id=? AND line_id=?),0)=? AND (${billingBasisSql})=?`).bind(group,operation,actor.id,str(data.action),requestHash,JSON.stringify(result),now,...c.args,group,lineId,revision,group,studentId,bounds.start,bounds.end,snapshot),
  db.prepare(`INSERT INTO billing_adjustments(id,group_id,student_id,month,line_id,revision,amount_cents,basis_hash,reason,actor_id,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${guard}`).bind(id,group,studentId,month,lineId,revision+1,amountCents,expectedBasis,reason,actor.id,now,group,operation,requestHash),
  db.prepare(`INSERT INTO audit(group_id,id,lesson_id,actor_id,action,after_json,at) SELECT ?,?,'billing',?,'billing.adjustment',?,? WHERE ${guard}`).bind(group,crypto.randomUUID(),actor.id,JSON.stringify({adjustmentId:id,revision:revision+1}),now,group,operation,requestHash)];
 const saved=await db.batch(statements);if(!saved[0].meta.changes)throw new BillingError('费用依据、记录或权限已改变，请刷新后重试',409);return result;
}
function lessonLine(studentId:string,subject:Subject|null,source:Source,rates:BillingRate[],policies:BillingPolicy[]):BillingLine{
 const date=malaysiaDate(source.teachingStart||source.actualStart||source.plannedStart),rate=rateOnDate(rates,date),policy=policyOnDate(policies,date),attendance=source.attendanceStatus||source.attendanceKind||source.status;
 const line:BillingLine={id:'lesson:'+source.id,studentId,student:source.student,subjectKey:subject?.subjectKey||'',subject:source.subject,date,plannedStart:source.plannedStart,plannedEnd:source.plannedEnd,actualStart:source.actualStart,actualEnd:source.actualEnd,lessonStatus:source.status,sessionStatus:source.sessionStatus,lessonId:source.id,sessionId:source.sessionId,classroomId:source.classroomId,classroomTitle:source.classroomTitle,teacherName:source.teacherName,attendanceStatus:attendance,reviewedAt:source.sessionId?source.sessionReviewedAt:source.reviewedAt,rateVersionId:rate?.id||null,policyVersionId:policy?.id||null,mode:rate?.mode||null,unitAmountCents:rate?.amountCents??null,currency:'MYR',durationSeconds:0,billableSeconds:0,billableMinutes:0,quantity:0,amountCents:null,estimatedAmountCents:null,status:'ready',warnings:[],replacementFor:source.replacementFor};
 if(source.status==='cancelled'||source.sessionStatus==='cancelled'){line.status='exempt';line.amountCents=0;return line;}
 if(source.teachingStatus==='teacher_absent'||source.status==='teacher_absent'){if(!line.reviewedAt)addWarning(line,'attendance_unreviewed');else{line.status='exempt';line.amountCents=0;}return line;}
 if(!subject)addWarning(line,'subject_unmatched');
 if(!rate)addWarning(line,'missing_rate');if(!policy)addWarning(line,'missing_policy');
 if(rate?.mode==='month'&&rate.includedSessions!=null&&subject&&policy){line.includedSessions=rate.includedSessions;line.status='exempt';line.amountCents=0;line.warnings=['included_in_monthly'];return line;}
 if(!line.reviewedAt)addWarning(line,'attendance_unreviewed');
 if(attendance==='pending'||source.teachingStatus==='pending'||source.status==='scheduled')addWarning(line,'attendance_pending');
 if(source.teachingStatus&&source.teachingStatus!=='taught')addWarning(line,'teaching_incomplete');
 if(source.chargeable===null)addWarning(line,'charge_decision_pending');
 if(source.chargeable===0&&line.reviewedAt&&!line.warnings.includes('attendance_pending')){line.status='exempt';line.amountCents=0;line.warnings=line.warnings.filter(x=>!['missing_rate','missing_policy'].includes(x));if(!line.warnings.length)return line;}
 if(!rate||!policy||!subject)return line;
 const absent=attendance==='absent'||attendance==='student_absent';
 const recorded=Boolean(source.teachingStart||source.actualStart)||source.status==='completed'||['present','late','early_leave','late_early','late_early_leave'].includes(attendance);
 const estimable=recorded&&!absent&&source.teachingStatus!=='teacher_absent'&&source.status!=='teacher_absent'&&(!source.teachingStatus||source.teachingStatus==='taught')&&!line.warnings.some(w=>!['attendance_unreviewed','charge_decision_pending'].includes(w));
 if(line.status==='pending'&&!estimable)return line;
 if(rate.mode==='month'){line.warnings.push('included_in_monthly');if(line.status==='pending')line.estimatedAmountCents=0;else{line.status='exempt';line.amountCents=0;}return line;}
 const scheduled=seconds(source.plannedStart,source.plannedEnd),early=['early_leave','late_early','late_early_leave'].includes(attendance);
 const earlyDuration=early?seconds(source.teachingStart||source.actualStart||source.plannedStart,source.sessionId?source.leftAt:source.actualEnd):null;
 const teaching=early?(scheduled!==null&&earlyDuration!==null?Math.min(scheduled,earlyDuration):null):scheduled;
 const personal=source.sessionId?seconds(source.arrivedAt,source.leftAt):seconds(source.actualStart,source.actualEnd);
 const duration=policy.attendanceBasis==='personal'?(absent?seconds(source.teachingStart||source.actualStart,source.teachingEnd||source.actualEnd):personal):teaching;
 if(duration===null){addWarning(line,'invalid_attendance_duration');return line;}
 line.durationBasis=policy.attendanceBasis==='personal'?'personal':early?'early_leave':'scheduled';line.durationSeconds=duration;line.quantity=rate.mode==='lesson'?1:duration/3600;
 let amount:number;if(rate.mode==='lesson'){line.billableSeconds=duration;amount=rate.amountCents;}else{const result=billHourlyCents(rate.amountCents,duration,policy.hourRounding);line.billableSeconds=result.billableSeconds;amount=result.amountCents;}
 if(line.status==='pending')line.estimatedAmountCents=amount;else line.amountCents=amount;
 line.billableMinutes=line.billableSeconds/60;return line;
}

export async function billingPreview(actor:Account,monthValue:string,pageValue=1,pageSizeValue=20,studentId?:string,studentName?:string,snapshots?:Map<string,string>,includeBasis=true,searchValue='',invoiceRows?:Map<string,BillingLine[]>):Promise<BillingPreview>{
 const parent=parentReadGrants.get(actor);if(parent&&(studentId!==parent.studentId||studentName!==parent.studentName))throw new BillingError('没有权限查看或修改财务资料',403);
 const group=await requireBillingViewer(actor),month=billingMonth(monthValue),pageSize=Math.min(20,Math.max(1,Math.trunc(pageSizeValue)||20)),requestedPage=Math.max(1,Math.trunc(pageValue)||1),from=month+'-01',last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10),until=new Date(Date.parse(last+'T00:00:00Z')+86400000).toISOString().slice(0,10),start=from+'T00:00:00+08:00',end=until+'T00:00:00+08:00',policies=await billingPolicies(actor);
 const search=searchValue.trim();if(search.length>150)throw new BillingError('搜索内容过长');
 const eligible=`b.group_id=? AND (s.active=1 OR EXISTS(SELECT 1 FROM lessons l LEFT JOIN class_sessions cs ON cs.group_id=l.group_id AND cs.id=l.session_id WHERE l.group_id=b.group_id AND l.student=b.student_name AND coalesce(cs.actual_start,l.actual_start,l.planned_start)>=? AND coalesce(cs.actual_start,l.actual_start,l.planned_start)<?) OR EXISTS(SELECT 1 FROM billing_rates r WHERE r.group_id=b.group_id AND r.student_id=b.id))${studentName?' AND b.student_name=?':''}${search?' AND instr(lower(b.student_name),lower(?))>0':''}`,eligibleArgs=[group,new Date(start).toISOString(),new Date(end).toISOString(),...(studentName?[studentName]:[]),...(search?[search]:[])];
 const total=(await read<{total:number}>(actor,`SELECT count(*) AS total FROM billing_students b JOIN students s ON s.group_id=b.group_id AND s.name=b.student_name WHERE ${eligible}`,...eligibleArgs))[0]?.total||0,pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(requestedPage,pages);
 const students=await read<{studentId:string;student:string;active:number}>(actor,`SELECT b.id AS studentId,b.student_name AS student,s.active FROM billing_students b JOIN students s ON s.group_id=b.group_id AND s.name=b.student_name WHERE ${eligible} ${studentId?'AND b.id=?':''} ORDER BY lower(b.student_name),b.id LIMIT ? OFFSET ?`,...eligibleArgs,...(studentId?[studentId]:[]),studentId?1:pageSize,studentId?0:(page-1)*pageSize);
 if(studentId&&!students.length)throw new BillingError('学生不存在或无权访问',404);
 const summaries:BillingSummary[]=[],details=new Map<string,BillingLine[]>(),asOf=Date.now();
 const ids=JSON.stringify(students.map(item=>item.studentId)),names=JSON.stringify(students.map(item=>item.student));
 const [pageSubjects,pageSources,pageRates,pageAdjustments]=await Promise.all([
  read<Subject>(actor,`SELECT bs.student_id AS studentId,b.student_name AS student,bs.subject_key AS subjectKey,bs.subject,bs.subject_id AS subjectId,bs.syllabus_id AS syllabusId,bs.created_at AS identityCreatedAt,s.active,s.created_at AS createdAt,EXISTS(SELECT 1 FROM plans p WHERE p.group_id=bs.group_id AND p.student=b.student_name AND p.active=1 AND CASE WHEN p.subject_id IS NOT NULL THEN 'id:'||s.syllabus_id||':'||p.subject_id ELSE 'label:'||lower(trim(p.subject)) END=bs.subject_key) AS hasPlan,(SELECT min(p.created_at) FROM plans p WHERE p.group_id=bs.group_id AND p.student=b.student_name AND CASE WHEN p.subject_id IS NOT NULL THEN 'id:'||s.syllabus_id||':'||p.subject_id ELSE 'label:'||lower(trim(p.subject)) END=bs.subject_key) AS planCreatedAt FROM billing_subjects bs JOIN billing_students b ON b.id=bs.student_id AND b.group_id=bs.group_id JOIN students s ON s.group_id=b.group_id AND s.name=b.student_name WHERE bs.group_id=? AND bs.student_id IN(SELECT value FROM json_each(?))`,group,ids),
  read<Source>(actor,`SELECT l.id,l.student,l.subject,l.teacher_name AS teacherName,l.planned_start AS plannedStart,l.planned_end AS plannedEnd,l.actual_start AS actualStart,l.actual_end AS actualEnd,l.status,l.attendance_kind AS attendanceKind,l.chargeable,l.reviewed_at AS reviewedAt,l.replacement_for AS replacementFor,l.session_id AS sessionId,cs.status AS sessionStatus,cs.classroom_id AS classroomId,cs.classroom_title AS classroomTitle,cs.teaching_status AS teachingStatus,cs.actual_start AS teachingStart,cs.actual_end AS teachingEnd,cs.attendance_reviewed_at AS sessionReviewedAt,cp.attendance_status AS attendanceStatus,cp.arrived_at AS arrivedAt,cp.left_at AS leftAt,c.subject_id AS subjectId FROM lessons l LEFT JOIN class_sessions cs ON cs.group_id=l.group_id AND cs.id=l.session_id LEFT JOIN class_session_participants cp ON cp.group_id=l.group_id AND cp.lesson_id=l.id LEFT JOIN classrooms c ON c.group_id=l.group_id AND c.id=cs.classroom_id WHERE l.group_id=? AND l.student IN(SELECT value FROM json_each(?)) AND coalesce(cs.actual_start,l.actual_start,l.planned_start)>=? AND coalesce(cs.actual_start,l.actual_start,l.planned_start)<? ORDER BY coalesce(cs.actual_start,l.actual_start,l.planned_start),l.id`,group,names,new Date(start).toISOString(),new Date(end).toISOString()),
  read<BillingRate&{subjectKey:string;studentId:string}>(actor,`SELECT ${rateColumns},r.subject_key AS subjectKey,r.student_id AS studentId FROM billing_rate_versions v JOIN billing_rates r ON r.id=v.rate_id AND r.group_id=v.group_id WHERE r.group_id=? AND r.student_id IN(SELECT value FROM json_each(?)) AND v.effective_from<=? ORDER BY v.effective_from DESC,v.revision DESC`,group,ids,last),
  read<Adjustment>(actor,'SELECT id,student_id AS studentId,line_id AS lineId,revision,amount_cents AS amountCents,basis_hash AS basisHash,reason,created_at AS createdAt FROM billing_adjustments WHERE group_id=? AND student_id IN(SELECT value FROM json_each(?)) AND month=? ORDER BY revision DESC',group,ids,month),
 ]);
 const pageSchedule=pageRates.some(rate=>rate.mode==='month'&&rate.includedSessions!=null)?await read<Source>(actor,`WITH RECURSIVE chain(id) AS (SELECT id FROM lessons WHERE group_id=? AND student IN(SELECT value FROM json_each(?)) AND planned_start>=? AND planned_start<? UNION SELECT p.id FROM lessons p JOIN lessons c ON c.group_id=p.group_id AND c.student=p.student AND c.replacement_for=p.id JOIN chain x ON x.id=c.id WHERE p.group_id=?) SELECT l.id,l.student,l.subject,l.teacher_name AS teacherName,l.planned_start AS plannedStart,l.planned_end AS plannedEnd,l.actual_start AS actualStart,l.actual_end AS actualEnd,l.status,l.attendance_kind AS attendanceKind,l.chargeable,l.reviewed_at AS reviewedAt,l.replacement_for AS replacementFor,l.session_id AS sessionId,cs.status AS sessionStatus,cs.classroom_id AS classroomId,cs.classroom_title AS classroomTitle,cs.teaching_status AS teachingStatus,cs.actual_start AS teachingStart,cs.actual_end AS teachingEnd,cs.attendance_reviewed_at AS sessionReviewedAt,cp.attendance_status AS attendanceStatus,cp.arrived_at AS arrivedAt,cp.left_at AS leftAt,c.subject_id AS subjectId FROM lessons l LEFT JOIN class_sessions cs ON cs.group_id=l.group_id AND cs.id=l.session_id LEFT JOIN class_session_participants cp ON cp.group_id=l.group_id AND cp.lesson_id=l.id LEFT JOIN classrooms c ON c.group_id=l.group_id AND c.id=cs.classroom_id WHERE l.group_id=? AND l.id IN(SELECT id FROM chain) ORDER BY l.planned_start,l.id`,group,names,new Date(start).toISOString(),new Date(end).toISOString(),group,group):[];
 const pageRelatives=await read<{student:string;id:string;replacementFor:string|null;chargeable:number|null;reviewedAt:string|null;status:string}>(actor,'SELECT student,id,replacement_for AS replacementFor,chargeable,reviewed_at AS reviewedAt,status FROM lessons WHERE group_id=? AND student IN(SELECT value FROM json_each(?)) AND (replacement_for IN(SELECT value FROM json_each(?)) OR id IN(SELECT value FROM json_each(?)))',group,names,JSON.stringify(pageSources.map(row=>row.id)),JSON.stringify(pageSources.map(row=>row.replacementFor).filter(Boolean)));
 for(const student of students){
  const subjects=pageSubjects.filter(item=>item.studentId===student.studentId),sources=pageSources.filter(item=>item.student===student.student&&!futureUnstarted(item,asOf)),allRates=pageRates.filter(item=>item.studentId===student.studentId);
  const subjectFor=(source:Source)=>{const matches=subjects.filter(subject=>(source.subjectId&&subject.subjectId===source.subjectId||subject.subject.trim().toLowerCase()===source.subject.trim().toLowerCase())&&subject.identityCreatedAt<=source.plannedStart).sort((a,b)=>b.identityCreatedAt.localeCompare(a.identityCreatedAt));return matches.length===1||matches.length>1&&matches[0].identityCreatedAt>matches[1].identityCreatedAt?matches[0]:null;};
  const scheduled=pageSchedule.filter(source=>source.student===student.student);
  for(const source of scheduled){if(malaysiaDate(source.plannedStart).slice(0,7)!==month||sources.some(item=>item.id===source.id))continue;const subject=subjectFor(source),rate=subject?rateOnDate(allRates.filter(item=>item.subjectKey===subject.subjectKey),malaysiaDate(source.plannedStart)):null;if(rate?.mode==='month'&&rate.includedSessions!=null)sources.push(source);}
  const lines=sources.map(source=>{const matches=subjects.filter(subject=>(source.subjectId&&subject.subjectId===source.subjectId||subject.subject.trim().toLowerCase()===source.subject.trim().toLowerCase())&&subject.identityCreatedAt<=(source.teachingStart||source.actualStart||source.plannedStart)).sort((a,b)=>b.identityCreatedAt.localeCompare(a.identityCreatedAt)),subject=matches.length===1||matches.length>1&&matches[0].identityCreatedAt>matches[1].identityCreatedAt?matches[0]:null;return lessonLine(student.studentId,subject,source,subject?allRates.filter(rate=>rate.subjectKey===subject.subjectKey):[],policies);});
  // Replacement chains are inspected across month boundaries, never charged twice.
  const relatives=pageRelatives.filter(item=>item.student===student.student);
  for(const line of lines){if(!line.lessonId||line.status==='exempt')continue;const related=relatives.filter(row=>row.replacementFor===line.lessonId||row.id===line.replacementFor);if(related.some(r=>r.status!=='cancelled'&&(!r.reviewedAt||r.chargeable===null)))addWarning(line,'replacement_pending');else if(related.some(r=>r.status!=='cancelled'&&r.chargeable===1)&&line.amountCents!==0)addWarning(line,'replacement_charge_conflict');}
  for(const subject of subjects){
   const rates=allRates.filter(rate=>rate.subjectKey===subject.subjectKey),monthly=rates.filter(rate=>rate.mode==='month'&&rate.effectiveFrom<=last);if(!monthly.length)continue;
   const allowanceRates=rates.filter(rate=>rate.mode==='month'&&rate.includedSessions!=null&&(rate.effectiveFrom>=from||rate.id===rateOnDate(rates,from)?.id));
   const allowanceRate=allowanceRates.sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
   const scheduleForSubject=scheduled.filter(source=>subjectFor(source)?.subjectKey===subject.subjectKey);
   const periodChange=rates.some(rate=>rate.effectiveFrom>from&&rate.effectiveFrom<=last)||Boolean(subject.planCreatedAt&&malaysiaDate(subject.planCreatedAt)>from)||malaysiaDate(subject.createdAt)>from;
   const allowance=allowanceRate?monthlyAllowance(month,allowanceRate.includedSessions!,scheduleForSubject,allowanceRates.map(rate=>rate.id),periodChange):null;
   const boundaries=[...new Set([from,...rates.filter(rate=>rate.effectiveFrom>from&&rate.effectiveFrom<=last).map(rate=>rate.effectiveFrom),...policies.filter(policy=>policy.effectiveFrom>from&&policy.effectiveFrom<=last).map(policy=>policy.effectiveFrom),until])].sort();
   for(let i=0;i<boundaries.length-1;i++){
    const date=boundaries[i],rate=rateOnDate(rates,date);if(!rate||rate.mode!=='month')continue;const policy=policyOnDate(policies,date),enrolled=[subject.createdAt,subject.planCreatedAt].filter(Boolean).map(value=>malaysiaDate(value!)).sort().at(-1)||from,firstDay=[date,enrolled].sort().at(-1)!,lastDay=boundaries[i+1],days=Math.max(0,(Date.parse(lastDay)-Date.parse(firstDay))/86400000),daysInMonth=Number(last.slice(8,10));
    const line:BillingLine={id:`monthly:${student.studentId}:${subject.subjectKey}:${month}:${rate.id}:${date}`,studentId:student.studentId,student:student.student,subjectKey:subject.subjectKey,subject:subject.subject,date,lessonId:null,sessionId:null,classroomId:null,classroomTitle:null,teacherName:null,attendanceStatus:'monthly',reviewedAt:null,rateVersionId:rate.id,policyVersionId:policy?.id||null,mode:'month',unitAmountCents:rate.amountCents,currency:'MYR',durationSeconds:0,billableSeconds:0,billableMinutes:0,quantity:days/daysInMonth,amountCents:null,estimatedAmountCents:null,status:'ready',warnings:[],replacementFor:null};
    const related=lines.filter(l=>l.lessonId!==null&&l.subjectKey===subject.subjectKey),partial=firstDay!==from||lastDay!==until;
    if(!policy)addWarning(line,'missing_policy');if(!subject.hasPlan||!student.active||enrolled>last)addWarning(line,'monthly_enrolment_unconfirmed');if(related.some(l=>l.status==='pending'))addWarning(line,'monthly_attendance_pending');if(rate.includedSessions!=null&&allowance){line.includedSessions=rate.includedSessions;line.monthlyAllowance=allowance;if(allowance.reviewRequired)addWarning(line,'monthly_allowance_period_review');}
    if(partial&&policy?.monthlyPartial==='manual')addWarning(line,'monthly_partial_review');
    const lessonIds=new Set(related.map(item=>item.lessonId).filter(Boolean)),monthlySources=sources.filter(source=>lessonIds.has(source.id));
    if((rate.includedSessions!=null?scheduleForSubject:monthlySources).some(source=>source.teachingStatus==='teacher_absent'||source.status==='teacher_absent'||rate.includedSessions==null&&source.chargeable===0&&Boolean(source.sessionId?source.sessionReviewedAt:source.reviewedAt)&&['absent','student_absent'].includes(source.attendanceStatus||source.attendanceKind||source.status)||rate.includedSessions==null&&source.chargeable===1&&Boolean(source.replacementFor)||rate.includedSessions!=null&&(source.status==='cancelled'||source.sessionStatus==='cancelled')))addWarning(line,'monthly_exception_review');
    const monthlyAmount=partial&&policy?.monthlyPartial==='daily'?roundRatioCents(rate.amountCents,days,daysInMonth):rate.amountCents;
    if(line.status==='ready'){line.amountCents=monthlyAmount;line.quantity=partial&&policy?.monthlyPartial==='daily'?days/daysInMonth:1;}
    else if(line.warnings.every(w=>w==='monthly_attendance_pending')&&related.filter(l=>l.status==='pending').every(l=>l.estimatedAmountCents!==null))line.estimatedAmountCents=monthlyAmount;
    lines.push(line);
   }
   if(allowance&&(allowance.extraSessions>0||allowance.reviewRequired)){
    lines.push({id: 'monthly-extra:'+student.studentId+':'+subject.subjectKey+':'+month,studentId:student.studentId,student:student.student,subjectKey:subject.subjectKey,subject:subject.subject,date:from,lessonId:null,sessionId:null,classroomId:null,classroomTitle:null,teacherName:null,attendanceStatus:'monthly',reviewedAt:null,rateVersionId:allowanceRate.id,policyVersionId:policyOnDate(policies,from)?.id||null,mode:'month',includedSessions:allowance.includedSessions,monthlyAllowance:allowance,monthlyExtra:true,unitAmountCents:null,currency:'MYR',durationSeconds:0,billableSeconds:0,billableMinutes:0,quantity:allowance.extraSessions,amountCents:null,estimatedAmountCents:null,status:'pending',warnings:['monthly_extra_review',...allowance.reviewReasons],replacementFor:null});
   }
  }
  lines.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  await applyAdjustments(actor,student.studentId,month,lines,Boolean(studentId)&&includeBasis,snapshots,pageAdjustments.filter(item=>item.studentId===student.studentId));
  const summary:BillingSummary={studentId:student.studentId,student:student.student,active:Boolean(student.active),subtotalCents:lines.reduce((sum,line)=>sum+(line.amountCents??0),0),estimatedSubtotalCents:lines.reduce((sum,line)=>sum+(line.amountCents??line.estimatedAmountCents??0),0),pendingCount:lines.filter(line=>line.status==='pending').length,lineCount:lines.length};if(!Number.isSafeInteger(summary.subtotalCents)||!Number.isSafeInteger(summary.estimatedSubtotalCents))throw new BillingError('费用超出可计算范围');summaries.push(summary);details.set(student.studentId,lines);invoiceRows?.set(student.studentId,lines);
 }
 await requireBillingViewer(actor);
 return{month,currency:'MYR',policy:current(policies),policyRevision:Math.max(0,...policies.map(p=>p.revision)),items:summaries,total,page,pageSize,pages,...(studentId?{detail:{...summaries[0],lines:details.get(studentId)||[]}}:{}),warnings:policies.length?[]:['missing_policy']};
}

/** Only trusted invoice service calls use this grant-scoped clone. No route accepts this override. */
export async function invoiceBillingPreview(actor:Account,grant:'invoices.create'|'invoices.edit'|'invoices.issue'|'invoices.adjust'|'invoices.view',month:string,studentId:string,snapshots?:Map<string,string>){
 const scoped=transferAccountSession(actor,{...actor});invoiceReadGrants.set(scoped,grant);
 return billingPreview(scoped,month,1,1,studentId,undefined,snapshots);
}

/** Fixed server-only capability for wallet availability checks. It never grants
 * a browser access to fee details, and cannot choose an arbitrary permission. */
export async function prepaymentBillingPreview(actor:Account,month:string,studentId:string,studentName:string){
 const scoped=transferAccountSession(actor,{...actor});invoiceReadGrants.set(scoped,'prepayments.view');
 try{return await billingPreview(scoped,month,1,1,studentId,studentName,undefined,false);}finally{invoiceReadGrants.delete(scoped);}
}

/** Server-only read capability: the caller has verified this exact parent/child financial epoch. */
export async function parentBillingPreview(actor:Account,month:string,studentId:string,studentName:string,scope:{sql:string;args:unknown[]}){
 if(actor.role!=='parent'||!studentId||!studentName||!scope.sql)throw new BillingError('没有权限查看或修改财务资料',403);
 const scoped=transferAccountSession(actor,{...actor});parentReadGrants.set(scoped,{studentId,studentName,scope:{sql:scope.sql,args:[...scope.args]}});
 try{return await billingPreview(scoped,month,1,1,studentId,studentName);}finally{parentReadGrants.delete(scoped);}
}
