import {tickMinderEntry} from '@/lib/ticklearn-routes';
import {notFound} from 'next/navigation';
import {builtinTickGame,tickLearnGameIsFree} from '@/lib/ticklearn-game-access';
import {gameOrigin} from '@/lib/tickgame-demo';
import {requireTickGameCatalog} from "@/lib/tickgame-catalog-access";
import {TickGameShell} from "@/components/tickgame-shell";
import {TickGamePlayer} from "@/components/tickgame-player";
import {studioGames} from '@/lib/tickgame-studio-server';

export default async function BabOne({searchParams}: {searchParams: Promise<{lang?: string;learnLang?:string;minderFrom?:string}>}) {
  const query=await searchParams;
  const language = query.lang==="en" ? "en" : "zh";
  const minderEntry=tickMinderEntry(query.minderFrom);
  const returnMalay=language==='en'&&query.learnLang==='ms';
  const access=await requireTickGameCatalog(language);
  const game=(await studioGames()).find(item=>item.id===builtinTickGame.id)??builtinTickGame;
  if(access!=='admin'&&game.published===false||access==='free'&&!await tickLearnGameIsFree(game))notFound();
  return <TickGameShell returnMalay={returnMalay} language={language} backTo="sejarah" learning={access!=='admin'} minderEntry={minderEntry}>
    <h1>{game.title}</h1>
    {game.description&&<p>{game.description}</p>}
    {access==='admin'&&<a className="tickgame-fullscreen-button" href={'/studio?'+new URLSearchParams({lang:language,game:game.id,edit:'1'})}>{language==='zh'?'编辑':'Edit'}</a>}
    <TickGamePlayer title={game.subject} language={language} gameId={game.id} messageOrigin={gameOrigin}/>
  </TickGameShell>;
}
