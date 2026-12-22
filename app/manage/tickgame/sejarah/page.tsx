import {tickMinderEntry,tickMinderEntryQuery} from '@/lib/ticklearn-routes';
import {requireTickGameCatalog} from "@/lib/tickgame-catalog-access";
import {tickLearnGameFreeFlags} from '@/lib/ticklearn-game-access';
import {studioGames} from "@/lib/tickgame-studio-server";
import {TickGameShell} from "@/components/tickgame-shell";
import {GameCards,gamePageSize} from "@/components/tickgame-game-card";
import {kronikGameId} from '@/lib/kronik-rewards-rules';

export default async function SejarahGames({searchParams}: {searchParams: Promise<{lang?: string;limit?:string;learnLang?:string;minderFrom?:string}>}) {
  const query=await searchParams;
  const language=query.lang==="en" ? "en" : "zh";
  const minderEntry=tickMinderEntry(query.minderFrom);
  const returnMalay=language==='en'&&query.learnLang==='ms';
  const access=await requireTickGameCatalog(language);
  const games=(await studioGames()).filter(game=>game.id!==kronikGameId&&game.subject.toLowerCase()==='sejarah'&&(access==='admin'||game.published!==false));
  const limit=gamePageSize(query.limit);
  const cards=games.slice(0,limit);
  const freeFlags=access==='free'?await tickLearnGameFreeFlags(cards):null;
  return <TickGameShell returnMalay={returnMalay} language={language} backTo="subjects" learning={access!=='admin'} minderEntry={minderEntry}>
    <div className="tickgame-demo">
      <h1>Sejarah</h1>
      <GameCards returnMalay={returnMalay} minderEntry={minderEntry} games={cards} freeFlags={freeFlags} administrator={access==='admin'} language={language}/>
      {games.length>limit&&<a className="tickgame-fullscreen-button"
        href={'/sejarah?'+new URLSearchParams({lang:language,limit:String(limit+24)})+tickMinderEntryQuery(minderEntry)+(returnMalay?'&learnLang=ms':'')}>
        {language==='zh'?'加载更多':'Load more'}
      </a>}
    </div>
  </TickGameShell>;
}
