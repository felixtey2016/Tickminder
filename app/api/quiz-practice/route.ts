import {tickLearnStudyOrigin} from '@/lib/ticklearn-routes';
import {QuizError} from '@/lib/quiz';
import {quizFailure,quizResponse,quizRequestBytes} from '@/lib/quiz-server';
import {practiceActor,practiceState,practiceTargets,getPracticeAttempt,startPractice,assignPractice,updatePractice,gradePractice,withdrawPractice,releasePractice,accommodatePractice,discardPractice} from '@/lib/quiz-practice';
import {quizAnalytics} from '@/lib/quiz-analytics';
export async function GET(request:Request){try{
 const actor=await practiceActor(new URL(request.url).origin===tickLearnStudyOrigin),url=new URL(request.url),attemptId=url.searchParams.get('attemptId');
 if(url.origin===tickLearnStudyOrigin&&url.searchParams.get('kronik')==='1'&&attemptId){
  const {kronikQuizTicket}=await import('@/lib/kronik-rewards');
  return quizResponse(await kronikQuizTicket(actor,attemptId,false));
 }
 if(attemptId)return quizResponse(await getPracticeAttempt(actor,attemptId));
 if(url.searchParams.get('analytics')==='1')return quizResponse(await quizAnalytics(actor,url));
 if(url.searchParams.get('targets')==='1')return quizResponse(await practiceTargets(actor,url.searchParams.get('subject')||undefined));
 return quizResponse(await practiceState(actor,url));
}catch(error){return quizFailure(error);}}
export async function POST(request:Request){try{
 if(new URL(request.url).origin!==request.headers.get('origin'))throw new QuizError('quiz.forbidden',403);
 const actor=await practiceActor(new URL(request.url).origin===tickLearnStudyOrigin),bytes=await quizRequestBytes(request,1000000);let data:Record<string,unknown>;
 try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new QuizError('quiz.invalidFields');}
 if(!data||typeof data!=='object'||Array.isArray(data))throw new QuizError('quiz.invalidFields');
 if(new URL(request.url).origin===tickLearnStudyOrigin&&data.action==='kronik-claim'&&typeof data.attemptId==='string'){
  const {kronikQuizTicket}=await import('@/lib/kronik-rewards');
  const ticket=await kronikQuizTicket(actor,data.attemptId,true);
  return quizResponse(ticket??{claimed:0});
 }
 if(data.action==='start')return quizResponse(await startPractice(actor,data));
 if(data.action==='assign')return quizResponse(await assignPractice(actor,data));
 if(data.action==='discard')return quizResponse(await discardPractice(actor,data));
 if(['save','check','submit'].includes(String(data.action)))return quizResponse(await updatePractice(actor,data));
 if(data.action==='grade')return quizResponse(await gradePractice(actor,data));
 if(data.action==='withdraw')return quizResponse(await withdrawPractice(actor,data));
 if(data.action==='release')return quizResponse(await releasePractice(actor,data));
 if(data.action==='accommodate')return quizResponse(await accommodatePractice(actor,data));
 throw new QuizError('quiz.invalidFields');
}catch(error){return quizFailure(error);}}
