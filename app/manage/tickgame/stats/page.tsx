import {notFound} from 'next/navigation';
import {TickGameShell} from '@/components/tickgame-shell';
import {currentTickGameCatalogViewer,requireTickGameCatalog} from '@/lib/tickgame-catalog-access';
import {readGameStats} from '@/lib/tickgame-stats';
import {studioGames} from '@/lib/tickgame-studio-server';

export const dynamic='force-dynamic';

export default async function TickGameStatsPage({searchParams}:{
  searchParams:Promise<Record<string,string|string[]|undefined>>;
}){
  const raw=await searchParams;
  const value=(key:string)=>typeof raw[key]==='string'?raw[key]:undefined;
  const game=value('game');
  const query={lang:value('lang'),q:value('q')?.slice(0,100),page:value('page'),
    game:game&&/^(?:sejarah-bab-1|[a-f0-9-]{36})$/.test(game)?game:undefined};
  const language=query.lang==='en'?'en':'zh';
  const text=(zh:string,en:string)=>language==='zh'?zh:en;
  await requireTickGameCatalog(language,true);
  const stats=await readGameStats(await currentTickGameCatalogViewer(),query);
  if(!stats)notFound();
  const games=await studioGames();
  const titles=new Map(games.map(game=>[game.id,game.title]));
  const params=new URLSearchParams({lang:language,...(query.game?{game:query.game}:{}),...(query.q?{q:query.q}:{})});
  const pageLink=(page:number)=>'/stats?'+new URLSearchParams({...Object.fromEntries(params),page:String(page)});
  const time=new Intl.DateTimeFormat(language==='zh'?'zh-CN':'en-GB',{timeZone:'Asia/Singapore',dateStyle:'medium',timeStyle:'short'});
  const number=new Intl.NumberFormat(language==='zh'?'zh-CN':'en');
  function duration(seconds:number){
    const minutes=Math.floor(seconds/60);
    return text(number.format(minutes)+' 分 '+seconds%60+' 秒',number.format(minutes)+' min '+seconds%60+' sec');
  }
  return <TickGameShell language={language} backTo="subjects">
    <div className="tickgame-demo">
      <h1>{text('玩家统计','Player stats')}</h1>
      <p>{text('前台停留时间为估算。关卡、进度和分数由支持上报的游戏提供。','Time is estimated from the visible game tab. Stage, progress and scores are supplied by games that report them.')}</p>
      <form className="tickgame-stats-filter" method="get" action="/stats">
        <input type="hidden" name="lang" value={language}/>
        <label>{text('游戏','Game')}<select name="game" defaultValue={query.game??''}>
          <option value="">{text('全部游戏','All games')}</option>
          {games.map(game=><option key={game.id} value={game.id}>{game.title}</option>)}
        </select></label>
        <label>{text('姓名、邮箱或账号','Name, email or account')}<input type="search" name="q" defaultValue={query.q??''} maxLength={100}/></label>
        <button className="tickgame-fullscreen-button" type="submit">{text('筛选','Filter')}</button>
      </form>
      {stats.items.length?<div className="tickgame-stats-results">
        <p className="tickgame-stats-hint" id="stats-scroll-hint">{text('左右滑动或使用方向键查看时长、进度和分数。','Swipe or use the arrow keys to see time, progress and scores.')}</p>
        <div className="tickgame-stats-table" role="region" tabIndex={0}
          aria-label={text('玩家游玩记录','Player activity')} aria-describedby="stats-scroll-hint">
          <table>
            <thead><tr>{[
              text('玩家','Player'),text('游戏','Game'),text('次数','Plays'),text('前台时长','Visible time'),
              text('最后游玩（GMT+8）','Last played (GMT+8)'),text('进度 / 关卡','Progress / stage'),
              text('最高 / 最近分数','Best / last score'),text('状态','Status'),
            ].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{stats.items.map(row=><tr key={row.accountId+':'+row.gameId}>
              <th scope="row">{row.name}<small>{row.email||row.accountId}</small><small>{row.groupName??text('TickLearn','TickLearn')} · {row.role}</small></th>
              <td>{titles.get(row.gameId)??row.gameId}</td>
              <td>{number.format(row.playCount)}</td><td>{duration(row.totalSeconds)}</td>
              <td>{time.format(row.lastPlayedAt)}</td>
              <td>{row.progressPercent===null?'—':row.progressPercent+'%'}{row.currentStage&&<small>{row.currentStage}</small>}</td>
              <td>{row.bestScore??'—'} / {row.lastScore??'—'}</td>
              <td>{row.status==='completed'?text('已完成','Completed'):row.status==='in_progress'?text('进行中','In progress'):text('已开始','Started')}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>:<p>{text('暂无符合条件的游玩记录。','No play records match these filters.')}</p>}
      <nav className="tickgame-subject-links" aria-label={text('分页','Pagination')}>
        {stats.page>1&&<a className="tickgame-fullscreen-button" href={pageLink(stats.page-1)}>{text('上一页','Previous')}</a>}
        {stats.hasMore&&<a className="tickgame-fullscreen-button" href={pageLink(stats.page+1)}>{text('下一页','Next')}</a>}
      </nav>
    </div>
  </TickGameShell>;
}
