import type {Metadata} from 'next';
import {TickCardSyncedPlayer} from '@/components/tickcard-synced-player';
import {TickLearnSessionHistory} from '@/components/ticklearn-navigation';
import {hashToken} from '@/lib/auth';
import {tickCardName,tickCardPath,tickCardPlayPath} from '@/lib/kronik-rewards-rules';
import {gameOrigin} from '@/lib/tickgame-demo';
import {tickCardProgressScope} from '@/lib/tickcard-progress-server';
import {openTickCardPage,type TickCardQuery} from '../entry';
import './tickcard-play.css';

export const metadata: Metadata={title:'Kronik Merdeka · '+tickCardName,robots:{index:false,follow:false}};
export const dynamic='force-dynamic';

export default async function Page({searchParams}:{searchParams:Promise<TickCardQuery>}) {
  const {language,suffix,account}=await openTickCardPage(await searchParams,tickCardPlayPath);
  const [scope,accountKey]=await Promise.all([
    tickCardProgressScope(account),hashToken('tickcard-progress-account:'+account.id),
  ]);
  return <main className="tickcard-play-screen" lang={language==='zh'?'zh-CN':language}>
    <TickLearnSessionHistory verifySession/>
    <TickCardSyncedPlayer language={language} exitHref={tickCardPath+suffix}
      gameOrigin={gameOrigin} scope={scope??''} accountKey={accountKey}/>
  </main>;
}
