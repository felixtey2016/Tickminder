import {currentIdentity} from '@/lib/auth';
import {kronikReply} from '@/lib/kronik-rewards';
import {quizRequestBytes} from '@/lib/quiz-server';
import {tickLearnAccountIssue} from '@/lib/ticklearn-access';
import {tickLearnStudyOrigin} from '@/lib/ticklearn-routes';
import {maxTickCardSaveBytes,tickCardSaveHeader} from '@/lib/tickcard-progress-types';
import {readTickCardProgress,saveTickCardProgress,tickCardProgressScope,tickCardSaveInput} from '@/lib/tickcard-progress-server';
import {readTickCardPackQuota,reserveTickCardPack,tickCardOpenInput} from '@/lib/tickcard-pack-quota';

async function accountFor(request:Request) {
  const identity=await currentIdentity();
  if(!identity||tickLearnAccountIssue(identity,true))return null;
  const scope=await tickCardProgressScope(identity.account);
  return scope&&request.headers.get(tickCardSaveHeader)===scope ? identity.account : null;
}

export async function GET(request:Request) {
  if(new URL(request.url).origin!==tickLearnStudyOrigin)return kronikReply({error:'missing'},404);
  const account=await accountFor(request);
  if(!account)return kronikReply({error:'session'},401);
  const [saves,quota]=await Promise.all([readTickCardProgress(account.id),readTickCardPackQuota(account.id)]);
  return kronikReply({saves,quota});
}

export async function POST(request:Request) {
  if(new URL(request.url).origin!==tickLearnStudyOrigin||request.headers.get('origin')!==tickLearnStudyOrigin) {
    return kronikReply({error:'forbidden'},403);
  }
  const account=await accountFor(request);
  if(!account)return kronikReply({error:'session'},401);
  let payload:unknown;
  try {
    payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await quizRequestBytes(request,maxTickCardSaveBytes)));
  } catch {
    return kronikReply({error:'invalid'},400);
  }
  if(new URL(request.url).searchParams.get('action')==='open-pack'){
    const request=tickCardOpenInput.safeParse(payload);
    if(!request.success)return kronikReply({error:'invalid'},400);
    const {status,quota}=await reserveTickCardPack(account,request.data);
    return kronikReply({allowed:status===200,reason:status===429?'limit':'error',quota},status);
  }
  const checked=tickCardSaveInput.safeParse(payload);
  if(!checked.success)return kronikReply({error:'invalid'},400);
  const saved=await saveTickCardProgress(account,checked.data);
  return saved.status===200?kronikReply({revision:saved.revision}):kronikReply({error:'save'},saved.status);
}
