import {tickMinderEntryQuery,type TickMinderEntry} from '@/lib/ticklearn-routes';
import {builtinGameId,studioGamePath,type StudioGame} from '@/lib/tickgame-studio-schema';

export function GameCards({language,games=[],administrator=false,minderEntry}:{
  language:"zh"|"en";games?:StudioGame[];administrator?:boolean;minderEntry?:TickMinderEntry;
}) {
  const cards=games.map(game=>({id:game.id,name:game.title,detail:game.subject,path:studioGamePath(game.id),published:game.published!==false,
    cover:'/covers/'+(game.id===builtinGameId?'sej-f4-bab-1':game.id)+'?cover='+encodeURIComponent(game.cover.version)}));
  return <ul className="tickgame-grid">
    {cards.map(game=><li key={game.path} className={administrator?'tickgame-card-with-edit':undefined}>
      <a className="tickgame-card" href={game.path+'?lang='+language+tickMinderEntryQuery(minderEntry)}>
        <img src={game.cover} alt="" width={640} height={360} loading="lazy" decoding="async"/>
        <span>
          <strong>{game.name}</strong>
          <small>{game.detail}{administrator&&!game.published?(language==='zh'?' · 未公开':' · Unpublished'):''}</small>
        </span>
      </a>
      {administrator&&<a className="tickgame-fullscreen-button" href={'/studio?'+new URLSearchParams({lang:language,game:game.id,edit:'1'})}>{language==='zh'?'编辑':'Edit'}</a>}
    </li>)}
  </ul>;
}

export function gamePageSize(amount?:string){
  const requested=Number(amount);
  return Number.isSafeInteger(requested)&&requested>=24?requested:24;
}
