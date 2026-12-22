'use client';

import {useEffect,useId,useState,type FormEvent} from 'react';
import {OddsEditor,QuizChecklist,RuleActions,oddsFeedback} from './kronik-rule-fields';
import {formatKronikReset,kronikDrawPeriod,kronikTiers,maxKronikResetDays,rarityNames,tickCardAdminApi,type KronikTier,type KronikTierRules} from '@/lib/kronik-rewards-rules';

type Settings = {
  quizzes:{id:string;title:string}[];
  quizIds:string[];
  enabled:boolean;
  packLimitEnabled:boolean;
  drawResetDays:number;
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
  const formId=useId();
  const zh=language==='zh';
  const [config,setConfig]=useState<Settings|null>(null);
  const [saved,setSaved]=useState<Settings|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [previewTime,setPreviewTime]=useState(()=>Date.now());
  const [customCycle,setCustomCycle]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    void loadSettings({signal:controller.signal}).then(value=>{
      setPreviewTime(Date.now());
      setConfig(value);
      setSaved(value);
      setCustomCycle(value.drawResetDays!==1&&value.drawResetDays!==7);
    }).catch(()=>{
      if(!controller.signal.aborted)setMessage('error');
    });
    return ()=>controller.abort();
  },[]);
  useEffect(()=>{
    const sync=()=>setPreviewTime(Date.now());
    const timer=window.setInterval(sync,60000);
    window.addEventListener('focus',sync);
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',sync);};
  },[]);

  async function save(event:FormEvent) {
    event.preventDefault();
    if(!config||busy||!dirty||messages.length)return;
    setBusy(true);
    setMessage('');
    try {
      const {quizzes: _quizzes,...data}=config;
      const updated=await loadSettings({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      setPreviewTime(Date.now());
      setConfig(updated);
      setSaved(updated);
      setMessage('saved');
    } catch {setMessage('error');}
    finally {setBusy(false);}
  }

  function setTier(tier:KronikTier,change:Partial<KronikTierRules>) {
    setConfig(current=>current&&{...current,tiers:{...current.tiers,[tier]:{...current.tiers[tier],...change}}});
  }
  const days=config?.drawResetDays??7;
  const validDays=Number.isInteger(days)&&days>=(customCycle?2:1)&&days<=maxKronikResetDays;
  const nextReset=validDays?formatKronikReset(kronikDrawPeriod(previewTime,days).resetAt,language):'';
  const invalidTiers=config?kronikTiers.filter(tier=>!oddsFeedback(config.tiers[tier].weights,zh).valid):[];
  const messages:string[]=[];
  if(!validDays)messages.push(zh?`刷新间隔须为 2 到 ${maxKronikResetDays} 的整数。`:`Enter a reset interval of 2 to ${maxKronikResetDays} days.`);
  if(config){
    if([config.minScore,config.rewardLimit].some(n=>!Number.isInteger(n)||n<0||n>100)||kronikTiers.some(t=>!Number.isInteger(config.tiers[t].drawLimit)||config.tiers[t].drawLimit<1||config.tiers[t].drawLimit>100))messages.push(zh?'得分与名额须为 0 至 100 的整数，次数须为 1 至 100 的整数。':'Use whole numbers from 0–100 for score and rewards and 1–100 for draws.');
    if(config.quizIds.length>30)messages.push(zh?'最多选择 30 份测验。':'Select up to 30 quizzes.');
    if(config.enabled&&!config.quizIds.length)messages.push(zh?'启用领券需选择至少一份测验。':'Select at least one quiz to enable tickets.');
    for(const tier of invalidTiers){
      const account=tier==='free'?(zh?'免费账号':'Free accounts'):(zh?'付费账号':'Paid accounts');
      messages.push(account+' · '+oddsFeedback(config.tiers[tier].weights,zh).text);
    }
  }
  const dirty=!!config&&!!saved&&(JSON.stringify(config.tiers)!==JSON.stringify(saved.tiers)||
      config.enabled!==saved.enabled||config.packLimitEnabled!==saved.packLimitEnabled||
      config.minScore!==saved.minScore||config.rewardLimit!==saved.rewardLimit||config.drawResetDays!==saved.drawResetDays||
      JSON.stringify(config.quizIds)!==JSON.stringify(saved.quizIds));
  return <form onChange={()=>{if(message==='saved')setMessage('')}} onSubmit={save} className="tickgame-kronik-settings">
    {config&&<fieldset disabled={busy}>
      <legend>{zh?'抽卡活动':'Card draw campaign'}</legend>
      <label><input type="checkbox" checked={config.packLimitEnabled} onChange={e=>setConfig({...config,packLimitEnabled:e.target.checked})}/>
        {zh?'限制原游戏开包次数':'Limit pack openings in the original game'}
      </label>
      <p>{zh?'启用时，原游戏每开一包计一次，与任务抽卡共用本周期的账号额度。':'When enabled, each game pack counts toward the same allowance as Quiz reward draws.'}</p>
      <label>{zh?'抽卡次数刷新周期':'Draw allowance reset'}
        <select value={customCycle?'custom':String(days)} onChange={e=>{
          const custom=e.target.value==='custom';
          setCustomCycle(custom);
          setConfig({...config,drawResetDays:custom?3:Number(e.target.value)});
        }}>
          <option value="1">{zh?'每日':'Daily'}</option>
          <option value="7">{zh?'每周（周一）':'Weekly (Monday)'}</option>
          <option value="custom">{zh?'每隔指定天数':'Every N days'}</option>
        </select>
      </label>
      {customCycle&&<label>{zh?'每隔几天刷新':'Days between resets'}
        <input type="number" required min={2} max={maxKronikResetDays}
          value={Number.isNaN(days)?'':days} onChange={e=>setConfig({...config,drawResetDays:e.target.valueAsNumber})}/>
      </label>}
      {nextReset&&<p>{zh?`按此设置，下次刷新为 ${nextReset}（马来西亚时间）。`:`Next reset with this setting is ${nextReset} (Malaysia time).`}</p>}
      <fieldset className="tickcard-tasks"><legend>{zh?'抽卡任务':'Qualifying quizzes'}</legend>
      <label><input type="checkbox" checked={config.enabled} onChange={e=>setConfig({...config,enabled:e.target.checked})}/>
        {zh?'启用 Quiz 领券与任务抽卡':'Enable Quiz tickets and activity draws'}
      </label>
      <QuizChecklist zh={zh} quizzes={config.quizzes} selected={config.quizIds} required={config.enabled}
        change={quizIds=>setConfig({...config,quizIds})}/>
      </fieldset>
      <div className="tickcard-common">
      <label>{zh?'最低得分百分比（0 为交卷即可）':'Minimum score % (0 means submit to qualify)'}
        <input type="number" required min={0} max={100} value={Number.isNaN(config.minScore)?'':config.minScore} onChange={e=>setConfig({...config,minScore:e.target.valueAsNumber})}/>
      </label>
      <label>{zh?'全站每周虚拟补习奖励总名额':'Total weekly simulated tuition rewards'}
        <input type="number" required min={0} max={100} value={Number.isNaN(config.rewardLimit)?'':config.rewardLimit} onChange={e=>setConfig({...config,rewardLimit:e.target.valueAsNumber})}/>
      </label>
      </div>
      <div className="tickcard-tiers">
      {kronikTiers.map(tier=>{
        const rule=config.tiers[tier];

        const name=tier==='free'?(zh?'免费账号':'Free accounts'):(zh?'付费账号':'Paid accounts');
        return <fieldset className="tickcard-tier-rule" key={tier}>
          <legend>{name}</legend>
          <div>
          {tier==='premium'&&<p>{zh?'包括本中心补习学生和 TickLearn 高级账号。':'Includes enrolled tuition students and TickLearn premium accounts.'}</p>}
          <label>{zh?'每人每周期抽卡上限':'Draw limit per account per cycle'}
            <input type="number" required min={1} max={100} value={Number.isNaN(rule.drawLimit)?'':rule.drawLimit}
              onChange={e=>setTier(tier,{drawLimit:e.target.valueAsNumber})}/>
          </label>
          </div>
          <OddsEditor zh={zh} weights={rule.weights} names={rarityNames} change={weights=>setTier(tier,{weights})}/>
        </fieldset>;
      })}
      </div>
      <p>{zh?'虚拟补习奖励名额每周一 00:00（马来西亚时间）刷新。':'Simulated tuition reward slots reset Monday at 00:00 (Malaysia time).'}</p>
      {messages.length>0&&<p className="tickcard-save-hint" id={formId+'-hint'}>{messages.join(' · ')}</p>}
      <RuleActions zh={zh} busy={busy} dirty={dirty} invalid={messages.length>0}
        reset={()=>{if(saved){setConfig(saved);setCustomCycle(![1,7].includes(saved.drawResetDays));setMessage('');}}}/>
    </fieldset>}
    {message&&<p role="status">{message==='saved'?(zh?'设置已保存。':'Settings saved.'):(zh?'暂时无法保存或读取设置，请刷新后重试。':'Could not load or save settings. Refresh to retry.')}</p>}
  </form>;
}
