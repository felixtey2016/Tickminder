'use client';

import {ArrowLeft} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {formatKronikReset,tickCardApiPath} from '@/lib/kronik-rewards-rules';
import {
  maxTickCardSaveBytes,tickCardProgressApi,tickCardSaveHeader,
  type TickCardProgress,type TickCardProgressRow,
} from '@/lib/tickcard-progress-types';
import type {TickLearnLanguage} from '@/lib/ticklearn-routes';
import type {TickCardPackQuota} from '@/lib/tickcard-pack-quota';

type Write = {saveId:string;progress:TickCardProgress};
type Pending = {revision:number;attempt:Write|null;latest:TickCardProgress|null;time:number};
type Status = 'load'|'saved'|'saving'|'legacy'|'offline'|'error'|'conflict'|'session';
const channel='tickcard-progress-v1';
const copy={
  zh:{exit:'退出游戏',load:'读取账号存档中',saved:'已保存到账号',saving:'正在保存',legacy:'请选择是否导入旧存档',
    offline:'尚未同步，联网后重试',error:'存档暂时不可用',conflict:'另一台设备已更新，请重新载入',session:'登录状态已变更',retry:'重试'},
  en:{exit:'Exit game',load:'Loading account save',saved:'Saved to account',saving:'Saving',legacy:'Choose whether to import the old save',
    offline:'Waiting to sync. Retry when online.',error:'Save temporarily unavailable',conflict:'Updated on another device. Reload to continue.',session:'Sign-in has changed',retry:'Retry'},
  ms:{exit:'Keluar permainan',load:'Memuatkan simpanan akaun',saved:'Disimpan ke akaun',saving:'Menyimpan',legacy:'Pilih sama ada mahu mengimport simpanan lama',
    offline:'Belum disegerakkan. Cuba lagi apabila dalam talian.',error:'Simpanan tidak tersedia buat sementara',conflict:'Dikemas kini pada peranti lain. Muat semula.',session:'Log masuk telah berubah',retry:'Cuba lagi'},
} as const;

