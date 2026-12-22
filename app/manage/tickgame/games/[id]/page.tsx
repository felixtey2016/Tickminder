import {tickMinderEntry} from '@/lib/ticklearn-routes';
import {env} from 'cloudflare:workers';
import {notFound} from 'next/navigation';
import {gameOrigin} from '@/lib/tickgame-demo';
import {requireTickGameCatalog} from '@/lib/tickgame-catalog-access';
import {tickLearnGameIsFree} from '@/lib/ticklearn-game-access';
import {studioDraft,studioGames,studioReady} from '@/lib/tickgame-studio-server';
import {uploadId} from '@/lib/tickgame-studio-schema';
import {TickGameShell} from '@/components/tickgame-shell';
import {TickGamePlayer} from '@/components/tickgame-player';
import {kronikGameId} from '@/lib/kronik-rewards-rules';

export default async function UploadedGame({params,searchParams}:{
  params:Promise<{id:string}>;searchParams:Promise<{lang?:string;version?:string;learnLang?:string;minderFrom?:string}>;
}){
  const [{id},query]=await Promise.all([params,searchParams]);
  if(id===kronikGameId)notFound();
  const language=query.lang==='en'?'en':'zh';
  const minderEntry=tickMinderEntry(query.minderFrom);
  const returnMalay=language==='en'&&query.learnLang==='ms';
  const access=await requireTickGameCatalog(language,Boolean(query.version));
  if(!uploadId.safeParse(id).success)notFound();
  const bucket=env.TICKGAME_ASSETS;
  const version=query.version;
  if(!bucket||version&&!uploadId.safeParse(version).success)notFound();
  const published=version?undefined:(await studioGames(bucket)).find(item=>item.id===id);
  const game=version ? await studioDraft(bucket,id,version) : published;
  if(!game||version&&!await studioReady(bucket,id,version))notFound();
  if(published&&(access!=='admin'&&published.published===false||access==='free'&&!await tickLearnGameIsFree(published)))notFound();
  const src='/play?'+new URLSearchParams({game:id,...(version?{version}:{})});
  return <TickGameShell returnMalay={returnMalay} language={language} backTo="subjects" learning={access!=='admin'} minderEntry={minderEntry}>
    <div className="tickgame-demo">
      <h1>{game.title}</h1>
      {game.description&&<p>{game.description}</p>}
      {version?<p>{language==='zh'?'草稿预览':'Draft preview'}</p>:access==='admin'&&<div>
        <a className="tickgame-fullscreen-button" href={'/studio?'+new URLSearchParams({lang:language,game:id,edit:'1'})}>
          {language==='zh'?'编辑':'Edit'}
        </a>
      </div>}
      <TickGamePlayer language={language} title={game.subject} src={src} gameId={version?undefined:id} messageOrigin={gameOrigin}/>
    </div>
  </TickGameShell>;
}
