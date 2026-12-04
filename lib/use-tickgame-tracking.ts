'use client';

import {useEffect,type RefObject} from 'react';
import {gameProgress,type GameProgress,type TrackingEvent} from './tickgame-stat-events';

export function useTickGameTracking(gameId:string|undefined,frame:RefObject<HTMLIFrameElement|null>,ready:boolean,messageOrigin?:string) {
  useEffect(()=>{
    if(!gameId||!ready||!window.crypto?.randomUUID)return;
    const runId=crypto.randomUUID(),startedAt=Date.now();
    let sequence=0,elapsed=0,visibleSince:number|null=null,lastSentSeconds=0,lastProgress='',lastSent=0;
    let latest:GameProgress|undefined;
    let active=true,started=false;
    function sample() {
      const now=performance.now();
      if(visibleSince!==null){elapsed+=now-visibleSince;visibleSince=now;}
      return Math.min(86400,Math.floor(elapsed/1000));
    }
    function send(event:TrackingEvent) {
      return fetch('/stats-events',{method:'POST',cache:'no-store',credentials:'same-origin',keepalive:true,
        headers:{'Content-Type':'application/json'},body:JSON.stringify(event)}).then(response=>response.ok,()=>false);
    }
    function flush() {
      if(!started)return;
      const seconds=sample(),progressKey=latest?JSON.stringify(latest):'';
      const changed=progressKey!==lastProgress;
      if(!changed&&seconds<=lastSentSeconds)return;
      const event=changed?(latest?.status==='completed'?'complete':'progress'):'heartbeat';
      const emitted=++sequence;
      lastSentSeconds=seconds;
      lastProgress=progressKey;
      lastSent=Date.now();
      if(gameId)void send({gameId,runId,startedAt,sequence:emitted,event,activeSeconds:seconds,progress:latest}).then(ok=>{
        if(!ok&&sequence===emitted){lastSentSeconds=0;lastProgress='';}
      });
    }
    function pause(){sample();visibleSince=null;flush();}
    function visibility(){
      if(document.visibilityState==='visible')visibleSince??=performance.now();
      else pause();
    }
    function receive(event:MessageEvent){
      if(event.source!==frame.current?.contentWindow||
        event.origin!==window.location.origin&&event.origin!==messageOrigin||
        event.data?.type!=='tickgame:progress')return;
      const parsed=gameProgress.safeParse(event.data);
      if(!parsed.success)return;
      latest={...latest,...parsed.data};
      if(latest.status==='completed'||Date.now()-lastSent>=15000)flush();
    }
    visibility();
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',pause);
    window.addEventListener('pageshow',visibility);
    window.addEventListener('message',receive);
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')flush();},75000);
    void send({gameId,runId,startedAt,sequence:0,event:'start',activeSeconds:0}).then(ok=>{
      if(active){started=ok; if(latest)flush();}
    });
    return ()=>{
      pause();
      active=false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',pause);
      window.removeEventListener('pageshow',visibility);
      window.removeEventListener('message',receive);
    };
  },[gameId,frame,ready,messageOrigin]);
}
