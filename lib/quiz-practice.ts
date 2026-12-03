import {requireAdminPermission,adminPermissionStatements,adminPermissionPredicate,adminPermissionFailure,adminPermissionsEnforced} from '@/lib/admin-permission-access';
import type {Account} from '@/lib/auth';
import {isOwnerAccount} from '@/lib/owner';
import {learningDb} from '@/lib/learning-server';
import {operationHash} from '@/lib/learning-operations';
import {QuizError,evaluateQuizAnswer,type QuizAnswer,type QuizContent,type QuizKey} from '@/lib/quiz';
import {quizActor,readQuiz,quizKeys} from '@/lib/quiz-server';
import {quizClassroomEligibleSql,quizStudentEligibleSql,readQuizTargetOptions} from '@/lib/quiz-targets';
import {assignmentSettings,assignmentDate,effectiveQuizDeadline,quizReleaseVisible,scaledQuizScore} from '@/lib/quiz-assignment-rules';
import {quizAssignmentNoticeStatements} from '@/lib/quiz-assignment-notices';
import {practiceQuestions,shuffledQuizItems} from '@/lib/quiz-sampling';
import {quizSharedAccess,quizCreatorSql} from '@/lib/quiz-sharing-access';
import {DEFAULT_GROUP_ID} from '@/lib/group-data';
import {malaysiaDayStart,tickLearnFreeDailyLimit,tickLearnFreeUnlimited} from '@/lib/ticklearn-free';
import {unexpiredPendingAccountSql} from './account-lifecycle';
import {tickLearnSignupReason} from '@/lib/ticklearn-routes';
import type {PracticeAttempt,PracticeAttemptSummary,PracticeAssignment,PracticeResult,PracticeTargetOptions,PracticeState,PracticeEvent,QuizAssignmentSettings,PracticeRecipient} from '@/lib/quiz-practice-types';

type SqlGuard={sql:string;values:unknown[]};
type AssignmentRow={id:string;group_id:string;quiz_id:string;version_id:string;created_by:string;title:string;subject:string;classroom_id:string|null;immediate:number;created_at:string;withdrawn_at:string|null;operation_id:string;request_hash:string;classroomTitle:string|null;teacherName:string;content_json:string;settings_json:string;revision:number;scores_released_at:string|null;answers_released_at:string|null};
type AttemptRow={id:string;current_question_id?:string|null;group_id:string;account_id:string;student_name:string|null;quiz_id:string;version_id:string;assignment_id:string|null;immediate:number;revision:number;status:'in_progress'|'submitted';discarded_at:string|null;order_json:string;answers_json:string;checked_json:string;results_json:string;flagged_json:string;submission_reason:'student'|'timer'|'deadline'|null;submission_due_at:string|null;late:number;started_at:string;deadline_at:string|null;submitted_at:string|null;updated_at:string;score:number;total_score:number;pending_manual:number;operation_id:string;request_hash:string;content_json:string;settings_json:string|null;scores_released_at:string|null;answers_released_at:string|null;recipient_due_at:string|null;assignment_revision:number|null;release_due_at:string|null;attempt_number:number;creator?:string;grading_keys_json?:string;may_review?:number;may_grade?:number};
type Order={questions:string[];options:Record<string,string[]>};
const invalid=(key='quiz.invalidFields'):never=>{throw new QuizError(key);};
function id(value:unknown){return typeof value==='string'&&/^[a-zA-Z0-9_-]{16,100}$/.test(value)?value:invalid();}
function group(a:Account){if(!a.groupId)throw new QuizError('quiz.forbidden',403);return a.groupId;}
export const practiceAuthority=`EXISTS(
  SELECT 1 FROM accounts live JOIN tuition_groups live_group ON live_group.id=? AND live_group.active=1
  WHERE live.id=? AND live.disabled_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM local_credentials cred WHERE cred.account_id=live.id AND cred.must_change_password=1)
    AND (
      (live.role=? AND (live.group_id=? OR ?=1 OR (live.role='learner' AND live.group_id IS NULL AND live_group.id='${DEFAULT_GROUP_ID}'))
        AND coalesce(live.teacher_name,'')=? AND coalesce(live.student_name,'')=?
        AND (live.role IN('admin','parent','learner')
          OR live.role='teacher' AND EXISTS(SELECT 1 FROM teachers t WHERE t.group_id=live_group.id AND t.name=live.teacher_name AND t.active=1)
          OR live.role='student' AND EXISTS(SELECT 1 FROM students s WHERE s.group_id=live_group.id AND s.name=live.student_name AND s.active=1)))
      OR (?='learner' AND live_group.id='${DEFAULT_GROUP_ID}' AND ${unexpiredPendingAccountSql('live')})
    )
)`;
export function practiceAuthorityValues(a:Account){return [group(a),a.id,a.role,group(a),isOwnerAccount(a)?1:0,a.teacherName||'',a.studentName||'',a.role];}
export async function practiceActor(learning=false){const a=await quizActor(true,learning);if(!await learningDb().prepare(`SELECT 1 WHERE ${practiceAuthority}`).bind(...practiceAuthorityValues(a)).first())throw new QuizError('quiz.forbidden',403);return a;}

