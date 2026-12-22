"use client";
import {useState} from 'react';
import {financeLabel as L} from './finance-layout-tools';
import {ageDays,type Receivable} from '@/lib/finance-run';
import {cash,dayMY,scopeName,saveSheet,type RunTask} from './finance-run-tools';

type Props={rows:Receivable[];busy:boolean;run:RunTask;refresh:(signal:AbortSignal)=>Promise<Receivable[]>;openInvoice:(id:string)=>void};
export default function Followup({rows,busy,run,refresh,openInvoice}:Props){
 const [filter,setFilter]=useState('late'),[held,setHeld]=useState<string[]>([]),[query,setQuery]=useState('');
 const [preview,setPreview]=useState<{text:string;studentId:string;copy:boolean}|null>(null);
 const today=dayMY();
 const age=(b:Receivable)=>ageDays(today,b.dueDate);
 const filters=[
  ['late',L('全部逾期','Overdue')],['soon',L('两天内到期','Due in 2 days')],['week',L('逾期 1–7 天','1–7 days late')],['month',L('逾期 8–30 天','8–30 days late')],['long',L('逾期 31 天以上','31+ days late')],['all',L('全部待缴','All outstanding')],['hold',L('本次暂缓','Paused here')]
 ];
 const filterRow=(r:Receivable)=>{
  const d=age(r);
  if(held.includes(r.id))return filter==='hold';
  return filter==='all'||(filter==='late'&&d>0)||(filter==='soon'&&d>=-2&&d<=0)||(filter==='week'&&d>0&&d<=7)||(filter==='month'&&d>=8&&d<=30)||(filter==='long'&&d>30);
 };
 const visible=rows.filter(r=>filterRow(r)&&(r.student+' '+r.number).toLowerCase().includes(query.trim().toLowerCase()));
 const sum=(list:Receivable[])=>list.reduce((s,b)=>s+b.remaining,0);
 const generate=(item:Receivable)=>run(async signal=>{
  setPreview(null);
  const fresh=await refresh(signal);
  const list=fresh.filter(b=>b.studentId===item.studentId&&filterRow(b)&&age(b)>=-2);
  if(!list.length)throw Error(L('无可提醒账单，请核对最新余额。','No reminder needed. Check updated balances.'));
  const lines=list.map(b=>b.month+' · '+b.number+' · '+cash(b.remaining)+' · '+L('到期日 ','Due ')+b.dueDate);
  setPreview({studentId:item.studentId,copy:false,text:[L('您好，以下是','Hello, outstanding fees for ')+item.student+L(' 的待缴学费。','.'),...lines,L('合计 ','Total ')+cash(sum(list)),L('如已转账，请告知付款日期和参考号，以便我们核对。谢谢！','If already paid, please share the date and reference so we can check. Thank you!')].join('\n')});
 });
 return <>
  <div className="desk-tools">
   <label>{L('跟进范围','Status')}<select value={filter} onChange={e=>{setFilter(e.target.value);setPreview(null);}}>{filters.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
   <label>{L('学生或单号','Student or invoice')}<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setPreview(null);}}/></label>
  </div>
  <p><b>{visible.length}{L(' 张待缴',' due')} · {cash(sum(visible))}</b>　{L('按到期日排序。已转账待核实、延期或有争议的账单，请先暂缓本次提醒。','Sorted by due date. Pause disputed or pending transfers before preparing a reminder.')}</p>
  {!!held.length&&<button onClick={()=>saveSheet('paused-'+today,[['Invoice','Due','Balance (RM)'],...rows.filter(b=>held.includes(b.id)).map(b=>[b.number,b.dueDate,(b.remaining/100).toFixed(2)])])}>{L('下载本次暂缓清单','Download paused items')}</button>}
  {preview&&<div className="desk-confirm">
   <b>{L('提醒预览 · 仅此学生','Reminder preview · One student')}</b>
   <p>{L('已重查余额。请核实收件人对该学生有财务查看权，确认后再自行发送。','Balances refreshed. Confirm the recipient has financial access to this student before sharing.')}</p>
   <textarea readOnly value={preview.text} rows={6} aria-label={L('提醒内容','Reminder text')}/>
   <button onClick={()=>setPreview(null)}>{L('关闭','Close')}</button>
   <button disabled={busy} className="desk-primary" onClick={()=>void run(async()=>{await navigator.clipboard.writeText(preview.text);setPreview({...preview,copy:true});})}>{preview.copy?L('已复制，未发送','Copied, not sent'):L('已核对，复制文案','Verified, copy text')}</button>
  </div>}
  <div className="desk-items">
   {visible.map(b=><div key={b.id} className="desk-row"><div><strong>{b.student} · {b.number}</strong>
    <small>{b.month} · {scopeName(b.scope)} · {b.dueDate} · {age(b)>0?L('逾期 ','Late ')+age(b)+L(' 天',' days'):L('未逾期','Not overdue')}</small></div>
    <b>{cash(b.remaining)}</b>
    <div className="desk-tools"><button disabled={busy} onClick={()=>openInvoice(b.id)}>{L('查看','View')}</button>
    <button disabled={busy} onClick={()=>{setHeld(held.includes(b.id)?held.filter(x=>x!==b.id):[...held,b.id]);setPreview(null);}}>{filter==='hold'?L('恢复','Resume'):L('本次暂缓','Pause')}</button>
    {filter!=='hold'&&age(b)>=-2&&<button disabled={busy} onClick={()=>generate(b)}>{L('预览提醒','Preview')}</button>}</div>
   </div>)}
  </div>
  <p>{L('同一学生在所选状态内合并提醒。不会自动合并兄弟姐妹。暂缓仅在本次页面有效。','Only selected balances for one student appear together. Pauses last until you leave this page.')}</p>
 </>;
}
