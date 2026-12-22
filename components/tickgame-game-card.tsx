import {LockKeyhole} from 'lucide-react';
import {GameCover} from './tickgame-cover';
import {tickMinderEntryQuery,type TickMinderEntry} from '@/lib/ticklearn-routes';
import {builtinGameId,studioGamePath,type StudioGame} from '@/lib/tickgame-studio-schema';

export function GameCards({language,games=[],administrator=false,minderEntry,freeFlags,returnMalay=false}:{
  language:"zh"|"en";games?:StudioGame[];administrator?:boolean;returnMalay?:boolean;minderEntry?:TickMinderEntry;freeFlags?:ReadonlyMap<string,boolean>|null;
}) {
  const cards=games.map(game=>({id:game.id,name:game.title,detail:game.subject,path:studioGamePath(game.id),published:game.published!==false, locked:!!freeFlags && freeFlags.get(game.id)!==true,
    cover:'/covers/'+(game.id===builtinGameId?'sej-f4-bab-1':game.id)+'?cover='+encodeURIComponent(game.cover.version)}));
  return <>
    {cards.some(game=>game.locked)&&<p>{language==='zh'?'本中心补习学生可解锁完整游戏库。':'Students enrolled at our tuition centre can unlock the full game library.'}</p>}
    <ul className="tickgame-grid">
      {cards.map(game=>{
        const content=<>
          <div className="tickgame-card-preview">
            <GameCover key={game.cover} src={game.cover} fallback={language==='zh'?'封面暂不可用':'Cover unavailable'}/>
            {game.locked&&<div className="tickgame-card-lock-badge" aria-hidden="true"><LockKeyhole size={16}/></div>}
          </div>
          <span>
            <strong>{game.name}</strong>
            <small>{game.detail}{administrator&&!game.published?(language==='zh'?' · 未公开':' · Unpublished'):''}</small>
            {game.locked&&<small className="tickgame-card-lock">{language==='zh'?'高级账号专享':'Premium accounts only'}</small>}
          </span>
        </>;
        return <li key={game.path} className={administrator?'tickgame-card-with-edit':undefined}>
          {game.locked
            ? <div className="tickgame-card tickgame-card-locked">{content}</div>
            : <a className="tickgame-card" href={game.path+'?lang='+language+tickMinderEntryQuery(minderEntry)+(returnMalay&&language==='en'?'&learnLang=ms':'')}>{content}</a>}
          {administrator&&<a className="tickgame-fullscreen-button" href={'/studio?'+new URLSearchParams({lang:language,game:game.id,edit:'1'})}>{language==='zh'?'编辑':'Edit'}</a>}
        </li>;
      })}
    </ul>
  </>;
}

export function gamePageSize(amount?:string){
  const requested=Number(amount);
  return Number.isSafeInteger(requested)&&requested>=24?requested:24;
}
