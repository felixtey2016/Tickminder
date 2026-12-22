import {TickLearnPreferences} from '@/components/ticklearn-preferences';
import {ArrowLeft} from 'lucide-react';
import {DocumentLanguage} from './appearance-toggle';
import {GameStudyLinks} from './game-study-links';
import {TickLearnSessionHistory} from '@/components/ticklearn-navigation';
import {cookies} from 'next/headers';
import {catalogMinderCookie} from '@/lib/tickgame-demo';
import {tickLearnAccountOrigin,tickLearnStudyOrigin,tickMinderApexOrigin,tickMinderEntryQuery,type TickMinderEntry} from '@/lib/ticklearn-routes';

export async function TickGameShell({language,backTo,backHref,children,learning=false,minderEntry,returnMalay=false}: {
  language:"zh"|"en";
  backTo?:"subjects"|"sejarah";
  backHref?:string;
  children:React.ReactNode;
  learning?:boolean;
  minderEntry?:TickMinderEntry;
  returnMalay?:boolean;
}) {
  const destinations = {subjects: "/", sejarah: "/sejarah"};
  const mode=(await cookies()).get(catalogMinderCookie)?.value;
  const minder=mode==='www'?tickLearnAccountOrigin : mode==='apex'?tickMinderApexOrigin : null;
  learning=learning&&!minder;
  const href = backHref || (backTo ? destinations[backTo] : minder ? minder+'/' : (learning?tickLearnStudyOrigin+'/ticklearn/study':tickLearnAccountOrigin+'/manage'));
  const suffix='?lang='+language+tickMinderEntryQuery(minderEntry)+(returnMalay&&language==='en'?'&learnLang=ms':'');
  const localLabel=backTo==='sejarah'?(language==='zh'?'返回历史科':'Back to Sejarah'):
    backTo||backHref?(language==='zh'?'返回游戏目录':'Back to games'):undefined;
  const label = backTo || backHref
    ? (language==="zh" ? "返回" : "Back")
    : (language==="zh" ? "返回 Tickminder" : "Back to Tickminder");
  return <main className={'legal-shell legal-reader tickgame-shell'+(learning?' ticklearn-app-view':'')} lang={language==="zh" ? "zh-CN" : "en"} data-testid="tickgame-admin-page">
    <DocumentLanguage language={language}/>
    {learning ? <GameStudyLinks language={language} returnMalay={returnMalay} minderEntry={minderEntry}/> : <TickLearnSessionHistory/>}
    <header className="legal-topbar">
      <a href={'/'+suffix} className="legal-brand tickgame-brand">
        <img src="/branding/tickgame-logo.webp" width={72} height={72} alt=""/>
        <strong>TickGame</strong>
      </a>
      <div className="legal-topbar-tools">
        <TickLearnPreferences language={language} languages={['zh','en']}/>
        {learning?<GameStudyLinks language={language} returnMalay={returnMalay} minderEntry={minderEntry} href={href+suffix} localLabel={localLabel}/>:<a className="legal-back tickgame-back" href={href+'?lang='+language} aria-label={localLabel||label} title={localLabel||label}>
          <ArrowLeft size={18} aria-hidden="true"/><span>{label}</span>
        </a>}
      </div>
    </header>
    <article className="legal-paper">{children}</article>
  </main>;
}
