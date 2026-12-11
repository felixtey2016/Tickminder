import {tickCardAdminViewer} from '@/lib/tickcard-access';
import {tickMinderOrigin} from '@/lib/ticklearn-routes';
import {kronikReply,readKronikAdmin,updateKronikAdmin} from '@/lib/kronik-rewards';
import {quizRequestBytes} from '@/lib/quiz-server';

export async function GET(request:Request) {
  if (!tickMinderOrigin(new URL(request.url).origin)) return kronikReply({error:'missing'},404);
  const viewer=await tickCardAdminViewer();
  return viewer?readKronikAdmin(viewer):kronikReply({error:'forbidden'},403);
}

export async function POST(request:Request) {
  const origin=new URL(request.url).origin;
  if (!tickMinderOrigin(origin)||request.headers.get('origin')!==origin) return kronikReply({error:'forbidden'},403);
  const viewer=await tickCardAdminViewer();
  if (!viewer) return kronikReply({error:'forbidden'},403);
  let payload:unknown;
  try {
    payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await quizRequestBytes(request,8192)));
  } catch {
    return kronikReply({error:'settings'},400);
  }
  return updateKronikAdmin(viewer,payload);
}
