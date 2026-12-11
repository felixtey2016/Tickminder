import type {Metadata} from 'next';
import {KronikRewards} from '@/components/kronik-rewards';
import {TickLearnBack,TickLearnNavigation} from '@/components/ticklearn-navigation';
import {TickLearnPreferences} from '@/components/ticklearn-preferences';
import {tickCardName,tickCardPath,tickCardPlayPath} from '@/lib/kronik-rewards-rules';
import {tickLearnProductLanguage} from '@/lib/ticklearn-routes';
import {openTickCardPage,type TickCardQuery} from './entry';
import '@/components/legal-document.css';
import '@/components/tickgame-demo.css';

export const metadata: Metadata={title:tickCardName+' · TickLearn',robots:{index:false,follow:false}};
export const dynamic='force-dynamic';

export default async function Page({searchParams}:{searchParams:Promise<TickCardQuery>}) {
  const {language,entry,suffix}=await openTickCardPage(await searchParams,tickCardPath);
  return <main className="legal-shell legal-reader tickgame-shell ticklearn-app-view" lang={language==='zh'?'zh-CN':language}>
    <TickLearnNavigation active="card" language={language} minderEntry={entry} verifySession/>
    <header className="legal-topbar">
      <a className="legal-brand tickgame-brand" href={tickCardPath+suffix}>
        <img src="/branding/tickcard-icon.png" width={44} height={44} alt=""/>
        <strong>{tickCardName}</strong>
      </a>
      <div className="legal-topbar-tools">
        <TickLearnPreferences language={language} languages={['zh','en','ms']}/>
        <TickLearnBack language={language} minderEntry={entry} href={'/ticklearn/study'+suffix}/>
      </div>
    </header>
    <article className="legal-paper">
      <div className="tickgame-demo">
        <h1>Kronik Merdeka</h1>
        <p>Sejarah Tingkatan 1–5</p>
        <a className="tickgame-fullscreen-button" href={tickCardPlayPath+suffix}>
          {{zh:'进入游戏',en:'Play',ms:'Main permainan'}[language]}
        </a>
        <KronikRewards language={tickLearnProductLanguage(language)}/>
      </div>
    </article>
  </main>;
}