// Allocation follows current group and active teacher/roster relationships.
// The subject of a Quiz is content metadata, never a teacher permission.
export function assignmentEligibleSql(alias='qa',student='?'){
 const input={groupId:`${alias}.group_id`,subject:`${alias}.subject`,teacherName:`CASE WHEN author.role='teacher' THEN author.teacher_name ELSE NULL END`,studentName:'r.student_name',allowCrossSubject:'1'};
 return `EXISTS(SELECT 1 FROM quiz_practice_recipients r JOIN students s ON s.group_id=r.group_id AND s.name=r.student_name AND s.active=1 JOIN accounts author ON author.id=${alias}.created_by AND author.disabled_at IS NULL WHERE r.assignment_id=${alias}.id AND r.group_id=${alias}.group_id AND r.student_name=${student} AND (author.role='admin' OR author.role='teacher' AND author.group_id=${alias}.group_id AND EXISTS(SELECT 1 FROM teachers teacher WHERE teacher.group_id=${alias}.group_id AND teacher.name=author.teacher_name AND teacher.active=1)) AND ((${alias}.classroom_id IS NULL AND ${quizStudentEligibleSql(input)}) OR (${alias}.classroom_id IS NOT NULL AND ${quizClassroomEligibleSql({...input,classroomId:`${alias}.classroom_id`})})))`;
}
function ownAccess(a:Account,alias='pa',discardOwnHistory=false):SqlGuard{
 const permission=adminPermissionPredicate(a,'quizzes.view'),shared=quizSharedAccess(a,'own_quiz','own_version');
 // Assignment grants keep their saved version; live self-practice still needs
 // the current sharing grant. Submitted answers remain the account's history.
 const selfSource=`EXISTS(SELECT 1 FROM quiz_versions own_version JOIN quizzes own_quiz ON own_quiz.id=own_version.quiz_id JOIN tuition_groups own_group ON own_group.id=own_quiz.group_id AND own_group.active=1 WHERE own_version.id=${alias}.version_id AND own_quiz.id=${alias}.quiz_id AND own_quiz.deleted_at IS NULL AND own_quiz.public_blocked_at IS NULL AND ((own_quiz.group_id=${alias}.group_id AND own_quiz.owner_id=${alias}.account_id AND EXISTS(SELECT 1 FROM accounts own_creator WHERE own_creator.id=${alias}.account_id AND own_creator.role IN('teacher','admin') AND own_creator.disabled_at IS NULL)) OR ${shared.sql}))`;
 const learnerHistory=a.role==='student'&&a.activationReason===tickLearnSignupReason;
 const identity=`(${alias}.student_name IS ?${learnerHistory?` OR (${alias}.assignment_id IS NULL AND ${alias}.student_name IS NULL)`:''})`;
 return {sql:`(${permission.sql}) AND ${alias}.group_id=? AND ${alias}.account_id=? AND ${identity} AND ((${alias}.assignment_id IS NULL AND (${alias}.status='submitted' OR ${discardOwnHistory?'1':selfSource})) OR (${alias}.assignment_id IS NOT NULL AND EXISTS(SELECT 1 FROM quiz_practice_assignments qa WHERE qa.id=${alias}.assignment_id AND qa.group_id=${alias}.group_id AND ${assignmentEligibleSql('qa',`${alias}.student_name`)})))`,values:[...permission.args,group(a),a.id,a.role==='student'?a.studentName:null,...discardOwnHistory?[]:shared.args]};
}
function ownsAttempt(a:Account,row:AttemptRow) {
 return row.account_id===a.id && row.group_id===group(a) &&
   (row.student_name===(a.role==='student'?a.studentName:null) ||
     (a.role==='student' && a.activationReason===tickLearnSignupReason && row.student_name===null && row.assignment_id===null));
}
function reviewGuard(a:Account,alias='pa',key='quizAssignments.view'):SqlGuard{
 if(a.role==='admin'){const permission=adminPermissionPredicate(a,key);return {sql:`${alias}.group_id=? AND ${adminPermissionsEnforced()?`${alias}.student_name IS NOT NULL`:'1'} AND (${permission.sql})`,values:[group(a),...permission.args]};}if(a.role!=='teacher')return {sql:'0',values:[]};
 const input={groupId:`${alias}.group_id`,subject:"''",teacherName:'?',studentName:`${alias}.student_name`,allowCrossSubject:'1'};
 return {sql:`${alias}.group_id=? AND ${alias}.student_name IS NOT NULL AND (EXISTS(SELECT 1 FROM quiz_practice_assignments qa WHERE qa.id=${alias}.assignment_id AND qa.group_id=${alias}.group_id AND qa.created_by=? AND ${assignmentEligibleSql('qa',`${alias}.student_name`)}) OR (${alias}.assignment_id IS NULL AND ${quizStudentEligibleSql(input)}))`,values:[group(a),a.id,a.teacherName||'']};
}
function allAccess(a:Account,alias='pa',discardOwnHistory=false):SqlGuard{const own=ownAccess(a,alias,discardOwnHistory),review=reviewGuard(a,alias);return {sql:`((${own.sql}) OR (${review.sql}))`,values:[...own.values,...review.values]};}
// An assignment records the authorised immutable version at publication time.
// Ordinary sharing withdrawal/deletion cannot invalidate that existing grant.
function assignmentSourceSql(alias='qa'){return `EXISTS(SELECT 1 FROM quiz_versions sv JOIN quizzes sq ON sq.id=sv.quiz_id WHERE sv.id=${alias}.version_id AND sq.id=${alias}.quiz_id AND sq.public_blocked_at IS NULL)`;}
export function makePracticeOrder(c:QuizContent):Order{const questions=practiceQuestions(c);return {questions:questions.map(q=>q.id),options:Object.fromEntries(questions.map(q=>[q.id,(c.shuffleOptions?shuffledQuizItems(q.options):q.options).map(o=>o.id)]))};}
export function orderedPracticeContent(content:QuizContent,rawOrder:string):QuizContent{const order=JSON.parse(rawOrder) as Order,qmap=new Map(content.questions.map(q=>[q.id,q]));if(!Array.isArray(order.questions)||!order.questions.length||new Set(order.questions).size!==order.questions.length||!order.options||typeof order.options!=='object')throw new QuizError('quiz.unavailable',503);return {...content,questions:order.questions.map(qid=>{const q=qmap.get(qid);if(!q)throw new QuizError('quiz.unavailable',503);const optionIds=order.options[qid]||[],omap=new Map(q.options.map(o=>[o.id,o]));if(!Array.isArray(optionIds)||new Set(optionIds).size!==optionIds.length||optionIds.length!==q.options.length)throw new QuizError('quiz.unavailable',503);return {...q,options:optionIds.map(oid=>{const o=omap.get(oid);if(!o)throw new QuizError('quiz.unavailable',503);return o;})};})};}
function resultsFor(c:QuizContent,keys:QuizKey[],answers:Record<string,QuizAnswer>,questionIds?:Set<string>):PracticeResult[]{const keyMap=new Map(keys.map(key=>[key.questionId,key]));return c.questions.filter(q=>!questionIds||questionIds.has(q.id)).map(q=>{const key=keyMap.get(q.id);if(!key)throw new QuizError('quiz.unavailable',503);return {questionId:q.id,...evaluateQuizAnswer(q,key,answers[q.id]||{})};});}
function totals(results:PracticeResult[]){return {score:Math.round(results.reduce((n,r)=>n+(r.points||0),0)*100)/100,pending:results.filter(r=>r.points===null).length};}
export function checkedPracticeAnswers(content:QuizContent,value:unknown):Record<string,QuizAnswer>{
 if(!value||typeof value!=='object'||Array.isArray(value))return invalid();const out:Record<string,QuizAnswer>=Object.create(null),entries=Object.entries(value);if(entries.length>content.questions.length)return invalid();
 for(const [qid,raw] of entries){const q=content.questions.find(q=>q.id===qid);if(!q||!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();const answer=raw as Record<string,unknown>;if(Object.keys(answer).some(k=>!['optionId','text','unit'].includes(k)))return invalid();
  if(q.type==='mcq'||q.type==='true_false'){if(answer.text!==undefined||answer.unit!==undefined||answer.optionId!==undefined&&(typeof answer.optionId!=='string'||!q.options.some(o=>o.id===answer.optionId)))return invalid();out[qid]=answer.optionId?{optionId:String(answer.optionId)}:{};}
  else{if(answer.optionId!==undefined||answer.text!==undefined&&(typeof answer.text!=='string'||answer.text.length>6000)||answer.unit!==undefined&&(typeof answer.unit!=='string'||answer.unit.length>40))return invalid();out[qid]={...(answer.text!==undefined?{text:String(answer.text)}:{}),...(answer.unit!==undefined?{unit:String(answer.unit)}:{})};}
 }return out;
}
function flags(content:QuizContent,value:unknown,previous='[]'){if(value===undefined)return JSON.parse(previous) as string[];if(!Array.isArray(value)||value.length>content.questions.length||value.some(v=>typeof v!=='string'||!content.questions.some(q=>q.id===v)))return invalid();return [...new Set(value as string[])];}
async function operationReplay(a:Account,data:Record<string,unknown>){const operation=id(data.operationId),hash=await operationHash(data),prior=await learningDb().prepare('SELECT group_id,actor_id,request_hash,record_id,kind FROM quiz_practice_operations WHERE id=?').bind(operation).first<{group_id:string;actor_id:string;request_hash:string;record_id:string;kind:string}>();if(prior&&(prior.group_id!==group(a)||prior.actor_id!==a.id||prior.request_hash!==hash||prior.kind!==data.action))throw new QuizError('quiz.conflict',409);return {operation,hash,prior};}
function operationStatement(a:Account,operation:string,hash:string,recordId:string,kind:string,now:string){return learningDb().prepare('INSERT INTO quiz_practice_operations(id,group_id,actor_id,record_id,kind,request_hash,created_at) SELECT ?,?,?,?,?,?,? WHERE changes()=1').bind(operation,group(a),a.id,recordId,kind,hash,now);}
function operationGuard(operation:string){return {sql:'EXISTS(SELECT 1 FROM quiz_practice_operations WHERE id=?)',values:[operation]};}
function eventStatement(a:Account|null,eventId:string,groupId:string,assignmentId:string|null,attemptId:string|null,action:string,before:unknown,after:unknown,at:string,guard:SqlGuard){return learningDb().prepare('INSERT OR IGNORE INTO quiz_practice_events(id,group_id,assignment_id,attempt_id,actor_id,action,before_json,after_json,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE '+guard.sql).bind(eventId,groupId,assignmentId,attemptId,a?.id||null,action,before==null?null:JSON.stringify(before),after==null?null:JSON.stringify(after),at,...guard.values);}
function notices(assignmentId:string|null,groupId:string,eventId:string,at:string,guard:SqlGuard,kind:'assigned'|'updated'|'retake_granted'|'pending_marking',attemptId?:string,studentName?:string){return assignmentId?quizAssignmentNoticeStatements({groupId,assignmentId,eventId,at,guard:guard.sql,guardArgs:guard.values,kind,attemptId,studentName}):[];}
function settings(row:{settings_json:string|null;content_json:string}){return assignmentSettings(row.settings_json?JSON.parse(row.settings_json):undefined,JSON.parse(row.content_json));}
const attemptJoins=`FROM quiz_practice_attempts pa JOIN quiz_versions v ON v.id=pa.version_id JOIN quizzes source_quiz ON source_quiz.id=pa.quiz_id JOIN accounts source_author ON source_author.id=source_quiz.owner_id LEFT JOIN quiz_practice_assignments qa ON qa.id=pa.assignment_id AND qa.group_id=pa.group_id LEFT JOIN quiz_practice_recipients pr ON pr.assignment_id=qa.id AND pr.group_id=qa.group_id AND pr.student_name=pa.student_name`;
const attemptFields=`pa.*,v.content_json,${quizCreatorSql('source_quiz','v','source_author')} AS creator,qa.settings_json,qa.revision AS assignment_revision,qa.scores_released_at,qa.answers_released_at,pr.due_at AS recipient_due_at,(SELECT max(coalesce(release_r.due_at,json_extract(qa.settings_json,'$.dueAt'))) FROM quiz_practice_recipients release_r WHERE release_r.assignment_id=qa.id AND release_r.group_id=qa.group_id) AS release_due_at`;
async function loadedAttempt(a:Account,attemptId:string,discardOwnHistory=false){const access=allAccess(a,'pa',discardOwnHistory),review=reviewGuard(a),grade=reviewGuard(a,'pa','quizAssignments.grade');const row=await learningDb().prepare(`SELECT ${attemptFields},CASE WHEN (${review.sql}) THEN 1 ELSE 0 END AS may_review,CASE WHEN (${grade.sql}) THEN 1 ELSE 0 END AS may_grade ${attemptJoins} WHERE pa.id=? AND pa.discarded_at IS NULL AND ${access.sql}`).bind(...review.values,...grade.values,id(attemptId),...access.values).first<AttemptRow>();if(!row)throw new QuizError('quiz.notFound',404);return row;}
// A key snapshot belongs to this loaded row/request only. Never share it across
// accounts or requests; release policies still run when projecting the response.
async function attemptKeys(row:AttemptRow){if(!row.grading_keys_json)row.grading_keys_json=JSON.stringify(await quizKeys(row.version_id));const selected=new Set((JSON.parse(row.order_json) as Order).questions);return (JSON.parse(row.grading_keys_json) as QuizKey[]).filter(key=>selected.has(key.questionId));}
async function mayReview(a:Account,row:AttemptRow){if(!['teacher','admin'].includes(a.role)||!row.student_name)return false;if(row.may_review!==undefined)return Boolean(row.may_review);const access=reviewGuard(a);return Boolean(await learningDb().prepare(`SELECT 1 FROM quiz_practice_attempts pa WHERE pa.id=? AND ${access.sql}`).bind(row.id,...access.values).first());}
function viewSummary(a:Account,row:AttemptRow,reviewer:boolean):PracticeAttemptSummary{
 const policy=settings(row),now=new Date().toISOString(),done=row.status==='submitted',releaseDue=row.release_due_at||policy.dueAt,content=JSON.parse(row.content_json);
 const order=JSON.parse(row.order_json) as Order,answers=JSON.parse(row.answers_json) as Record<string,QuizAnswer>,answeredCount=order.questions.filter(qid=>Boolean(answers[qid]?.optionId||answers[qid]?.text?.trim())).length;
 const currentQuestionId=row.current_question_id&&order.questions.includes(row.current_question_id)?row.current_question_id:order.questions.find(qid=>!answers[qid]?.optionId&&!answers[qid]?.text?.trim())||order.questions[0]||null;
 const scoreVisible=reviewer||done&&quizReleaseVisible(policy.scoreRelease,row.scores_released_at,releaseDue,now),answersVisible=reviewer||done&&quizReleaseVisible(policy.answerRelease,row.answers_released_at,releaseDue,now);
 return {id:row.id,quizId:row.quiz_id,assignmentId:row.assignment_id,versionId:row.version_id,currentQuestionId,answeredCount,questionCount:order.questions.length,title:content.title,subject:content.subject,creator:row.creator,studentName:row.student_name,accountId:row.account_id,kind:policy.kind,immediate:Boolean(row.immediate),revision:row.revision,status:row.status,startedAt:row.started_at,deadlineAt:effectiveQuizDeadline(row.deadline_at,policy,row.recipient_due_at),submittedAt:row.submitted_at,updatedAt:row.updated_at,submissionReason:row.submission_reason,late:Boolean(row.late),attemptNumber:row.attempt_number||1,score:scoreVisible?scaledQuizScore(row.score,row.total_score,policy.scoreMax):null,totalScore:policy.scoreMax??row.total_score,rawScore:scoreVisible?row.score:null,rawTotalScore:row.total_score,scoreVisible,answersVisible,pendingManual:row.pending_manual,canGrade:done&&reviewer&&(row.may_grade===undefined||Boolean(row.may_grade)),canAnswer:ownsAttempt(a,row)};
}
async function viewAttempt(a:Account,row:AttemptRow):Promise<PracticeAttempt>{
 const reviewer=await mayReview(a,row),policy=settings(row);
 const summary=viewSummary(a,row,reviewer),content=orderedPracticeContent(JSON.parse(row.content_json),row.order_json),keys=await attemptKeys(row),checked=JSON.parse(row.checked_json) as string[];
 const showSolutions=reviewer||policy.showSolutions;
 const checkedIds=new Set(checked),keyByQuestion=new Map(keys.map(key=>[key.questionId,key]));
 const results=(JSON.parse(row.results_json) as PracticeResult[]).flatMap(result=>{
  const key=keyByQuestion.get(result.questionId),wasChecked=checkedIds.has(result.questionId);
  const checkedChoice=row.immediate&&wasChecked&&key?.mode==='choice'?key:null;
  const correctOptionId=checkedChoice?.correctOptionId;
  const solution=showSolutions&&!summary.answersVisible?checkedChoice?.explanation?.trim():undefined;
  if(!summary.answersVisible&&!correctOptionId&&!(row.status==='in_progress'&&wasChecked))return [];
  return [{
   ...result,
   ...(!summary.scoreVisible&&row.status==='submitted'?{points:null}:{}),
   ...(correctOptionId?{correctOptionId}:{}),
   ...(solution?{solution}:{}),
   ...(summary.answersVisible&&key?{key:{correctOptionId:key.correctOptionId,accepted:key.accepted,unit:key.unit,explanation:showSolutions?key.explanation:'',rubric:key.rubric}}:{}),
  }];
 });
 // A self-practice timer is fixed when the attempt starts, independently of the authored version.
 const timeLimitSeconds=row.assignment_id?policy.timeLimitSeconds:row.deadline_at?Math.round((Date.parse(row.deadline_at)-Date.parse(row.started_at))/1000):null;
 return {...summary,content:{...content,timeLimitSeconds},answers:JSON.parse(row.answers_json),flaggedQuestionIds:JSON.parse(row.flagged_json||'[]'),checkedQuestionIds:checked,manualQuestionIds:keys.filter(k=>k.mode==='manual').map(k=>k.questionId),results};
}
function assignmentSnapshot(row:AttemptRow):SqlGuard{return row.assignment_id?{sql:'EXISTS(SELECT 1 FROM quiz_practice_assignments snapshot WHERE snapshot.id=? AND snapshot.revision=?)',values:[row.assignment_id,row.assignment_revision]}:{sql:'1',values:[]};}
function expiration(a:Account,row:AttemptRow,keys:QuizKey[],discardOwnHistory=false){
 const policy=settings(row),deadline=effectiveQuizDeadline(row.deadline_at,policy,row.recipient_due_at),now=new Date().toISOString();if(row.discarded_at||row.status!=='in_progress'||!deadline||deadline>now)return null;
 const result=resultsFor(orderedPracticeContent(JSON.parse(row.content_json),row.order_json),keys,JSON.parse(row.answers_json)),sum=totals(result),access=allAccess(a,'pa',discardOwnHistory),snapshot=assignmentSnapshot(row),due=row.recipient_due_at||policy.dueAt,reason=policy.latePolicy==='reject'&&due&&deadline===due?'deadline':'timer';
 const updated={...row,status:'submitted' as const,submitted_at:deadline,updated_at:now,revision:row.revision+1,results_json:JSON.stringify(result),score:sum.score,pending_manual:sum.pending,submission_reason:reason as 'deadline'|'timer',submission_due_at:due,late:due&&deadline>due?1:0};
 const update=learningDb().prepare(`UPDATE quiz_practice_attempts AS pa SET status='submitted',submitted_at=?,updated_at=?,revision=revision+1,results_json=?,score=?,pending_manual=?,submission_reason=?,submission_due_at=?,late=? WHERE id=? AND revision=? AND status='in_progress' AND discarded_at IS NULL AND ${practiceAuthority} AND ${access.sql} AND ${snapshot.sql}`).bind(deadline,now,updated.results_json,sum.score,sum.pending,reason,due,updated.late,row.id,row.revision,...practiceAuthorityValues(a),...access.values,...snapshot.values);
 const guard={sql:"EXISTS(SELECT 1 FROM quiz_practice_attempts WHERE id=? AND revision=? AND status='submitted' AND submission_reason=? AND submitted_at=?)",values:[row.id,updated.revision,reason,deadline]},eventId='timeout_'+row.id;
 return {updated,statements:[update,eventStatement(null,eventId,row.group_id,row.assignment_id,row.id,'auto_submit',{status:'in_progress',revision:row.revision},{reason,effectiveSubmittedAt:deadline,processedAt:now,score:sum.score,pendingManual:sum.pending},now,guard),...notices(row.assignment_id,row.group_id,eventId,now,guard,'pending_marking',row.id)]};
}
function hasExpired(row:AttemptRow){if(row.discarded_at||row.status!=='in_progress')return false;const deadline=effectiveQuizDeadline(row.deadline_at,settings(row),row.recipient_due_at);return Boolean(deadline&&deadline<=new Date().toISOString());}
async function expireAttempt(a:Account,row:AttemptRow,discardOwnHistory=false){if(!hasExpired(row))return row;const result=expiration(a,row,await attemptKeys(row),discardOwnHistory);if(!result)return row;const saved=await learningDb().batch(result.statements);return saved[0].meta.changes?result.updated:loadedAttempt(a,row.id,discardOwnHistory);}
async function attemptResponse(a:Account,row:AttemptRow){return {attempt:await viewAttempt(a,await expireAttempt(a,row)),serverNow:new Date().toISOString()};}
export async function getPracticeAttempt(a:Account,attemptId:string){return attemptResponse(a,await loadedAttempt(a,attemptId));}
export async function discardPractice(a:Account,data:Record<string,unknown>){
 if(data.action!=='discard'||Object.keys(data).some(key=>!['action','attemptId','revision','operationId'].includes(key))||!Number.isSafeInteger(data.revision)||Number(data.revision)<1)return invalid();
 const attemptId=id(data.attemptId),replay=await operationReplay(a,data);
 if(replay.prior)return {ok:true,id:replay.prior.record_id,replayed:true};
 const row=await loadedAttempt(a,attemptId,true);
 if(!ownsAttempt(a,row)||row.assignment_id!==null)throw new QuizError('quiz.forbidden',403);
 // A completed timer is an assessment result, even when the browser has not
 // refreshed it yet. Finalise it before refusing to discard its record.
 const current=await expireAttempt(a,row,true);
 if(current.status!=='in_progress')throw new QuizError('quiz.practiceFinished',409);
 if(current.revision!==data.revision)throw new QuizError('quiz.conflict',409);
 const now=new Date().toISOString(),access=ownAccess(a,'pa',true),guard=operationGuard(replay.operation),db=learningDb();
 const update=db.prepare(`UPDATE quiz_practice_attempts AS pa SET discarded_at=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND status='in_progress' AND discarded_at IS NULL AND assignment_id IS NULL AND (deadline_at IS NULL OR deadline_at>?) AND ${practiceAuthority} AND ${access.sql}`).bind(now,now,attemptId,current.revision,now,...practiceAuthorityValues(a),...access.values);
 try{
  const result=await db.batch([update,operationStatement(a,replay.operation,replay.hash,attemptId,'discard',now),eventStatement(a,replay.operation,row.group_id,null,attemptId,'discard',{revision:current.revision},{revision:current.revision+1,discardedAt:now},now,guard)]);
  if(!result[0].meta.changes)throw new QuizError('quiz.conflict',409);
 }catch(error){if(adminPermissionFailure(error))throw error;const retry=await operationReplay(a,data);if(retry.prior)return {ok:true,id:retry.prior.record_id,replayed:true};throw error;}
 return {ok:true,id:attemptId};
}
export async function practiceTargets(a:Account,subject?:string):Promise<PracticeTargetOptions>{return readQuizTargetOptions(a,subject);}

export async function assignPractice(a:Account,data:Record<string,unknown>){
 await requireAdminPermission(a,'quizAssignments.assign');
 if(!['teacher','admin'].includes(a.role))throw new QuizError('quiz.forbidden',403);const replay=await operationReplay(a,data);if(replay.prior)return {id:replay.prior.record_id,replayed:true};
 const assignmentId=id(data.id),quizId=id(data.quizId),classroomId=data.classroomId==null?null:id(data.classroomId),g=group(a),[source,targets]=await Promise.all([readQuiz(a,quizId,data.bank===true),practiceTargets(a)]),policy=assignmentSettings(data.settings,source.content);
 if(source.content.mode==='worked_solution')throw new QuizError('quiz.workedOnly',409);
 if(policy.kind==='homework'&&!classroomId)throw new QuizError('quiz.homeworkClassRequired');
 if(classroomId&&data.studentNames!=null||!classroomId&&!Array.isArray(data.studentNames))return invalid();let names:string[];
 if(classroomId){const target=targets.classrooms.find(c=>c.id===classroomId);if(!target)throw new QuizError('quiz.practiceTarget',403);names=target.students;}
 else{if((data.studentNames as unknown[]).some(n=>typeof n!=='string'))return invalid();names=[...new Set(data.studentNames as string[])];if(names.some(n=>!targets.students.some(s=>s.studentName===n)))throw new QuizError('quiz.practiceTarget',403);}
 if(!names.length||names.length>200)throw new QuizError('quiz.practiceTarget');if(data.immediate!==undefined&&typeof data.immediate!=='boolean'||policy.kind==='quiz'&&data.immediate===true)return invalid('quiz.invalidAssignmentSettings');
 const now=new Date().toISOString(),db=learningDb(),v=source.v.id;if(policy.dueAt&&policy.dueAt<=now)throw new QuizError('quiz.invalidSchedule');
 const shared=quizSharedAccess(a,'sq','sv'),sourceGuard=`EXISTS(SELECT 1 FROM quiz_versions sv JOIN quizzes sq ON sq.id=sv.quiz_id JOIN tuition_groups sg ON sg.id=sq.group_id AND sg.active=1 WHERE sv.id=? AND sq.deleted_at IS NULL AND sq.public_blocked_at IS NULL AND ((sq.group_id=? AND sq.owner_id=? AND sv.revision=sq.revision) OR ${shared.sql}))`;
 const input={groupId:'?',subject:"''",...(a.role==='teacher'?{teacherName:'?'}:{}),allowCrossSubject:'1'},inputValues=[g,...(a.role==='teacher'?[a.teacherName]:[])];
 const classGuard=classroomId?{sql:quizClassroomEligibleSql({...input,classroomId:'?'}),values:[...inputValues,classroomId]}:{sql:'1',values:[]};
 const recipientsSql=classroomId?quizClassroomEligibleSql({...input,classroomId:'?',studentName:'chosen.value'}):quizStudentEligibleSql({...input,studentName:'chosen.value'}),recipientsValues=classroomId?[...inputValues,classroomId]:inputValues;
 const update=db.prepare(`INSERT INTO quiz_practice_assignments(id,group_id,quiz_id,version_id,created_by,title,subject,classroom_id,immediate,created_at,operation_id,request_hash,settings_json) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${practiceAuthority} AND ${sourceGuard} AND ${classGuard.sql} AND NOT EXISTS(SELECT 1 FROM json_each(?) chosen WHERE NOT (${recipientsSql}))`).bind(assignmentId,g,source.q.id,v,a.id,source.content.title,source.content.subject,classroomId,data.immediate===true?1:0,now,replay.operation,replay.hash,JSON.stringify(policy),...practiceAuthorityValues(a),v,g,a.id,...shared.args,...classGuard.values,JSON.stringify(names),...recipientsValues);
 const guard=operationGuard(replay.operation);
 try{const result=await db.batch([update,operationStatement(a,replay.operation,replay.hash,assignmentId,'assign',now),db.prepare('INSERT INTO quiz_practice_recipients(assignment_id,group_id,student_name) SELECT ?,?,value FROM json_each(?) WHERE '+guard.sql).bind(assignmentId,g,JSON.stringify(names),...guard.values),eventStatement(a,replay.operation,g,assignmentId,null,'publish',null,{...policy,immediate:data.immediate===true,recipientCount:names.length},now,guard),...notices(assignmentId,g,replay.operation,now,guard,'assigned'),...adminPermissionStatements(a,'quizAssignments.assign')]);if(!result[0].meta.changes)throw new QuizError('quiz.conflict',409);}catch(error){if(adminPermissionFailure(error))throw error;const retry=await operationReplay(a,data);if(retry.prior)return {id:retry.prior.record_id,replayed:true};throw error;}return {id:assignmentId};
}

async function resumeOperation(a:Account,data:Record<string,unknown>,attemptId:string){
 const replay=await operationReplay(a,data);if(replay.prior)return getPracticeAttempt(a,replay.prior.record_id);
 const permission=adminPermissionPredicate(a,'quizzes.view'),now=new Date().toISOString();await learningDb().prepare(`INSERT OR IGNORE INTO quiz_practice_operations(id,group_id,actor_id,record_id,kind,request_hash,created_at) SELECT ?,?,?,?,?,?,? WHERE ${practiceAuthority} AND (${permission.sql})`).bind(replay.operation,group(a),a.id,attemptId,'start',replay.hash,now,...practiceAuthorityValues(a),...permission.args).run();
 const claimed=await operationReplay(a,data);if(!claimed.prior)throw new QuizError('quiz.conflict',409);return getPracticeAttempt(a,claimed.prior.record_id);
}
export async function startPractice(a:Account,data:Record<string,unknown>){
 await requireAdminPermission(a,'quizzes.view');
 const replay=await operationReplay(a,data);if(replay.prior)return getPracticeAttempt(a,replay.prior.record_id);
 const assignmentId=data.assignmentId==null?null:id(data.assignmentId),db=learningDb(),g=group(a);let content:QuizContent,versionId:string,quizId:string,immediate:boolean,live:SqlGuard,policy:QuizAssignmentSettings,max:number|null=null;
 if(assignmentId){
  if(a.role!=='student'||!a.studentName)throw new QuizError('quiz.forbidden',403);
  const qa=await db.prepare(`SELECT qa.*,v.content_json,recipient.due_at,recipient.extra_attempts FROM quiz_practice_assignments qa JOIN quiz_versions v ON v.id=qa.version_id JOIN quiz_practice_recipients recipient ON recipient.assignment_id=qa.id AND recipient.group_id=qa.group_id AND recipient.student_name=? WHERE qa.id=? AND qa.group_id=? AND qa.withdrawn_at IS NULL AND ${assignmentEligibleSql('qa','recipient.student_name')} AND ${assignmentSourceSql()}`).bind(a.studentName,assignmentId,g).first<AssignmentRow&{due_at:string|null;extra_attempts:number}>();if(!qa)throw new QuizError('quiz.notFound',404);
  content=JSON.parse(qa.content_json);versionId=qa.version_id;quizId=qa.quiz_id;immediate=Boolean(qa.immediate);policy=settings(qa);const now=new Date().toISOString(),due=qa.due_at||policy.dueAt;
  const active=await db.prepare("SELECT id FROM quiz_practice_attempts WHERE group_id=? AND student_name=? AND assignment_id=? AND status='in_progress' AND discarded_at IS NULL ORDER BY started_at DESC,id DESC LIMIT 1").bind(g,a.studentName,assignmentId).first<{id:string}>();if(active){const resumed=await getPracticeAttempt(a,active.id);if(resumed.attempt.status==='in_progress')return resumeOperation(a,data,active.id);}
  if(policy.startsAt&&now<policy.startsAt)throw new QuizError('quiz.notOpen',409);if(policy.latePolicy==='reject'&&due&&due<=now)throw new QuizError('quiz.assignmentClosed',409);
  max=policy.maxAttempts===null?null:policy.maxAttempts+qa.extra_attempts;
  const count=await db.prepare('SELECT count(*) AS count FROM quiz_practice_attempts WHERE group_id=? AND assignment_id=? AND student_name=?').bind(g,assignmentId,a.studentName).first<{count:number}>();if(max!==null&&(count?.count||0)>=max)throw new QuizError('quiz.attemptLimit',409);
  live={sql:`EXISTS(SELECT 1 FROM quiz_practice_assignments qa JOIN quiz_practice_recipients live_r ON live_r.assignment_id=qa.id AND live_r.group_id=qa.group_id AND live_r.student_name=? WHERE qa.id=? AND qa.group_id=? AND qa.revision=? AND qa.withdrawn_at IS NULL AND ${assignmentEligibleSql('qa','live_r.student_name')} AND ${assignmentSourceSql()}) AND NOT EXISTS(SELECT 1 FROM quiz_practice_attempts p WHERE p.group_id=? AND p.assignment_id=? AND p.student_name=? AND p.status='in_progress' AND p.discarded_at IS NULL) ${max===null?'':'AND (SELECT count(*) FROM quiz_practice_attempts p WHERE p.group_id=? AND p.assignment_id=? AND p.student_name=?)<?'}`,values:[a.studentName,assignmentId,g,qa.revision,g,assignmentId,a.studentName,...(max===null?[]:[g,assignmentId,a.studentName,max])]};
 }else{
  if(data.immediate!==undefined&&typeof data.immediate!=='boolean')return invalid();const bank=['student','parent','learner'].includes(a.role)||data.bank===true,source=await readQuiz(a,id(data.quizId),bank);content=source.content;if(content.mode==='worked_solution')throw new QuizError('quiz.workedOnly',409);versionId=source.v.id;quizId=source.q.id;immediate=data.immediate===true;policy=assignmentSettings({timeLimitSeconds:data.timeLimitSeconds},content);
  const active=await db.prepare("SELECT id FROM quiz_practice_attempts WHERE group_id=? AND account_id=? AND quiz_id=? AND assignment_id IS NULL AND status='in_progress' AND discarded_at IS NULL ORDER BY started_at DESC,id DESC LIMIT 1").bind(g,a.id,quizId).first<{id:string}>();if(active){const resumed=await getPracticeAttempt(a,active.id);if(resumed.attempt.status==='in_progress')return resumeOperation(a,data,active.id);}
  const shared=quizSharedAccess(a,'sq','sv');
  live={sql:`EXISTS(SELECT 1 FROM quizzes sq JOIN quiz_versions sv ON sv.quiz_id=sq.id JOIN tuition_groups sg ON sg.id=sq.group_id AND sg.active=1 WHERE sq.id=? AND sv.id=? AND sq.deleted_at IS NULL AND sq.public_blocked_at IS NULL AND ((${bank?0:1}=1 AND sq.group_id=? AND sq.owner_id=? AND sv.revision=sq.revision) OR ${shared.sql})) AND NOT EXISTS(SELECT 1 FROM quiz_practice_attempts p WHERE p.group_id=? AND p.account_id=? AND p.quiz_id=? AND p.assignment_id IS NULL AND p.status='in_progress' AND p.discarded_at IS NULL)`,values:[quizId,versionId,g,a.id,...shared.args,g,a.id,quizId]};
 }
 const order=makePracticeOrder({...content,shuffleQuestions:policy.shuffleQuestions,shuffleOptions:policy.shuffleOptions}),selectedContent=orderedPracticeContent(content,JSON.stringify(order)),now=new Date().toISOString(),attemptId=crypto.randomUUID(),deadline=policy.timeLimitSeconds?new Date(Date.parse(now)+policy.timeLimitSeconds*1000).toISOString():null,total=Math.round(selectedContent.questions.reduce((n,q)=>n+q.points,0)*100)/100;
 const limited=a.role==='learner'&&!tickLearnFreeUnlimited(),quota=`(SELECT count(*) FROM quiz_practice_attempts
   WHERE group_id=? AND account_id=? AND assignment_id IS NULL AND started_at>=?) < ?`;
 const quotaValues=[g,a.id,malaysiaDayStart(Date.parse(now)),tickLearnFreeDailyLimit()];
 const insert=db.prepare(`INSERT INTO quiz_practice_attempts(id,group_id,account_id,student_name,quiz_id,version_id,assignment_id,immediate,order_json,started_at,deadline_at,updated_at,total_score,operation_id,request_hash,attempt_number) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,(SELECT count(*)+1 FROM quiz_practice_attempts numbered WHERE numbered.group_id=? AND numbered.quiz_id=? AND numbered.assignment_id IS ? AND ${assignmentId?'numbered.student_name=?':'numbered.account_id=?'}) WHERE ${practiceAuthority} AND ${live.sql}${limited?' AND '+quota:''}`).bind(attemptId,g,a.id,a.role==='student'?a.studentName:null,quizId,versionId,assignmentId,immediate?1:0,JSON.stringify(order),now,deadline,now,total,replay.operation,replay.hash,g,quizId,assignmentId,assignmentId?a.studentName:a.id,...practiceAuthorityValues(a),...live.values,...(limited?quotaValues:[])),guard=operationGuard(replay.operation);
 try {
  const result=await db.batch([insert,operationStatement(a,replay.operation,replay.hash,attemptId,'start',now),eventStatement(a,replay.operation,g,assignmentId,attemptId,'start',null,{startedAt:now,personalDeadlineAt:deadline,versionId},now,guard),...adminPermissionStatements(a,'quizzes.view')]);
  if(!result[0].meta.changes){
   if(limited&&!await db.prepare(`SELECT 1 WHERE ${quota}`).bind(...quotaValues).first())throw new QuizError('quiz.freeLimit',429);
   throw new QuizError('quiz.conflict',409);
  }
 }catch(error){if(adminPermissionFailure(error))throw error;const retry=await operationReplay(a,data);if(retry.prior)return getPracticeAttempt(a,retry.prior.record_id);throw error;}
 return getPracticeAttempt(a,attemptId);
}

export async function updatePractice(a:Account,data:Record<string,unknown>){
 const action=String(data.action);if(!['save','check','submit'].includes(action))return invalid();const replay=await operationReplay(a,data);if(replay.prior)return getPracticeAttempt(a,replay.prior.record_id);const row=await loadedAttempt(a,id(data.attemptId));
 if(data.deferCompletion!==undefined&&typeof data.deferCompletion!=='boolean')return invalid();
 if(!ownsAttempt(a,row))throw new QuizError('quiz.forbidden',403);if(row.status!=='in_progress')throw new QuizError('quiz.practiceFinished',409);if(row.revision!==data.revision)throw new QuizError('quiz.conflict',409);
 const policy=settings(row),deadline=effectiveQuizDeadline(row.deadline_at,policy,row.recipient_due_at);if(deadline&&deadline<=new Date().toISOString())return attemptResponse(a,row);
 // A browser clock or stale deadline cannot submit an attempt early. A timed
 // browser request asks the server to check expiry, never to end a live clock.
 if(action==='submit'&&data.automatic===true)return attemptResponse(a,row);
 const content=orderedPracticeContent(JSON.parse(row.content_json),row.order_json),incoming=checkedPracticeAnswers(content,data.answers),previous=JSON.parse(row.answers_json) as Record<string,QuizAnswer>,answers={...previous,...incoming},checked=JSON.parse(row.checked_json) as string[],flagged=flags(content,data.flaggedQuestionIds,row.flagged_json);
 const currentQuestionId=data.currentQuestionId===undefined?row.current_question_id||null:typeof data.currentQuestionId==='string'&&content.questions.some(q=>q.id===data.currentQuestionId)?data.currentQuestionId:invalid();
 for(const qid of checked){if(qid in incoming&&JSON.stringify(incoming[qid])!==JSON.stringify(previous[qid]))throw new QuizError('quiz.practiceLocked',409);answers[qid]=previous[qid];}
 const answeredCount=content.questions.filter(q=>{const answer=answers[q.id];return q.type==='mcq'||q.type==='true_false'?Boolean(answer?.optionId):Boolean(answer?.text?.trim());}).length,complete=answeredCount===content.questions.length;
 // Only an actual server-side expiry may finalise unanswered work. A normal
 // submit must include a valid answer for every question, including manual work.
 if(action==='submit'&&!complete)throw new QuizError('quiz.allAnswersRequired');
 const keys=await attemptKeys(row);let newlyChecked:string|null=null;
 if(action==='check'){const qid=String(data.questionId),q=content.questions.find(q=>q.id===qid),key=keys.find(k=>k.questionId===qid);if(!row.immediate||!q||!key||key.mode==='manual')return invalid();const answer=answers[qid];if(!answer||!answer.optionId&&!answer.text?.trim())throw new QuizError('quiz.practiceAnswer');if(!checked.includes(qid)){checked.push(qid);newlyChecked=qid;}}
 // Self-practice finishes through the normal save/check operation. Do not finish
 // an immediate-feedback paper before every objective answer has been checked,
 // or while the browser is still editing a free-text answer. Assigned work keeps
 // its explicit submission step and teacher release policy.
 const autoComplete=!row.assignment_id&&complete&&!(action==='save'&&data.deferCompletion===true)&&(!row.immediate||keys.every(key=>key.mode==='manual'||checked.includes(key.questionId)));
 // Checked answers are immutable: a partial autosave preserves their results
 // and checking another answer evaluates only that answer. Completion grades all.
 const submit=action==='submit'||autoComplete,preserved=JSON.parse(row.results_json) as PracticeResult[],resultMap=new Map([...preserved,...(!submit&&newlyChecked?resultsFor(content,keys,answers,new Set([newlyChecked])):[])].map(result=>[result.questionId,result]));
 const results=submit?resultsFor(content,keys,answers):newlyChecked?content.questions.filter(q=>resultMap.has(q.id)).map(q=>resultMap.get(q.id)!):preserved,sum=totals(results),now=new Date().toISOString(),access=ownAccess(a),db=learningDb(),snapshot=assignmentSnapshot(row),guard=operationGuard(replay.operation),due=row.recipient_due_at||policy.dueAt;
 if(deadline&&deadline<=now)return attemptResponse(a,row);
 const update=db.prepare(`UPDATE quiz_practice_attempts AS pa SET current_question_id=?,answers_json=?,checked_json=?,results_json=?,flagged_json=?,status=?,submitted_at=?,updated_at=?,score=?,pending_manual=?,submission_reason=?,submission_due_at=?,late=?,revision=revision+1 WHERE id=? AND revision=? AND status='in_progress' AND discarded_at IS NULL AND ${practiceAuthority} AND ${access.sql} AND ${snapshot.sql}`).bind(currentQuestionId,JSON.stringify(answers),JSON.stringify(checked),JSON.stringify(results),JSON.stringify(flagged),submit?'submitted':'in_progress',submit?now:null,now,sum.score,sum.pending,submit?'student':null,submit?due:null,submit&&due&&now>due?1:0,row.id,row.revision,...practiceAuthorityValues(a),...access.values,...snapshot.values);
 try{const result=await db.batch([update,operationStatement(a,replay.operation,replay.hash,row.id,action,now),eventStatement(a,replay.operation,row.group_id,row.assignment_id,row.id,action,{revision:row.revision},{revision:row.revision+1,answeredCount,flaggedCount:flagged.length,...(submit?{score:sum.score,pendingManual:sum.pending}:{}),...(autoComplete?{autoCompleted:true}:{})},now,guard),...(submit?notices(row.assignment_id,row.group_id,replay.operation,now,guard,'pending_marking',row.id):[])]);if(!result[0].meta.changes)throw new QuizError('quiz.conflict',409);}catch(error){if(adminPermissionFailure(error))throw error;const retry=await operationReplay(a,data);if(retry.prior)return getPracticeAttempt(a,row.id);throw error;}
 // The update checked live authority, recipient eligibility, attempt revision
 // and assignment revision atomically. Project that successful snapshot rather
 // than issuing another full-paper read and key read after every autosave.
 const updated:AttemptRow={...row,current_question_id:currentQuestionId,answers_json:JSON.stringify(answers),checked_json:JSON.stringify(checked),results_json:JSON.stringify(results),flagged_json:JSON.stringify(flagged),status:submit?'submitted':'in_progress',submitted_at:submit?now:null,updated_at:now,score:sum.score,pending_manual:sum.pending,submission_reason:submit?'student':null,submission_due_at:submit?due:null,late:submit&&due&&now>due?1:0,revision:row.revision+1};
 return attemptResponse(a,updated);
}

export async function gradePractice(a:Account,data:Record<string,unknown>){
 await requireAdminPermission(a,'quizAssignments.grade');
 const replay=await operationReplay(a,data);if(replay.prior)return getPracticeAttempt(a,replay.prior.record_id);const row=await loadedAttempt(a,id(data.attemptId));if(row.status!=='submitted'||!await mayReview(a,row))throw new QuizError('quiz.forbidden',403);if(row.revision!==data.revision)throw new QuizError('quiz.conflict',409);
 const content=orderedPracticeContent(JSON.parse(row.content_json),row.order_json),q=content.questions.find(q=>q.id===data.questionId),key=(await quizKeys(row.version_id)).find(k=>k.questionId===data.questionId);if(!q||!key||key.mode!=='manual'||typeof data.points!=='number'||!Number.isFinite(data.points)||data.points<0||data.points>q.points||Math.abs(Math.round(data.points*100)-data.points*100)>1e-8||data.feedback!=null&&(typeof data.feedback!=='string'||data.feedback.length>4000))return invalid('quiz.invalidGrade');
 const old=(JSON.parse(row.results_json) as PracticeResult[]).find(r=>r.questionId===q.id),reason=typeof data.reason==='string'?data.reason.trim():'';if(old?.status==='graded'&&!reason)throw new QuizError('quiz.gradeReasonRequired');if(reason.length>1000)return invalid();
 const results=(JSON.parse(row.results_json) as PracticeResult[]).map(r=>r.questionId===q.id?{questionId:q.id,status:'graded' as const,points:data.points as number,feedback:String(data.feedback||'').trim()}:r),sum=totals(results),now=new Date().toISOString(),review=reviewGuard(a),db=learningDb(),guard=operationGuard(replay.operation);
 try{const written=await db.batch([db.prepare(`UPDATE quiz_practice_attempts AS pa SET results_json=?,score=?,pending_manual=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND status='submitted' AND ${practiceAuthority} AND ${review.sql}`).bind(JSON.stringify(results),sum.score,sum.pending,now,row.id,row.revision,...practiceAuthorityValues(a),...review.values),operationStatement(a,replay.operation,replay.hash,row.id,'grade',now),eventStatement(a,replay.operation,row.group_id,row.assignment_id,row.id,'grade',{questionNumber:content.questions.indexOf(q)+1,points:old?.points??null,feedback:old?.feedback||'',score:row.score},{questionNumber:content.questions.indexOf(q)+1,points:data.points,feedback:String(data.feedback||'').trim(),score:sum.score,reason},now,guard),...adminPermissionStatements(a,'quizAssignments.grade')]);if(!written[0].meta.changes)throw new QuizError('quiz.conflict',409);}catch(error){if(adminPermissionFailure(error))throw error;const retry=await operationReplay(a,data);if(retry.prior)return getPracticeAttempt(a,row.id);throw error;}return getPracticeAttempt(a,row.id);
}

async function managedAssignment(a:Account,data:Record<string,unknown>){
 if(!['teacher','admin'].includes(a.role))throw new QuizError('quiz.forbidden',403);
 const permission=adminPermissionPredicate(a,'quizAssignments.view');
 const qa=await learningDb().prepare(`SELECT qa.*,v.content_json FROM quiz_practice_assignments qa JOIN quiz_versions v ON v.id=qa.version_id WHERE qa.id=? AND qa.group_id=? AND (qa.created_by=? OR ?='admin') AND ${permission.sql}`).bind(id(data.assignmentId),group(a),a.id,a.role,...permission.args).first<AssignmentRow>();
 if(!qa)throw new QuizError('quiz.notFound',404);if((data.action!=='withdraw'||data.revision!==undefined)&&data.revision!==qa.revision)throw new QuizError('quiz.conflict',409);return qa;
}
export async function withdrawPractice(a:Account,data:Record<string,unknown>){
 await requireAdminPermission(a,'quizAssignments.withdraw');
 const replay=await operationReplay(a,data);if(replay.prior)return {ok:true,replayed:true};const qa=await managedAssignment(a,data),now=new Date().toISOString(),db=learningDb(),guard=operationGuard(replay.operation);
 try{const result=await db.batch([db.prepare(`UPDATE quiz_practice_assignments SET withdrawn_at=?,revision=revision+1 WHERE id=? AND group_id=? AND revision=? AND ${practiceAuthority}`).bind(now,qa.id,group(a),qa.revision,...practiceAuthorityValues(a)),operationStatement(a,replay.operation,replay.hash,qa.id,'withdraw',now),eventStatement(a,replay.operation,group(a),qa.id,null,'withdraw',{withdrawnAt:qa.withdrawn_at},{withdrawnAt:now},now,guard),...adminPermissionStatements(a,'quizAssignments.withdraw')]);if(!result[0].meta.changes)throw new QuizError('quiz.conflict',409);}catch(error){if(adminPermissionFailure(error))throw error;const retry=await operationReplay(a,data);if(retry.prior)return {ok:true,replayed:true};throw error;}return {ok:true};
}
export async function releasePractice(a:Account,data:Record<string,unknown>){
 await requireAdminPermission(a,'quizAssignments.release');
 const replay=await operationReplay(a,data);if(replay.prior)return {ok:true,replayed:true};const qa=await managedAssignment(a,data);if(!['scores','answers','both'].includes(String(data.release))||qa.withdrawn_at)return invalid();const now=new Date().toISOString(),scores=data.release!=='answers',answers=data.release!=='scores',db=learningDb(),guard=operationGuard(replay.operation);
 try{const result=await db.batch([db.prepare(`UPDATE quiz_practice_assignments SET scores_released_at=CASE WHEN ?=1 THEN coalesce(scores_released_at,?) ELSE scores_released_at END,answers_released_at=CASE WHEN ?=1 THEN coalesce(answers_released_at,?) ELSE answers_released_at END,revision=revision+1 WHERE id=? AND group_id=? AND revision=? AND ${practiceAuthority}`).bind(scores?1:0,now,answers?1:0,now,qa.id,group(a),qa.revision,...practiceAuthorityValues(a)),operationStatement(a,replay.operation,replay.hash,qa.id,'release',now),eventStatement(a,replay.operation,group(a),qa.id,null,'release',{scoresReleasedAt:qa.scores_released_at,answersReleasedAt:qa.answers_released_at},{release:data.release,at:now},now,guard),...notices(qa.id,group(a),replay.operation,now,guard,'updated'),...adminPermissionStatements(a,'quizAssignments.release')]);if(!result[0].meta.changes)throw new QuizError('quiz.conflict',409);}catch(error){if(adminPermissionFailure(error))throw error;const retry=await operationReplay(a,data);if(retry.prior)return {ok:true,replayed:true};throw error;}return {ok:true};
}
export async function accommodatePractice(a:Account,data:Record<string,unknown>){
 await requireAdminPermission(a,'quizAssignments.accommodate');
 const replay=await operationReplay(a,data);if(replay.prior)return {ok:true,replayed:true};const qa=await managedAssignment(a,data),policy=settings(qa),name=typeof data.studentName==='string'?data.studentName:'',due=assignmentDate(data.dueAt),extra=data.extraAttempts,reason=typeof data.reason==='string'?data.reason.trim():'';
 if(qa.withdrawn_at||!name||typeof extra!=='number'||!Number.isInteger(extra)||extra<0||extra>20||!reason||reason.length>1000||due&&(!policy.dueAt||due<policy.dueAt||due<=new Date().toISOString()))return invalid('quiz.invalidAccommodation');
 const db=learningDb(),recipient=await db.prepare('SELECT due_at,extra_attempts FROM quiz_practice_recipients WHERE assignment_id=? AND group_id=? AND student_name=?').bind(qa.id,group(a),name).first<{due_at:string|null;extra_attempts:number}>();if(!recipient)throw new QuizError('quiz.notFound',404);
 // Expired attempts are finalised before extending a recipient's window.
 // Extensions never reset the personal timer or reopen submitted answers.
 const active=(await db.prepare("SELECT id FROM quiz_practice_attempts WHERE assignment_id=? AND group_id=? AND student_name=? AND status='in_progress' LIMIT 40").bind(qa.id,group(a),name).all<{id:string}>()).results;for(const item of active)await getPracticeAttempt(a,item.id);
 const now=new Date().toISOString(),guard=operationGuard(replay.operation);
 try{const result=await db.batch([db.prepare(`UPDATE quiz_practice_assignments SET revision=revision+1 WHERE id=? AND group_id=? AND revision=? AND ${practiceAuthority}`).bind(qa.id,group(a),qa.revision,...practiceAuthorityValues(a)),operationStatement(a,replay.operation,replay.hash,qa.id,'accommodate',now),db.prepare('UPDATE quiz_practice_recipients SET due_at=?,extra_attempts=? WHERE assignment_id=? AND group_id=? AND student_name=? AND '+guard.sql).bind(due,extra,qa.id,group(a),name,...guard.values),eventStatement(a,replay.operation,group(a),qa.id,null,'accommodate',{studentName:name,dueAt:recipient.due_at,extraAttempts:recipient.extra_attempts},{studentName:name,dueAt:due,extraAttempts:extra,reason},now,guard),...notices(qa.id,group(a),replay.operation,now,guard,extra>recipient.extra_attempts?'retake_granted':'updated',undefined,name),...adminPermissionStatements(a,'quizAssignments.accommodate')]);if(!result[0].meta.changes)throw new QuizError('quiz.conflict',409);}catch(error){if(adminPermissionFailure(error))throw error;const retry=await operationReplay(a,data);if(retry.prior)return {ok:true,replayed:true};throw error;}return {ok:true};
}

export async function practiceState(a:Account,url:URL):Promise<PracticeState>{
 const scope=url.searchParams.get('scope'),ownInProgress=url.searchParams.get('ownInProgress')==='1',quizId=url.searchParams.get('quizId'),panel=url.searchParams.get('panel');
 if(scope&&!['self','assigned'].includes(scope)||url.searchParams.has('ownInProgress')&&!['0','1'].includes(url.searchParams.get('ownInProgress')||'')||panel&&!['assigned','history'].includes(panel))return invalid();
 if(quizId)id(quizId);
 const db=learningDb(),g=group(a),student=a.role==='student',learner=student||a.role==='parent'||a.role==='learner',offset=Math.floor(Math.max(0,Math.min(10000,Number(url.searchParams.get('offset'))||0))),assignmentId=url.searchParams.get('assignmentId'),clock=new Date().toISOString();if(assignmentId)id(assignmentId);
 // Assigned work needs roster summaries and only the student's resumable self-practice cards.
 const assignedPanel=panel==='assigned'&&!assignmentId,historyPanel=panel==='history'&&!assignmentId;
 const onlyProgress=ownInProgress||assignedPanel;
 const extraAttemptSql=(scope==='self'||assignedPanel?' AND pa.assignment_id IS NULL':scope==='assigned'?' AND pa.assignment_id IS NOT NULL':'')+(onlyProgress?" AND pa.status='in_progress'":'')+(quizId?' AND pa.quiz_id=?':'');
 const permission=adminPermissionPredicate(a,'quizAssignments.view'),access=onlyProgress?ownAccess(a):allAccess(a),review=reviewGuard(a),grade=reviewGuard(a,'pa','quizAssignments.grade');
 const readAssignments=async (assignmentIds?:string[]):Promise<AssignmentRow[]>=>{
  if(ownInProgress||a.role==='parent'||a.role==='learner'||assignmentIds?.length===0)return [];
  return db.prepare(`SELECT qa.*,v.content_json,c.title AS classroomTitle,coalesce(author.teacher_name,author.name) AS teacherName FROM quiz_practice_assignments qa JOIN quiz_versions v ON v.id=qa.version_id JOIN accounts author ON author.id=qa.created_by LEFT JOIN classrooms c ON c.id=qa.classroom_id AND c.group_id=qa.group_id WHERE qa.group_id=? AND (${permission.sql}) ${student?`AND qa.withdrawn_at IS NULL AND ${assignmentEligibleSql('qa','?')} AND ${assignmentSourceSql()}`:"AND (qa.created_by=? OR ?='admin')"} ${assignmentId?'AND qa.id=?':''} ${assignmentIds?'AND qa.id IN (SELECT value FROM json_each(?))':''} ORDER BY qa.created_at DESC LIMIT 100`).bind(g,...permission.args,...(student?[a.studentName]:[a.id,a.role]),...(assignmentId?[assignmentId]:[]),...(assignmentIds?[JSON.stringify(assignmentIds)]:[])).all<AssignmentRow>().then(value=>value.results);
 };
 const readAttempts=async ():Promise<AttemptRow[]>=>{
  if(assignedPanel&&!student)return [];
  return db.prepare(`SELECT ${attemptFields},CASE WHEN (${review.sql}) THEN 1 ELSE 0 END AS may_review,CASE WHEN (${grade.sql}) THEN 1 ELSE 0 END AS may_grade ${attemptJoins} WHERE pa.discarded_at IS NULL AND ${access.sql} ${assignmentId?'AND pa.assignment_id=?':''} ${extraAttemptSql} ORDER BY pa.started_at DESC,pa.id LIMIT 41 OFFSET ?`).bind(...review.values,...grade.values,...access.values,...(assignmentId?[assignmentId]:[]),...(quizId?[quizId]:[]),offset).all<AttemptRow>().then(value=>value.results);
 };
 const [initialAssignments,attemptRows]=await Promise.all([historyPanel?[]:readAssignments(),readAttempts()]);
 // History needs assignment policy only for a student's retake, for this page of attempts.
 const retakeAssignments=historyPanel&&student?[...new Set(attemptRows.slice(0,40).flatMap(row=>row.assignment_id?[row.assignment_id]:[]))]:[];
 const assignments=historyPanel?await readAssignments(retakeAssignments):initialAssignments;
 // A history/list read needs keys only for the rare live attempts that actually
 // expire. Submitted and unexpired rows never transfer answer keys from D1.
 const expiring=(await Promise.all(attemptRows.slice(0,40).filter(hasExpired).map(async row=>({row,result:expiration(a,row,await attemptKeys(row))})))).filter(item=>item.result!==null),stale=new Set<string>();
 if(expiring.length){const batch=await db.batch(expiring.flatMap(item=>item.result!.statements));let at=0;for(const item of expiring){if(batch[at].meta.changes)Object.assign(item.row,item.result!.updated);else stale.add(item.row.id);at+=item.result!.statements.length;}}
 type Stat={assignmentId:string;studentName:string;dueAt:string|null;extraAttempts:number;attemptCount:number;completedCount:number;activeAttemptId:string|null;latest:string|null};
 const stats=assignments.length?(await db.prepare(`SELECT r.assignment_id AS assignmentId,r.student_name AS studentName,r.due_at AS dueAt,r.extra_attempts AS extraAttempts,count(pa.id) AS attemptCount,sum(CASE WHEN pa.status='submitted' THEN 1 ELSE 0 END) AS completedCount,max(CASE WHEN pa.status='in_progress' THEN pa.id END) AS activeAttemptId,(SELECT json_object('score',last.score,'total',last.total_score,'pending',last.pending_manual,'submitted',last.submitted_at) FROM quiz_practice_attempts last WHERE last.group_id=r.group_id AND last.assignment_id=r.assignment_id AND last.student_name=r.student_name AND last.status='submitted' ORDER BY last.started_at DESC,last.id DESC LIMIT 1) AS latest FROM quiz_practice_recipients r LEFT JOIN quiz_practice_attempts pa ON pa.assignment_id=r.assignment_id AND pa.group_id=r.group_id AND pa.student_name=r.student_name WHERE r.assignment_id IN(SELECT value FROM json_each(?)) AND r.group_id=? AND (${permission.sql}) ${student?'AND r.student_name=?':''} GROUP BY r.assignment_id,r.student_name ORDER BY r.student_name`).bind(JSON.stringify(assignments.map(item=>item.id)),g,...permission.args,...(student?[a.studentName]:[])).all<Stat>()).results:[];
 const projected:PracticeAssignment[]=assignments.map(qa=>{
  const policy=settings(qa),own=stats.find(s=>s.assignmentId===qa.id&&s.studentName===a.studentName),effectiveDue=own?.dueAt||policy.dueAt,limit=policy.maxAttempts===null?null:policy.maxAttempts+(own?.extraAttempts||0),state=qa.withdrawn_at?'withdrawn' as const:policy.startsAt&&policy.startsAt>clock?'planned' as const:policy.latePolicy==='reject'&&effectiveDue&&effectiveDue<=clock?'closed' as const:'open' as const;
  const recipients:PracticeRecipient[]=stats.filter(s=>s.assignmentId===qa.id).map(s=>{const last=s.latest?JSON.parse(s.latest):null,due=s.dueAt||policy.dueAt;return {studentName:s.studentName,attemptCount:s.attemptCount,completedCount:s.completedCount,latestScore:last?scaledQuizScore(last.score,last.total,policy.scoreMax):null,latestTotalScore:last?(policy.scoreMax??last.total):null,pendingManual:last?.pending||0,lastSubmittedAt:last?.submitted||null,status:s.activeAttemptId?'in_progress':last?last.pending?'pending_grading':'graded':due&&due<=clock?'overdue':'not_started',dueAt:due,grantedDueAt:s.dueAt,extraAttempts:s.extraAttempts,maxAttempts:policy.maxAttempts===null?null:policy.maxAttempts+s.extraAttempts};});
  const blocked=state==='withdrawn'?'quiz.assignmentWithdrawn':state==='planned'?'quiz.notOpen':state==='closed'?'quiz.assignmentClosed':limit!==null&&(own?.attemptCount||0)>=limit&&!own?.activeAttemptId?'quiz.attemptLimit':null;
  return {...policy,id:qa.id,quizId:qa.quiz_id,versionId:qa.version_id,title:qa.title,subject:qa.subject,classroomId:qa.classroom_id,classroomTitle:qa.classroomTitle,immediate:Boolean(qa.immediate),revision:qa.revision,createdAt:qa.created_at,withdrawnAt:qa.withdrawn_at,scoresReleasedAt:qa.scores_released_at,answersReleasedAt:qa.answers_released_at,teacherName:qa.teacherName,canManage:!learner,state,canStart:student&&!blocked,startBlockedReason:blocked,resumeAttemptId:own?.activeAttemptId||null,attemptCount:own?.attemptCount||0,remainingAttempts:limit===null?null:Math.max(0,limit-(own?.attemptCount||0)),effectiveDueAt:effectiveDue,recipientCount:recipients.length,completedCount:recipients.filter(r=>r.completedCount>0).length,...(!learner?{recipients}:{})};
 });
 const attempts=attemptRows.slice(0,40).filter(row=>!stale.has(row.id)&&(!ownInProgress||row.status==='in_progress')).map(row=>viewSummary(a,row,Boolean(row.may_review)));
 let events:PracticeEvent[]|undefined;if(!learner&&assignmentId&&assignments.some(q=>q.id===assignmentId))events=(await db.prepare(`SELECT e.id,e.action,coalesce(actor.name,'System') AS actorName,e.created_at AS at,e.before_json,e.after_json FROM quiz_practice_events e LEFT JOIN accounts actor ON actor.id=e.actor_id WHERE e.group_id=? AND e.assignment_id=? AND (${permission.sql}) ORDER BY e.created_at DESC,e.id DESC LIMIT 100`).bind(g,assignmentId,...permission.args).all<{id:string;action:string;actorName:string;at:string;before_json:string|null;after_json:string|null}>()).results.map(e=>({id:e.id,action:e.action,actorName:e.actorName,at:e.at,before:e.before_json?JSON.parse(e.before_json):null,after:e.after_json?JSON.parse(e.after_json):null}));
 return {assignments:projected,attempts,hasMore:attemptRows.length>40,serverNow:clock,...(events?{events}:{})};
}
export async function practiceImageAllowed(a:Account,imageId:string){const access=allAccess(a);return Boolean(await learningDb().prepare(`SELECT 1 FROM quiz_practice_attempts pa JOIN quiz_version_images vi ON vi.version_id=pa.version_id WHERE vi.image_id=? AND pa.discarded_at IS NULL AND ${access.sql} LIMIT 1`).bind(imageId,...access.values).first());}

// Project image metadata in the same statement that validates its immutable
// attempt reference and live grant; do not authorize then read it unguarded.
export async function practiceImageFile(a:Account,imageId:string){const access=allAccess(a);return learningDb().prepare(`SELECT i.object_key,i.mime FROM quiz_images i JOIN quiz_version_images vi ON vi.image_id=i.id JOIN quiz_practice_attempts pa ON pa.version_id=vi.version_id WHERE i.id=? AND i.status='ready' AND pa.discarded_at IS NULL AND ${access.sql} LIMIT 1`).bind(imageId,...access.values).first<{object_key:string;mime:string}>();}
