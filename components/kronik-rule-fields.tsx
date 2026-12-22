'use client';

import {useId,useState} from 'react';
import {Button} from '@/components/ui/button';

export function oddsFeedback(weights: number[], zh: boolean) {
  // The API stores hundredths of a percent. Sum in that unit to avoid rounding drift.
  if (weights.some(value=>!Number.isInteger(value)||value<0||value>10000)) {
    return {valid:false, text:zh?'每项概率须填写 0 到 100 之间的数值。':'Enter a percentage from 0 to 100 for each rarity.'};
  }
  const total=weights.reduce((sum,value)=>sum+value,0);
  const difference=Math.abs(10000-total)/100;
  const label=zh?`合计 ${total/100}%`:`Total ${total/100}%`;
  if(total===10000)return {valid:true,text:label};
  const hint=total<10000
    ? (zh?`还差 ${difference}%`:`add ${difference}%`)
    : (zh?`超出 ${difference}%`:`reduce by ${difference}%`);
  return {valid:false,text:label+' · '+hint};
}

export function QuizChecklist({zh,quizzes,selected,change,required}:{
  zh:boolean; quizzes:{id:string;title:string}[]; selected:string[]; change:(ids:string[])=>void; required:boolean;
}) {
  const [query,setQuery]=useState('');
  const [onlySelected,setOnlySelected]=useState(false);
  const text=query.trim().toLowerCase();
  const choices=quizzes.filter(q=>(!onlySelected||selected.includes(q.id))&&q.title.toLowerCase().includes(text));
  const invalid=required&&!selected.length||selected.length>30;
  return <>
    <label>{zh?'搜索指定 Quiz':'Find qualifying quizzes'}
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.preventDefault();}}/>
    </label>
    <div className="tickcard-selection">
      <p role="status">{zh?'已选测验':'Selected quizzes'} · {selected.length} / 30</p>
      <label><input type="checkbox" checked={onlySelected} onChange={e=>setOnlySelected(e.target.checked)}/>
        {zh?'只看已选':'Selected only'}</label>
    </div>
    {invalid&&<p role="status" className="tickcard-save-hint">{selected.length
      ? (zh?'最多选择 30 份测验。':'Select up to 30 quizzes.')
      : (zh?'启用时至少选择一份测验。':'Select a quiz to enable the activity.')}</p>}
    <div className="tickgame-kronik-quizzes">
      {!choices.length&&<p>{zh?'没有符合条件的测验。':'No matching quizzes.'}</p>}
      {choices.map(q=><label key={q.id}>
        <input type="checkbox" checked={selected.includes(q.id)}
          onChange={e=>change(e.target.checked?[...selected,q.id]:selected.filter(id=>id!==q.id))}/>{q.title}
      </label>)}
    </div>
  </>;
}

export function OddsEditor({zh,weights,names,change}:{
  zh:boolean; weights:number[]; names:readonly string[]; change:(weights:number[])=>void;
}) {
  const id=useId();
  const result=oddsFeedback(weights,zh);
  return <>
    <div className="tickgame-kronik-odds">
      {names.map((name,i)=>{
        const value=weights[i];
        const invalid=!Number.isInteger(value)||value<0||value>10000;
        return <label key={name}>{name} %
          <input type="number" inputMode="decimal" required min={0} max={100} step={0.01}
            aria-describedby={id} aria-invalid={invalid||undefined} value={Number.isFinite(value)?value/100:''}
            onChange={e=>change(weights.map((weight,index)=>index===i?Math.round(e.target.valueAsNumber*100):weight))}/>
        </label>;
      })}
    </div>
    <p id={id} className="tickcard-total" data-valid={result.valid} role="status" aria-atomic="true">{result.text}</p>
  </>;
}

export function RuleActions({busy,dirty,zh,invalid,reset}:{
  busy:boolean; dirty:boolean; zh:boolean; invalid:boolean; reset:()=>void;
}) {
  const hintId=useId();
  return <div className="tickcard-rule-end">
    <span role="status" id={hintId}>{dirty?(zh?'尚未保存':'Unsaved changes'):(zh?'与已保存设置一致':'No unsaved changes')}</span>
    {dirty&&<div className="tickcard-rule-actions">
      {invalid&&<Button type="button" variant="link" onClick={event=>{
        const form=event.currentTarget.form;
        const first=form?.querySelector<HTMLElement>('input:invalid, select:invalid, input[aria-invalid=true]') ?? form?.querySelector<HTMLElement>('input:invalid, select:invalid, input[aria-invalid=true], .tickcard-tasks:has(.tickcard-save-hint) input[type=search], .tickcard-tier-rule:has(.tickcard-total[data-valid=false]) .tickgame-kronik-odds input');
        first?.focus();
      }}>{zh?'查看问题':'Review issues'}</Button>}
      <Button type="button" variant="outline" disabled={busy} onClick={reset}>{zh?'还原修改':'Revert changes'}</Button>
      <Button type="submit" aria-describedby={hintId} loading={busy} disabled={invalid||busy}>{zh?'保存设置':'Save settings'}</Button>
    </div>}
  </div>;
}
