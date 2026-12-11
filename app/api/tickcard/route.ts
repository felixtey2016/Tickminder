import {env} from 'cloudflare:workers';
import {currentIdentity} from '@/lib/auth';
import {tickLearnStudyOrigin} from '@/lib/ticklearn-routes';
import {tickCardViewer} from '@/lib/tickcard-access';
import {launchTickGameBundle} from '@/lib/tickgame-demo';
import {kronikGameId,kronikVersion} from '@/lib/kronik-rewards-rules';
import {drawKronikCard,kronikCardArt,kronikReply,readKronikPlayer} from '@/lib/kronik-rewards';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const bucket = env.TICKGAME_ASSETS;
  if (url.origin!==tickLearnStudyOrigin || !bucket) return kronikReply({error:'missing'},404);
  const viewer = await tickCardViewer(await currentIdentity());
  if (!viewer) return kronikReply({error:'signIn'},401);
  const action = url.searchParams.get('action');
  if (action==='launch') return launchTickGameBundle(bucket,kronikGameId,kronikVersion);
  if (action==='admin') return kronikReply({error:'missing'},404);
  const card = url.searchParams.get('card');
  if (card) return kronikCardArt(kronikVersion,card,Date.now());
  return kronikReply(await readKronikPlayer(viewer));
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (url.origin!==tickLearnStudyOrigin || request.headers.get('origin')!==tickLearnStudyOrigin) {
    return kronikReply({error:'forbidden'},403);
  }
  const viewer = await tickCardViewer(await currentIdentity());
  if (!viewer) return kronikReply({error:'signIn'},401);
  const action = url.searchParams.get('action');
  if (action==='draw') return drawKronikCard(viewer,kronikVersion,url.searchParams.get('request')??'');
  return kronikReply({error:'missing'},404);
}
