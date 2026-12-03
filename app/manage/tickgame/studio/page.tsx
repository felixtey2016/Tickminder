import {notFound} from 'next/navigation';
import {requireTickGameCatalog} from '@/lib/tickgame-catalog-access';
import {tickLearnGameIsFree} from '@/lib/ticklearn-game-access';
import {tickLearnContentTiers} from '@/lib/ticklearn-tiers';
import {studioGames} from '@/lib/tickgame-studio-server';
import {builtinGameId,studioGameId,studioGamePath} from '@/lib/tickgame-studio-schema';
import {TickGameShell} from '@/components/tickgame-shell';
import {TickGameEdit} from '@/components/tickgame-edit';
import {TickGameStudio} from '@/components/tickgame-studio';

export default async function StudioPage({searchParams}:{searchParams:Promise<{lang?:string;game?:string;edit?:string}>}){
  const query=await searchParams;
  const language=query.lang==='en'?'en':'zh';
  await requireTickGameCatalog(language,true);
  if(query.game&&!studioGameId.safeParse(query.game).success)notFound();
  const game=query.game?(await studioGames()).find(item=>item.id===query.game):undefined;
  if(query.game&&!game||query.edit==='1'&&!game)notFound();
  const tierControls=tickLearnContentTiers();
  const defaultFree=game?await tickLearnGameIsFree(game):false;
  if(game&&(query.edit==='1'||game.id===builtinGameId))return <TickGameShell language={language} backHref={studioGamePath(game.id)}>
    <TickGameEdit language={language} game={game} freeAccess={defaultFree} tierControls={tierControls}/>
  </TickGameShell>;
  return <TickGameShell language={language} backHref={game?studioGamePath(game.id):'/'}>
    <TickGameStudio language={language} game={game} tierControls={tierControls} defaultFree={defaultFree}/>
  </TickGameShell>;
}
