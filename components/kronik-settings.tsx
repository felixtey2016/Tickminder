'use client';

import {useEffect,useState,type FormEvent} from 'react';
import {Button} from '@/components/ui/button';
import {kronikTiers,rarityNames,tickCardAdminApi,type KronikTier,type KronikTierRules} from '@/lib/kronik-rewards-rules';

type Settings = {
  quizzes:{id:string;title:string}[];
  quizIds:string[];
  enabled:boolean;
  packLimitEnabled:boolean;
  tiers:Record<KronikTier,KronikTierRules>;
  minScore:number;
  rewardLimit:number;
  revision:number;
};

async function loadSettings(options:RequestInit):Promise<Settings> {
  const response=await fetch(tickCardAdminApi,{...options,cache:'no-store'});
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

export function KronikSettings({language}:{language:'zh'|'en'}) {
  const zh=language==='zh';
  const [config,setConfig]=useState<Settings|null>(null);
  const [filter,setFilter]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    void loadSettings({signal:controller.signal}).then(setConfig).catch(()=>{
      if(!controller.signal.aborted)setMessage('error');
    });
    return ()=>controller.abort();
  },[]);

  async function save(event:FormEvent) {
    event.preventDefault();
    if(!config||busy)return;
    setBusy(true);
    setMessage('');
    try {
      const {quizzes: _quizzes,...data}=config;
      setConfig(await loadSettings({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}));
      setMessage('saved');
    } catch {setMessage('error');}
    finally {setBusy(false);}
  }

  function setTier(tier:KronikTier,change:Partial<KronikTierRules>) {
    setConfig(current=>current&&{...current,tiers:{...current.tiers,[tier]:{...current.tiers[tier],...change}}});
  }
  const oddsReady=config&&kronikTiers.every(tier=>config.tiers[tier].weights.reduce((sum,weight)=>sum+weight,0)===10000);
  return <form onSubmit={save} className="tickgame-kronik-settings">
    {config&&<fieldset disabled={busy}>
      <legend>{zh?'抽卡活动':'Card draw campaign'}</legend>
      <label><input type="checkbox" checked={config.packLimitEnabled} onChange={e=>setConfig({...config,packLimitEnabled:e.target.checked})}/>
        {zh?'限制原游戏每周开包次数':'Limit weekly pack openings in the original game'}
      </label>
      <p>{zh?'启用时，原游戏每开一包计一次，与任务抽卡共用账号的周上限。':'When enabled, one game pack counts as one draw and shares the weekly allowance with Quiz rewards.'}</p>
      <label><input type="checkbox" checked={config.enabled} onChange={e=>setConfig({...config,enabled:e.target.checked})}/>
        {zh?'启用 Quiz 领券与任务抽卡':'Enable Quiz tickets and activity draws'}
      </label>
      <label>{zh?'搜索指定 Quiz':'Find qualifying quizzes'}<input type="search" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
      <div className="tickgame-kronik-quizzes">
        {config.quizzes.filter(quiz=>quiz.title.toLowerCase().includes(filter.trim().toLowerCase())).map(quiz=><label key={quiz.id}>
          <input type="checkbox" checked={config.quizIds.includes(quiz.id)} onChange={e=>setConfig({...config,quizIds:e.target.checked?
            [...config.quizIds,quiz.id]:config.quizIds.filter(id=>id!==quiz.id)})}/>{quiz.title}
        </label>)}
      </div>
      <label>{zh?'最低得分百分比（0 为交卷即可）':'Minimum score % (0 means submit to qualify)'}
        <input type="number" required min={0} max={100} value={config.minScore} onChange={e=>setConfig({...config,minScore:e.target.valueAsNumber})}/>
      </label>
      <label>{zh?'全站每周虚拟补习奖励总名额':'Total weekly simulated tuition rewards'}
        <input type="number" required min={0} max={100} value={config.rewardLimit} onChange={e=>setConfig({...config,rewardLimit:e.target.valueAsNumber})}/>
      </label>
      {kronikTiers.map(tier=>{
        const rule=config.tiers[tier];
        const name=tier==='free'?(zh?'免费账号':'Free accounts'):(zh?'付费账号':'Paid accounts');
        return <fieldset className="tickcard-tier-rule" key={tier}>
          <legend>{name}</legend>
          {tier==='premium'&&<p>{zh?'包括本中心补习学生和 TickLearn 高级账号。':'Includes enrolled tuition students and TickLearn premium accounts.'}</p>}
          <label>{zh?'每人每周抽卡上限':'Weekly draws per account'}
            <input type="number" required min={1} max={100} value={Number.isNaN(rule.drawLimit)?'':rule.drawLimit}
              onChange={e=>setTier(tier,{drawLimit:e.target.valueAsNumber})}/>
          </label>
          <div className="tickgame-kronik-odds">
            {rarityNames.map((rarity,i)=><label key={rarity}>{rarity} %
              <input type="number" required min={0} max={100} step={0.01}
                value={Number.isNaN(rule.weights[i])?'':rule.weights[i]/100}
                onChange={e=>setTier(tier,{weights:rule.weights.map((weight,index)=>index===i?Math.round(e.target.valueAsNumber*100):weight)})}/>
            </label>)}
          </div>
          <p>{zh?'本组概率合计必须为 100%。':'Odds for this group must total 100%.'}</p>
        </fieldset>;
      })}
      <p>{zh?'周次数和奖励名额在周一 00:00（马来西亚时间）重置。':'Draw and reward limits reset Monday at 00:00 (Malaysia time).'}</p>
      <Button disabled={!oddsReady||config.quizIds.length>30||config.enabled&&!config.quizIds.length}>{zh?'保存设置':'Save settings'}</Button>
    </fieldset>}
    {message&&<p role="status">{message==='saved'?(zh?'设置已保存。':'Settings saved.'):(zh?'暂时无法保存或读取设置，请刷新后重试。':'Could not load or save settings. Refresh to retry.')}</p>}
  </form>;
}
