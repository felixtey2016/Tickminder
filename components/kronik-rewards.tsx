'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatKronikReset, rarityNames, tickCardApiPath, tickCardPath, type KronikDraw } from '@/lib/kronik-rewards-rules';
import { tickLearnStudyOrigin, tickMinderEntry, tickMinderEntryQuery } from '@/lib/ticklearn-routes';

type Language = 'zh'|'en';
type Player = { tickets: number; canDraw: boolean; enabled: boolean; drawsRemaining: number; rewardsRemaining: number; resetAt: string; weights: number[]; cards: KronikDraw[] };

async function load<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url,{...options,cache:'no-store'});
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

export function KronikQuizReward({attemptId,language}:{attemptId:string;language:Language}) {
  const zh=language==='zh';
  const [ticket,setTicket]=useState<{claimed:number}|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [entry,setEntry]=useState<ReturnType<typeof tickMinderEntry>>();
  useEffect(()=>{
    if (window.location.origin!==tickLearnStudyOrigin) return;
    setEntry(tickMinderEntry(new URLSearchParams(window.location.search).get('minderFrom')));
    const controller=new AbortController();
    void load<{claimed:number}|null>('/api/quiz-practice?'+new URLSearchParams({attemptId,kronik:'1'}),{signal:controller.signal})
      .then(setTicket).catch(()=>{});
    return ()=>controller.abort();
  },[attemptId]);
  if (!ticket) return null;
  async function claim() {
    setBusy(true);
    setError(false);
    try {
      const result=await load<{claimed:number}>('/api/quiz-practice',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'kronik-claim',attemptId}),
      });
      if (!result.claimed) throw new Error('Ticket unavailable');
      setTicket(result);
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <div className="quiz-practice-submit">
    {ticket.claimed?<a className="tickgame-fullscreen-button" href={tickCardPath+'?lang='+language+tickMinderEntryQuery(entry)}>{zh?'已领抽卡券 · 前往 TickCard':'Ticket claimed · Open TickCard'}</a>:
      <Button type="button" disabled={busy} onClick={()=>void claim()}>{zh?'领取 Kronik Merdeka 抽卡券':'Claim Kronik Merdeka ticket'}</Button>}
    {error&&<p role="alert">{zh?'暂时领不到券，请重试。':'Could not claim the ticket. Try again.'}</p>}
  </div>;
}

function CardArt({draw}:{draw:KronikDraw}) {
  return <picture>
    {/* The authenticated thumbnail is already optimized for the game. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={tickCardApiPath+'?'+new URLSearchParams({card:draw.cardId})} alt={draw.cardName} width={152} loading="lazy"/>
  </picture>;
}

export function KronikRewards({language}:{language:Language}) {
  const zh=language==='zh';
  const [player,setPlayer]=useState<Player|null>(null);
  const [lastDraw,setLastDraw]=useState<KronikDraw|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef<string|null>(null);
  useEffect(()=>{
    if (window.location.origin!==tickLearnStudyOrigin) return;
    const controller=new AbortController();
    void load<Player|null>(tickCardApiPath,{signal:controller.signal}).then(setPlayer).catch(()=>{
      if(!controller.signal.aborted)setError('load');
    });
    return ()=>controller.abort();
  },[]);

  const nextReset=player?.resetAt;
  useEffect(()=>{
    if(!nextReset)return;
    const controller=new AbortController();
    const delay=Date.parse(nextReset)-Date.now();
    if(delay<0||delay>=2_147_483_647)return;
    const timer=setTimeout(()=>{
      void load<Player|null>(tickCardApiPath,{signal:controller.signal}).then(setPlayer).catch(()=>{});
    },delay+100);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[nextReset]);

  async function draw() {
    if (busy) return;
    setBusy(true);
    setError('');
    pending.current??=crypto.randomUUID();
    try {
      const result=await load<{draw:KronikDraw}>(tickCardApiPath+'?'+new URLSearchParams({action:'draw',request:pending.current}),{method:'POST'});
      pending.current=null;
      setLastDraw(result.draw);
    } catch (cause) {
      if (cause instanceof Error && cause.message==='409') pending.current=null;
      setError('draw');
    }
    try { setPlayer(await load<Player|null>(tickCardApiPath)); } catch { setError('load'); }
    finally { setBusy(false); }
  }

  if (!player && !error) return null;
  return <section className="tickgame-kronik" aria-label={zh?'Kronik Merdeka 活动':'Kronik Merdeka activity'}>
    <h2>{zh?'任务抽卡':'Quiz rewards'}</h2>
    <p>{zh?'完成指定测验可领券。活动奖励为虚拟奖励。':'Complete selected quizzes to earn tickets. Activity rewards are simulated.'}</p>
    {player?.canDraw&&<>
      {player.enabled?<p>{zh?`抽卡券 ${player.tickets} 张 · 剩余 ${player.drawsRemaining} 次 · ${formatKronikReset(player.resetAt,language)} 刷新`:
        `${player.tickets} tickets · ${player.drawsRemaining} draws left · resets ${formatKronikReset(player.resetAt,language)}`}</p>:
        <p>{zh?'活动暂未开放。':'The activity is closed.'}</p>}
      {player.enabled&&<p>{zh?`本周虚拟补习奖励剩余 ${player.rewardsRemaining} 份`:`${player.rewardsRemaining} simulated tuition rewards left this week`}</p>}
      <Button type="button" disabled={busy||!player.canDraw||!player.enabled||!player.tickets||!player.drawsRemaining} onClick={()=>void draw()}>
        {busy?(zh?'抽卡中…':'Drawing…'):(zh?'用 1 张券抽卡':'Draw with 1 ticket')}
      </Button>
      <details><summary>{zh?'查看各稀有度概率':'Card draw odds'}</summary>
        <p>{rarityNames.map((rarity,i)=>`${rarity} ${player.weights[i]/100}%`).join(' · ')}</p>
        <p>{zh?'抽到 SP 卡时，如本周还有名额，才会获得虚拟补习奖励。':'An SP card awards simulated tuition when a weekly slot is available.'}</p>
      </details>
      {lastDraw&&<div role="status"><h3>{lastDraw.rarity} · {lastDraw.cardName}</h3>
        <CardArt draw={lastDraw}/>
        {lastDraw.rewarded===1&&<p>{zh?'获得虚拟奖励 · 一个月补习':'Simulated reward · One month of tuition'}</p>}
      </div>}
      {player.cards.length>0&&<details>
        <summary>{zh?'卡册与奖励 · 最近 60 次':'Cards and rewards · Last 60 draws'}</summary>
        <ul>{player.cards.map(card=><li key={card.requestId}>{card.rarity} · {card.cardName}
          {card.rewarded===1&&(zh?' · 虚拟补习奖励':' · Simulated tuition reward')}</li>)}</ul>
      </details>}
    </>}
    {error&&<p role="alert">{error==='draw'?(zh?'抽卡暂未成功，请查看余量后重试。':'The draw could not be confirmed. Check your balance and retry.'):
      (zh?'暂时无法读取活动，请刷新。':'The activity could not be loaded. Refresh the page.')}</p>}
  </section>;
}
