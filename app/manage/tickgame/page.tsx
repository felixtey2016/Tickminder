import {tickMinderEntry,tickMinderEntryQuery} from '@/lib/ticklearn-routes';
import {BookOpen,ChevronRight} from "lucide-react";
import {canReadGameStats} from '@/lib/tickgame-stats';
import {currentTickGameCatalogViewer,requireTickGameCatalog} from "@/lib/tickgame-catalog-access";
import {tickLearnGameFreeFlags} from '@/lib/ticklearn-game-access';
import {studioGames} from "@/lib/tickgame-studio-server";
import {TickGameShell} from "@/components/tickgame-shell";
import {GameCards,gamePageSize} from "@/components/tickgame-game-card";
import {kronikGameId} from '@/lib/kronik-rewards-rules';

export default async function TickGamePage({searchParams}: {searchParams: Promise<{lang?:string;learnLang?:string;minderFrom?:string;subject?:string;limit?:string}>}) {
  const query=await searchParams;
  const language=query.lang==="en" ? "en" : "zh";
  const minderEntry=tickMinderEntry(query.minderFrom);
  const returnMalay=language==='en'&&query.learnLang==='ms';
  const access=await requireTickGameCatalog(language);
  const games=(await studioGames()).filter(game=>game.id!==kronikGameId&&(access==='admin'||game.published!==false));
  const showSejarah=games.some(game=>game.subject.toLowerCase()==='sejarah');
  const subjects=[...new Set(games.map(game=>game.subject))].filter(subject=>subject.toLowerCase()!=='sejarah');
  const active=subjects.find(subject=>subject===query.subject);
  const visible=active?games.filter(game=>game.subject===active):games;
  const limit=gamePageSize(query.limit);
  const cards=visible.slice(0,limit);
  const showStats=access==='admin'&&await canReadGameStats(await currentTickGameCatalogViewer());
  const freeFlags=access==='free'?await tickLearnGameFreeFlags(cards):null;
  return <TickGameShell returnMalay={returnMalay} language={language} learning={access!=='admin'} minderEntry={minderEntry}>
    <div className="tickgame-demo">
      <div className="game-library-heading">
        <h1>{language==="zh" ? "选择科目" : "Choose a subject"}</h1>
      {access==='admin'&&<div className="tickgame-subject-links game-library-actions">
        <a className="tickgame-fullscreen-button" href={'/studio?lang='+language}>{language==='zh'?'新增游戏':'Add a game'}</a>
        {showStats&&<a className="tickgame-fullscreen-button" href={'/stats?lang='+language}>{language==='zh'?'玩家统计':'Player stats'}</a>}
      </div>}
      </div>
      {showSejarah&&<a className="tickgame-subject" href={'/sejarah?lang='+language+tickMinderEntryQuery(minderEntry)+(returnMalay?'&learnLang=ms':'')}>
        <BookOpen size={20} aria-hidden="true"/>
        <span>Sejarah</span>
        <ChevronRight size={18} aria-hidden="true"/>
      </a>}
      {subjects.length>0&&<nav className="tickgame-subject-links" aria-label={language==='zh'?'按科目筛选':'Filter by subject'}>
        <a className="tickgame-fullscreen-button" href={'/?lang='+language+tickMinderEntryQuery(minderEntry)+(returnMalay?'&learnLang=ms':'')} aria-current={active?undefined:'page'}>{language==='zh'?'全部':'All'}</a>
        {subjects.map(subject=><a className="tickgame-fullscreen-button" key={subject} aria-current={subject===active?'page':undefined}
          href={'/?'+new URLSearchParams({lang:language,subject})+tickMinderEntryQuery(minderEntry)+(returnMalay?'&learnLang=ms':'')}>{subject}</a>)}
      </nav>}
      <div className="game-library-count">
        <h2>{active||(language==="zh" ? "游戏" : "Games")}</h2>
        <span>{language==="zh" ? '共 '+visible.length+' 个游戏' : visible.length+(visible.length===1?' game':' games')}</span>
      </div>
      {!cards.length&&<p role="status">{language==='zh'?'暂无游戏。':'No games yet.'}</p>}
      <GameCards returnMalay={returnMalay} minderEntry={minderEntry} games={cards} freeFlags={freeFlags} administrator={access==='admin'} language={language}/>
      {visible.length>limit&&<div><a className="tickgame-fullscreen-button"
        href={'/?'+new URLSearchParams({lang:language,limit:String(limit+24),...(active?{subject:active}:{})})+tickMinderEntryQuery(minderEntry)+(returnMalay?'&learnLang=ms':'')}>
        {language==='zh'?'加载更多':'Load more'}
      </a></div>}

    </div>
  </TickGameShell>;
}
