import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {drizzle} from 'drizzle-orm/d1';
import {createFixtureLoader} from './fixture-loader.mjs';
const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
for(const name of fs.readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())sqlite.exec(fs.readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
let actor=null,beforeBatch=null,schema=null,checks=0,googleProof=null;
function statement(sql,values=[]){const execute=()=>{assert(values.length<=100,'D1 bind limit');const s=sqlite.prepare(sql);return s.columns().length?{results:s.all(...values),meta:{changes:0}}:{results:[],meta:s.run(...values)};};return{bind:(...v)=>statement(sql,v),all:async()=>execute(),first:async()=>execute().results[0]||null,run:async()=>execute(),raw:async()=>execute().results.map(r=>Object.values(r)),execute};}
const d1={prepare:statement,batch:async statements=>{beforeBatch?.();beforeBatch=null;sqlite.exec('BEGIN');try{const r=statements.map(s=>s.execute());sqlite.exec('COMMIT');return r;}catch(error){sqlite.exec('ROLLBACK');throw error;}}};
const environment={DB:d1,ADMIN_PERMISSIONS_MODE:'enforced'};
globalThis.__parentAccountsRuntime={environment,getDb:()=>drizzle(d1,{schema}),currentBusinessAccount:async()=>actor,currentAccount:async()=>actor,verifyGoogleCredential:async token=>{if(token!=='fictional-signed-proof'||!googleProof)throw Error('Invalid Google proof');return googleProof;}};
const dataUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64'),runtimeUrl=dataUrl('export const {getDb,currentBusinessAccount,currentAccount,verifyGoogleCredential}=globalThis.__parentAccountsRuntime;'),environmentUrl=dataUrl('export const env=globalThis.__parentAccountsRuntime.environment;'),nextUrl=dataUrl('export const NextResponse={json:(data,options)=>Response.json(data,options)};');
const load=createFixtureLoader({runtimeUrl,environmentUrl,runtimeFiles:['lib/auth.ts'],transform:(_file,code)=>code.replaceAll("'next/server'",JSON.stringify(nextUrl)).replaceAll('"next/server"',JSON.stringify(nextUrl)).replaceAll("'@/db'",JSON.stringify(runtimeUrl)).replaceAll('"@/db"',JSON.stringify(runtimeUrl))});
schema=(await load('db/schema.ts')).module;
const action=(await load('app/api/action/route.ts')).module,manage=(await load('app/api/manage/route.ts')).module,parents=(await load('app/api/parents/route.ts')).module,merge=(await load('lib/account-merge.ts')).module,link=(await load('app/api/account-link/route.ts')).module,passwords=(await load('lib/password.ts')).module,catalog=(await load('lib/admin-permissions.ts')).module;
const now=new Date().toISOString(),group='parents-lifecycle',foreign='parents-lifecycle-other',op=()=>crypto.randomUUID(),initialPassword='parent-pass-123';
for(const id of[group,foreign])sqlite.prepare('INSERT INTO tuition_groups(id,name,join_code,created_at,updated_at) VALUES(?,?,?,?,?)').run(id,id,id,now,now);
function account(id,role='admin',groupId=group,extra={}){const a={id,email:id+'@parents.example.test',name:id,role,groupId,teacherName:null,studentName:null,disabledAt:null,activatedAt:now,activationReason:'fixture',pendingExpiresAt:null,...extra};sqlite.prepare('INSERT INTO accounts(id,email,name,role,group_id,teacher_name,student_name,created_at,activated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,a.email,id,role,groupId,a.teacherName,a.studentName,now,now);return a;}
function profile(a,keys=[]){sqlite.prepare("INSERT OR REPLACE INTO admin_permission_profiles(group_id,account_id,revision,grants_json,origin,updated_at) VALUES(?,?,1,?,'new',?)").run(a.groupId,a.id,JSON.stringify(catalog.normalizeAdminGrants(keys)),now);}
const accountGrants=['accounts.view','accounts.create','accounts.assign','accounts.disable','accounts.restore','accounts.delete','accounts.activate','accounts.resetPassword'],parentGrants=['parents.view','parents.manage'];
const admin=account('full-admin'),accountsOnly=account('accounts-only'),parentsOnly=account('parents-only'),chief=account('chief'),foreignAdmin=account('foreign-admin','admin',foreign),owner=account('platform-owner','admin',group,{email:'felixtey2016@gmail.com'}),teacher=account('teacher-actor','teacher',group,{teacherName:'Teacher A'}),studentActor=account('student-actor','student',group,{studentName:'Alpha'});
profile(admin,[...accountGrants,...parentGrants]);profile(accountsOnly,accountGrants);profile(parentsOnly,parentGrants);profile(foreignAdmin,[...accountGrants,...parentGrants]);sqlite.prepare('UPDATE tuition_groups SET chief_admin_id=? WHERE id=?').run(chief.id,group);
for(const name of['Alpha','Beta','Gamma'])sqlite.prepare('INSERT INTO students(group_id,name,name_key,created_at) VALUES(?,?,?,?)').run(group,name,name.toLowerCase(),now);
for(const name of['Teacher A','Teacher B'])sqlite.prepare('INSERT INTO teachers(group_id,name,created_at) VALUES(?,?,?)').run(group,name,now);
const studentId=name=>sqlite.prepare('SELECT id FROM billing_students WHERE group_id=? AND student_name=?').get(group,name).id;
const check=fn=>{fn();checks++;},expect=(r,status,label)=>{check(()=>assert.equal(r.status,status,label+': '+JSON.stringify(r.data)));return r.data;};
async function post(route,body,as=admin){actor=as;const r=await route.POST(new Request('https://parents.example.test/api/action',{method:'POST',headers:{origin:'https://parents.example.test','content-type':'application/json'},body:JSON.stringify(body)}));return{status:r.status,data:await r.json()};}
// Independent Part 30 tests exercise the production merge and deletion code.
const {createHash}=await import('node:crypto');
async function teachingLink(parent,name='Alpha'){expect(await post(parents,{action:'grant',parentId:parent.id,studentId:studentId(name),revision:0,verified:true,reason:'Verified by school administrator',operationId:op()},chief),200,'teaching link');}
async function moneyAccess(parent,name='Alpha',actionName='financialGrant'){
 const student=studentId(name),l=sqlite.prepare('SELECT * FROM parent_child_links WHERE group_id=? AND parent_account_id=? AND student_id=?').get(group,parent.id,student),f=sqlite.prepare('SELECT * FROM parent_financial_access WHERE group_id=? AND link_id=?').get(group,l.id);
 return expect(await post(parents,{action:actionName,parentId:parent.id,studentId:student,revision:f?.revision||0,linkRevision:actionName==='financialRevoke'?f.link_revision:l.revision,verified:true,reason:'Verified independent financial authorization',operationId:op()},chief),200,'financial grant or revoke');
}
function family(id,local=false,role='parent'){const a=account((local?'local:':'')+id,role);if(local)sqlite.prepare('INSERT INTO local_credentials(account_id,username,password_hash,must_change_password,updated_at) VALUES(?,?,?,0,?)').run(a.id,id,'fictional-prior-proof',now);return a;}
function currentFinancial(parent){return sqlite.prepare('SELECT * FROM parent_financial_access WHERE group_id=? AND parent_account_id=?').get(group,parent.id);}
const keep=family('financial-merge-keep',true),duplicate=family('financial-merge-duplicate');await teachingLink(keep);await teachingLink(duplicate);await moneyAccess(keep);
let plan=await merge.prepareAccountMerge(keep,duplicate.id,true);check(()=>assert.equal(plan.statements.length,0));check(()=>assert.match(plan.error,/财务授权不同/));check(()=>assert.equal(currentFinancial(keep).active,1));check(()=>assert(!currentFinancial(duplicate)));
await moneyAccess(duplicate);plan=await merge.prepareAccountMerge(keep,duplicate.id,true);check(()=>assert(plan.statements.length>0));await moneyAccess(duplicate,'Alpha','financialRevoke');await assert.rejects(d1.batch(plan.statements));checks++;check(()=>assert.ok(sqlite.prepare('SELECT id FROM accounts WHERE id=?').get(duplicate.id)));check(()=>assert.equal(currentFinancial(keep).active,1));
await moneyAccess(duplicate);plan=await merge.prepareAccountMerge(keep,duplicate.id,true);await moneyAccess(keep,'Alpha','financialRevoke');await assert.rejects(d1.batch(plan.statements));checks++;check(()=>assert.ok(sqlite.prepare('SELECT id FROM accounts WHERE id=?').get(duplicate.id)));check(()=>assert.equal(currentFinancial(keep).active,0));
await moneyAccess(keep);const keeperAccess=currentFinancial(keep).id,historyBeforeMerge=sqlite.prepare('SELECT count(*) n FROM parent_financial_events').get().n;plan=await merge.prepareAccountMerge(keep,duplicate.id,true);await d1.batch(plan.statements);check(()=>assert(!sqlite.prepare('SELECT id FROM accounts WHERE id=?').get(duplicate.id)));check(()=>assert.equal(currentFinancial(keep).id,keeperAccess));check(()=>assert.equal(currentFinancial(keep).active,1));check(()=>assert(!currentFinancial(duplicate)));check(()=>assert.equal(sqlite.prepare('SELECT count(*) n FROM parent_financial_events').get().n,historyBeforeMerge));
const target=family('financial-delete-parent');await teachingLink(target);const entries=[{kind:'account',id:target.id}],preview=expect(await post(manage,{action:'previewDelete',entries},chief),200,'delete preview before financial grant');await moneyAccess(target);expect(await post(manage,{action:'permanentDelete',entries,confirm:true,previewAt:preview.previewAt,fingerprint:preview.fingerprint},chief),409,'new financial grant invalidates old delete approval');check(()=>assert.ok(sqlite.prepare('SELECT id FROM accounts WHERE id=?').get(target.id)));
const race=expect(await post(manage,{action:'previewDelete',entries},chief),200,'delete preview before concurrent financial change');check(()=>assert(race.items[0].effects.some(e=>e.table==='parent_financial_access'&&e.count===1)));
beforeBatch=()=>{
 const f=currentFinancial(target),operation=op(),at=new Date().toISOString(),reason='Concurrent financial authorization withdrawal',result={ok:true,access:{id:f.id,linkId:f.link_id,parentId:target.id,studentId:f.student_id,active:false,revision:f.revision+1,linkRevision:f.link_revision,updatedAt:at}},payload={action:'financialRevoke',parentId:target.id,studentId:f.student_id,revision:f.revision,linkRevision:f.link_revision,reason};
 sqlite.prepare('INSERT INTO parent_financial_operations(group_id,operation_id,actor_id,request_hash,execution_id,result_json,created_at) VALUES(?,?,?,?,?,?,?)').run(group,operation,chief.id,createHash('sha256').update(JSON.stringify(payload)).digest('hex'),op(),JSON.stringify(result),at);
 sqlite.prepare('UPDATE parent_financial_access SET active=0,revision=revision+1,updated_by=?,updated_at=?,operation_id=?,reason=? WHERE group_id=? AND id=?').run(chief.id,at,operation,reason,group,f.id);
};
expect(await post(manage,{action:'permanentDelete',entries,confirm:true,previewAt:race.previewAt,fingerprint:race.fingerprint},chief),409,'financial change during delete transaction blocks stale plan');check(()=>assert.ok(sqlite.prepare('SELECT id FROM accounts WHERE id=?').get(target.id)));
const fresh=expect(await post(manage,{action:'previewDelete',entries},chief),200,'fresh financial delete approval'),historyBeforeDelete=sqlite.prepare('SELECT count(*) n FROM parent_financial_events').get().n,studentCount=sqlite.prepare('SELECT count(*) n FROM students').get().n;
// The retained-data contract suspends the login. No link, grant or history
// may be lost, and a formerly revoked grant cannot be reactivated by this operation.
const revoked=currentFinancial(target);
check(()=>assert.equal(revoked.active,0));
const result=expect(await post(manage,{action:'permanentDelete',entries,confirm:true,previewAt:fresh.previewAt,fingerprint:fresh.fingerprint},chief),200,'valid parent deactivation preserves financial authorization history');
check(()=>assert.equal(result.retainedData,true));check(()=>assert.equal(result.deactivatedCount,1));
check(()=>assert.ok(sqlite.prepare('SELECT disabled_at FROM accounts WHERE group_id=? AND id=?').get(group,target.id).disabled_at));
check(()=>assert.deepEqual(currentFinancial(target),revoked));
check(()=>assert.equal(sqlite.prepare('SELECT count(*) n FROM parent_financial_access WHERE group_id=? AND parent_account_id=? AND active=1').get(group,target.id).n,0));
check(()=>assert.equal(sqlite.prepare('SELECT count(*) n FROM sessions WHERE account_id=?').get(target.id).n,0));
// Separately retain the physical cascade assertion on an isolated link removal.
// Roll it back before validating the preserved snapshot.
sqlite.exec('SAVEPOINT link_cascade');
try {
 check(()=>assert.equal(sqlite.prepare('DELETE FROM parent_child_links WHERE group_id=? AND id=?').run(group,revoked.link_id).changes,1));
 check(()=>assert(!currentFinancial(target)));
 check(()=>assert.equal(sqlite.prepare('SELECT count(*) n FROM parent_financial_events').get().n,historyBeforeDelete));
} finally {sqlite.exec('ROLLBACK TO link_cascade; RELEASE link_cascade');}
check(()=>assert.deepEqual(currentFinancial(target),revoked));check(()=>assert.equal(sqlite.prepare('SELECT count(*) n FROM parent_financial_events').get().n,historyBeforeDelete));check(()=>assert.equal(sqlite.prepare('SELECT count(*) n FROM students').get().n,studentCount));check(()=>assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]));
const {checkRestoredParents,checkRestoredParentFinance}=await import('../scripts/backup-order.mjs');check(()=>assert.doesNotThrow(()=>checkRestoredParents(sqlite)));check(()=>assert.doesNotThrow(()=>checkRestoredParentFinance(sqlite)));
console.log(JSON.stringify({suite:'parent-finance-merge-delete-races',checks,productionWrites:false}));sqlite.close();