export function TickCardSyncedPlayer({language,exitHref,gameOrigin,scope,accountKey}:{
  language:TickLearnLanguage;exitHref:string;gameOrigin:string;scope:string;accountKey:string;
}) {
  const frame=useRef<HTMLIFrameElement>(null);
  const [status,setStatus]=useState<Status>('load');
  const [quota,setQuota]=useState<TickCardPackQuota|null>(null);
  const words=copy[language];
  const reset=quota?.enabled?formatKronikReset(quota.resetAt,language):null;

  useEffect(()=>{
    const headers={[tickCardSaveHeader]:scope};
    const prefix='tickcard-progress.v1.'+accountKey+'.';
    const tab=crypto.randomUUID();
    const pending=new Map<number,Pending>();
    const revisions=new Map<number,number>();
    let saves:TickCardProgressRow[]=[],loaded=false,ready=false,restored=false,loading=false;
    let writing=false,blocked=false,disposed=false;
    let durable=true;
    let retry:ReturnType<typeof setTimeout>|undefined;
    const key=(form:number)=>prefix+form+'.'+tab;
    const report=(value:Status)=>{if(!disposed)setStatus(value);};
    function persist(form:number,draft:Pending|null) {
      try {
        if(draft)localStorage.setItem(key(form),JSON.stringify(draft));
        else localStorage.removeItem(key(form));
        return true;
      } catch {durable=false;return false;}
    }

    function recover() {
      const candidates=new Map<number,{key:string;raw:string;draft:Pending}>();
      try {
        for(let i=0;i<localStorage.length;i++){
          const name=localStorage.key(i);
          if(!name?.startsWith(prefix))continue;
          const match=/^([1-5])\.[a-f0-9-]{36}$/.exec(name.slice(prefix.length));
          if(!match)continue;
          const form=Number(match[1]);
          const raw=localStorage.getItem(name);
          if(!raw)continue;
          const draft=JSON.parse(raw) as Pending|null;
          if(!draft||!Number.isSafeInteger(draft.revision)||(!draft.latest&&!draft.attempt))continue;
          if((candidates.get(form)?.draft.time??0)<draft.time)candidates.set(form,{key:name,raw,draft});
        }
      } catch {durable=false;}
      for(const [form,entry] of candidates){
        const {key:previousKey,raw,draft}=entry;
        const cloud=saves.find(save=>save.form===form);
        const revision=cloud?.revision??0;
        if(draft.attempt?.saveId===cloud?.saveId&&cloud){
          draft.attempt=null;
          draft.revision=revision;
        }
        if(draft.revision!==revision){
          try {
            localStorage.setItem(previousKey+'.conflict',JSON.stringify(draft));
            if(localStorage.getItem(previousKey)===raw)localStorage.removeItem(previousKey);
          } catch {durable=false;}
          continue;
        }
        if(draft.attempt||draft.latest){
          const progress=draft.latest??draft.attempt!.progress;
          pending.set(form,draft);
          const kept=persist(form,draft);
          saves=[{form,revision,saveId:cloud?.saveId??'',progress},...saves.filter(item=>item.form!==form)];
          if(!kept)continue;
        }
        try {if(localStorage.getItem(previousKey)===raw)localStorage.removeItem(previousKey);} catch {durable=false;}
      }
    }

    function restore() {
      if(!loaded||!ready||restored||disposed)return;
      restored=true;
      frame.current?.contentWindow?.postMessage({
        channel,kind:'restore',language,saves:saves.map(({form,progress})=>({form,progress})),
        preferredForm:saves[0]?.form,
      },gameOrigin);
      if(pending.size)void flush();
    }

    async function read() {
      if(loading||loaded||disposed||blocked)return;
      loading=true;
      try {
        const response=await fetch(tickCardProgressApi,{headers,cache:'no-store',signal:AbortSignal.timeout(15000)});
        if(response.status===401){blocked=true;report('session');return;}
        if(!response.ok)throw new Error('Read failed');
        const reply=await response.json() as {saves:TickCardProgressRow[];quota:TickCardPackQuota|null};
        if(disposed)return;
        setQuota(reply.quota??null);
        saves=reply.saves;
        for(const save of saves)revisions.set(save.form,save.revision);
        recover();
        loaded=true;
        restore();
      } catch {
        report('offline');
        if(!disposed)retry=setTimeout(()=>void read(),4500);
      } finally {loading=false;}
    }

    async function flush() {
      if(writing||blocked||disposed||!restored)return;
      writing=true;
      clearTimeout(retry);
      try {
        while(pending.size&&!blocked&&!disposed){
          const [form,draft]=pending.entries().next().value!;
          if(!draft.attempt){
            if(!draft.latest)break;
            draft.attempt={saveId:crypto.randomUUID(),progress:draft.latest};
            draft.latest=null;
          }
          persist(form,draft);
          report('saving');
          const body=JSON.stringify({form,revision:draft.revision,...draft.attempt});
          if(new TextEncoder().encode(body).length>maxTickCardSaveBytes){
            blocked=true;report('error');return;
          }
          const response=await fetch(tickCardProgressApi,{
            method:'POST',headers:{...headers,'Content-Type':'application/json'},body,
            keepalive:true,signal:AbortSignal.timeout(15000),
          });
          if(response.status===409||response.status===401||response.status===400){
            blocked=true;
            report(response.status===409?'conflict':response.status===401?'session':'error');
            return;
          }
          if(!response.ok)throw new Error('Write failed');
          const result=await response.json() as {revision:number};
          revisions.set(form,result.revision);
          draft.revision=result.revision;
          draft.attempt=null;
          if(draft.latest)persist(form,draft);
          else {pending.delete(form);persist(form,null);}
        }
        if(!blocked)report('saved');
      } catch {
        report('offline');
        if(!disposed)retry=setTimeout(()=>void flush(),3000);
      } finally {writing=false;}
    }

    async function authorizePack(form:number,packId:string){
      let allowed=false,reason='error';
      if(!blocked)for(let attempt=0;attempt<2&&!disposed;attempt++){
        try {
          const response=await fetch(tickCardProgressApi+'?action=open-pack',{
            method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({form,packId}),
            signal:AbortSignal.timeout(9000),
          });
          if(response.status>=500&&attempt===0)continue;
          const result=await response.json() as {allowed?:boolean;reason?:string;quota?:TickCardPackQuota|null};
          if(disposed)return;
          if(result.quota)setQuota(result.quota);
          allowed=response.ok&&result.allowed===true;
          reason=result.reason==='limit'?'limit':'error';
          if(response.status===401){blocked=true;report('session');}
          break;
        } catch {
          // Retries carry the same pack ID so a lost response cannot charge twice.
        }
      }
      if(!disposed)frame.current?.contentWindow?.postMessage({channel,kind:'pack-result',packId,allowed,reason},gameOrigin);
    }

    function receive(event:MessageEvent) {
      if(event.origin!==gameOrigin||event.source!==frame.current?.contentWindow||
         event.data?.channel!==channel||disposed)return;
      const message=event.data;
      if(message.kind==='ready'){
        ready=true;
        restore();
      }else if(message.kind==='started'&&!pending.size&&!blocked){
        report('saved');
      }else if(message.kind==='legacy'){
        report('legacy');
      }else if(message.kind==='game-error'){
        report('error');
      }else if(message.kind==='open-pack'&&restored&&Number.isInteger(message.form)&&
        message.form>=1&&message.form<=5&&typeof message.packId==='string'){
        void authorizePack(message.form,message.packId);
      }else if(message.kind==='change'&&restored&&Number.isInteger(message.form)&&
        message.form>=1&&message.form<=5&&message.progress&&typeof message.progress==='object'){
        const form=message.form as number;
        const draft=pending.get(form)??{revision:revisions.get(form)??0,attempt:null,latest:null,time:0};
        draft.latest=message.progress as TickCardProgress;
        draft.time=Date.now();
        pending.set(form,draft);
        persist(form,draft);
        void flush();
      }
    }

    function reconnect(){if(loaded)void flush();else void read();}
    function warnIfUnsaved(event:BeforeUnloadEvent){
      if(pending.size&&!durable){event.preventDefault();event.returnValue='';}
    }
    window.addEventListener('message',receive);
    window.addEventListener('online',reconnect);
    window.addEventListener('beforeunload',warnIfUnsaved);
    void read();
    return ()=>{
      disposed=true;
      clearTimeout(retry);
      window.removeEventListener('message',receive);
      window.removeEventListener('online',reconnect);
      window.removeEventListener('beforeunload',warnIfUnsaved);
    };
  },[accountKey,gameOrigin,language,scope]);

  return <>
    <header className="tickcard-play-toolbar">
      <a href={exitHref} className="tickcard-exit"><ArrowLeft size={18} aria-hidden="true"/>{words.exit}</a>
      <div className="tickcard-save-indicator">
        {quota?.enabled&&<span>{
          {zh:`剩余 ${quota.remaining} 次 · ${reset} 刷新`,en:`${quota.remaining} draws left · resets ${reset}`,ms:`Baki ${quota.remaining} cabutan · tetapan semula ${reset}`}[language]
        }</span>}
        <span role="status">{words[status]}</span>
        {['offline','error','conflict','session'].includes(status)&&
          <button type="button" onClick={()=>window.location.reload()}>{words.retry}</button>}
      </div>
    </header>
    <div className="tickcard-play-viewport">
      <iframe ref={frame} title="Kronik Merdeka" src={tickCardApiPath+'?action=launch'}
        sandbox="allow-scripts allow-same-origin allow-downloads" referrerPolicy="no-referrer"/>
    </div>
  </>;
}
