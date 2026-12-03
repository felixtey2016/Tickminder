import {tickLearnStudyOrigin} from '@/lib/ticklearn-routes';
import {accountSessionPredicate} from '@/lib/account-session';
import {cleanupRevokedQuizUpload} from '@/lib/quiz-image-storage';
import {hasAdminPermission,requireAdminPermission,adminPermissionPredicate} from '@/lib/admin-permission-access';
import type {AdminGrantKey} from '@/lib/admin-permissions';
import {practiceImageFile} from '@/lib/quiz-practice';
import {quizActor,quizFailure,quizHeaders,quizResponse,quizRequestBytes,quizAuthority,quizAuthorityValues} from '@/lib/quiz-server';
import {learningDb} from '@/lib/learning-server';
import {pdfBucket,pdfLimits} from '@/lib/pdf-storage';
import {QuizError,quizImageMime} from '@/lib/quiz';
import {quizSharedAccess} from '@/lib/quiz-sharing-access';
import {quizImageStorageBytesSql} from '@/lib/storage-quota';
export async function POST(request:Request){try{
 if(new URL(request.url).origin!==request.headers.get('origin'))throw new QuizError('quiz.forbidden',403);
 const actor=await quizActor();let permissionKey:AdminGrantKey='quizzes.create';
 if(actor.role==='admin'){const choices:AdminGrantKey[]=['quizzes.create','quizzes.edit','quizzes.import'];let found=false;for(const key of choices)if(await hasAdminPermission(actor,key)){permissionKey=key;found=true;break;}if(!found)throw new QuizError('quiz.forbidden',403);}
 await requireAdminPermission(actor,permissionKey);const permission=adminPermissionPredicate(actor,permissionKey),session=accountSessionPredicate(actor),authority=`(${quizAuthority}) AND (${permission.sql}) AND (${session.sql})`,authorityValues=[...quizAuthorityValues(actor),...permission.args,...session.args],body=await quizRequestBytes(request,5242880+10000,'quiz.imageSize');let form:FormData;try{form=await new Response(body,{headers:{'Content-Type':request.headers.get('content-type')||''}}).formData();}catch{throw new QuizError('quiz.imageType');}const file=form.get('file');if(!(file instanceof File)||!file.size||file.size>5242880)throw new QuizError('quiz.imageSize',413);
 const bytes=new Uint8Array(await file.arrayBuffer()),mime=quizImageMime(bytes);if(!mime)throw new QuizError('quiz.imageType');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''),db=learningDb(),bucket=pdfBucket();
 const existing=await db.prepare(`SELECT id,status,object_key FROM quiz_images WHERE group_id=? AND owner_id=? AND sha256=? AND ${authority}`).bind(actor.groupId,actor.id,hash,...authorityValues).first<{id:string;status:string;object_key:string}>();
 if(existing?.status==='ready')return quizResponse({id:existing.id,replayed:true});
 const id=existing?.id||crypto.randomUUID(),objectKey=existing?.object_key||'quiz/'+crypto.randomUUID();
 if(!existing){
  try {
   // Inserting the reservation and incrementing the group's counter are one D1 write.
   const inserted = await db.prepare(`INSERT INTO quiz_images(id,group_id,owner_id,object_key,filename,mime,bytes,sha256,status,created_at)
    SELECT ?,?,?,?,?,?,?,?,'uploading',?
    WHERE coalesce((SELECT used_bytes FROM storage_quota WHERE group_id=? AND id=1),0)
      + ${quizImageStorageBytesSql} + ? <= ? AND ${authority}`)
    .bind(id,actor.groupId,actor.id,objectKey,file.name.replace(/[\r\n]/g,'').slice(0,160),mime,bytes.length,hash,new Date().toISOString(),
      actor.groupId,actor.groupId,bytes.length,pdfLimits().total,...authorityValues).run();
   if(!inserted.meta.changes){
    if(!await db.prepare(`SELECT 1 WHERE ${authority}`).bind(...authorityValues).first())throw new QuizError('quiz.forbidden',403);
    throw new QuizError('quiz.storageFull',409);
   }
  } catch(e) {
   if(/UNIQUE constraint/.test(String(e))){
    const completed=await db.prepare(`SELECT id FROM quiz_images WHERE group_id=? AND owner_id=? AND sha256=? AND status='ready' AND ${authority}`)
     .bind(actor.groupId,actor.id,hash,...authorityValues).first<{id:string}>();
    if(completed)return quizResponse({id:completed.id,replayed:true});
    throw new QuizError('quiz.uploadBusy',409);
   }
   throw e;
  }
 }
 // Resumable content-hash uploads: a failed R2 put keeps its reserved row; a
 // retry resumes the same object instead of leaking another quota reservation.
 await bucket.put(objectKey,bytes,{httpMetadata:{contentType:mime}});const ready=await db.prepare(`UPDATE quiz_images SET status='ready' WHERE id=? AND group_id=? AND owner_id=? AND sha256=? AND ${authority}`).bind(id,actor.groupId,actor.id,hash,...authorityValues).run();if(!ready.meta.changes){await cleanupRevokedQuizUpload(actor,id,objectKey);throw new QuizError('quiz.forbidden',403);}return quizResponse({id});
 }catch(e){return quizFailure(e);}}
export async function GET(request:Request){try{
 const actor=await quizActor(true,new URL(request.url).origin===tickLearnStudyOrigin),id=new URL(request.url).searchParams.get('id')||'';if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id))throw new QuizError('quiz.notFound',404);
 const permission=adminPermissionPredicate(actor,'quizzes.view'),shared=quizSharedAccess(actor);
 let file=await learningDb().prepare(`SELECT i.object_key,i.mime FROM quiz_images i WHERE i.id=? AND i.status='ready' AND (${permission.sql}) AND ((i.owner_id=? AND i.group_id=? AND ? IN('teacher','admin')) OR EXISTS(SELECT 1 FROM quiz_version_images l JOIN quiz_versions v ON v.id=l.version_id JOIN quizzes q ON q.id=v.quiz_id JOIN tuition_groups g ON g.id=q.group_id AND g.active=1 WHERE l.image_id=i.id AND q.deleted_at IS NULL AND q.public_blocked_at IS NULL AND ((q.group_id=? AND q.owner_id=? AND ? IN('teacher','admin') AND v.revision=q.revision) OR ${shared.sql})))`).bind(id,...permission.args,actor.id,actor.groupId,actor.role,actor.groupId,actor.id,actor.role,...shared.args).first<{object_key:string;mime:string}>();
 if(!file)file=await practiceImageFile(actor,id);
 if(!file)throw new QuizError('quiz.notFound',404);const object=await pdfBucket().get(file.object_key);if(!object)throw new QuizError('quiz.unavailable',503);
 return new Response(object.body,{headers:{...quizHeaders,'Content-Type':file.mime,'Content-Length':String(object.size),'Content-Security-Policy':"default-src 'none'; sandbox",'Content-Disposition':'inline'}});
 }catch(e){return quizFailure(e);}}
