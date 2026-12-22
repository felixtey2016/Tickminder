"use client";
import {useState} from 'react';
import {financeLabel as L} from './finance-layout-tools';
import {moneyInput,readBankCsv,suggestBank,validTrace,type BankRow,type Receivable} from '@/lib/finance-run';
import {normaliseTrace} from '@/lib/collection-reference';
import {call,cash,dayMY,listDue,saveSheet,type RunTask} from './finance-run-tools';
import Followup from './finance-run-followup';

type Props={month:string;record:boolean;mode:string;busy:boolean;run:RunTask;openInvoice:(id:string)=>void;onDirty:(flag:boolean)=>void};
const template=['Date','Reference','Amount','Memo'];
const blank=()=>({date:dayMY(),reference:'',memo:'',value:'',method:'bank_transfer'});
const sum=(values:number[])=>values.reduce((n,x)=>n+x,0);
export default function CashDesk({month,record,mode,busy,run,openInvoice,onDirty}:Props){
 const start=new Date(month+'-01T00:00:00Z');start.setUTCMonth(start.getUTCMonth()-2);
 const [from,setFrom]=useState(start.toISOString().slice(0,7));
 const [rows,setRows]=useState<Receivable[]|null>(null),[version,setVersion]=useState(0);
 const [bank,setBank]=useState<BankRow[]>([]),[posted,setPosted]=useState<Record<string,number>>({});
 const [entry,setEntry]=useState(blank),[draft,setDraft]=useState<Record<string,string>>({});
 const [confirm,setConfirm]=useState(false),[query,setQuery]=useState(''),[result,setResult]=useState('');
 const trace=normaliseTrace(entry.reference),total=moneyInput(entry.value);
 const refresh=async(signal:AbortSignal)=>{
   const items=await listDue(from,month,signal);setRows(items);return items;
 };
 const reset=()=>{setDraft({});setConfirm(false);setEntry(blank());setQuery('');};
 const reload=()=>run(async signal=>{reset();setRows(null);setVersion(v=>v+1);await refresh(signal);onDirty(bank.some(b=>!posted[b.reference]));});
 const importBank=(file:File)=>run(async signal=>{
   if(file.size>512000)throw Error(L('请拆成小于 500 KB 的 CSV 文件','Split the CSV into files under 500 KB'));
   let data:BankRow[];
   try{data=readBankCsv(await file.text());}catch(e){
     const row=e instanceof Error&&/^\d+$/.test(e.message)?e.message:'';
     throw Error(row?L('请检查日期、正数金额或重复流水号。行号 ','Check date, credit or duplicate reference on row ')+row:L('请按模板上传 1 至 200 笔入账记录。','Use the template for 1–200 incoming transactions.'));
   }
   const {matches}=await call<{matches:{trace:string;amount:number}[]}>('/api/invoice-finance',signal,{action:'checkBankReferences',references:data.map(x=>x.reference)});
   reset();setBank(data);setResult('');setPosted(Object.fromEntries(matches.map(m=>[m.trace,m.amount])));
   onDirty(data.some(r=>!matches.some(m=>m.trace===r.reference&&m.amount===r.amount)));
 });
 const pending=bank.filter(x=>posted[x.reference]!==x.amount);
 const selected=(rows||[]).filter(b=>b.id in draft);
 const applied=sum(selected.map(b=>Math.max(0,moneyInput(draft[b.id]))));
 const remaining=total-applied;
 const monthly=(rows||[]).filter(b=>b.scope==='monthly');
 const hints=entry.memo||total>0?suggestBank({date:entry.date,reference:trace,amount:total,memo:entry.memo},monthly):[];
 const visible=monthly.filter(b=>(b.student+' '+b.number).toLowerCase().includes(query.trim().toLowerCase()));
 const imported=bank.find(x=>x.reference===trace);
 const valid=selected.length>0&&selected.length<=5&&validTrace(trace)&&!posted[trace]&&total>0&&remaining===0&&entry.date&&entry.date<=dayMY()&&
   (!imported||imported.amount===total&&imported.date===entry.date)&&selected.every(b=>moneyInput(draft[b.id])>0&&moneyInput(draft[b.id])<=b.remaining);
 const update=(key:string,value:string)=>{setEntry({...entry,[key]:value});onDirty(true);setConfirm(false);setResult('');};
 const choose=(b:Receivable)=>{
   if(b.id in draft){const d={...draft};delete d[b.id];setDraft(d);}
   else setDraft({...draft,[b.id]:(Math.min(b.remaining,Math.max(0,remaining))/100).toFixed(2)});
   setConfirm(false);onDirty(true);
 };
 const submit=()=>run(async signal=>{
   if(!valid||!confirm)return;
   setConfirm(false);
   const body={action:'allocateTransfer',amountCents:total,reference:trace,paidAt:entry.date,method:entry.method,confirmed:true,
    allocations:selected.map(b=>({invoiceId:b.id,revision:b.revision,amountCents:moneyInput(draft[b.id])}))};
   const saved=await call<{ok:boolean;receipts:{receiptId:string}[]}>('/api/invoice-finance',signal,body);
   if(!saved.ok||saved.receipts.length!==selected.length)throw Error(L('请先查看收款记录再核对。','Check saved receipts before continuing.'));
   setResult(trace+' · '+cash(total)+L(' 已核对，收据 ',' posted. Receipts ')+saved.receipts.length+L(' 张。可在「账单与收据」查看。',' · See Invoices & receipts.'));
   setPosted({...posted,[trace]:total});reset();setRows(null);onDirty(pending.some(b=>b.reference!==trace));
   await refresh(signal);
 });
 const choice=(b:Receivable)=><button type="button" key={b.id} disabled={busy||confirm||selected.length>=5} onClick={()=>choose(b)}>{b.student} · {b.number} · {cash(b.remaining)}</button>;
 return <>
  <div className="desk-tools">
   <label>{L('起始收费月','From service month')}<input type="month" max={month} disabled={busy||confirm} value={from} onChange={e=>{setFrom(e.target.value);setRows(null);setDraft({});}}/></label>
   <span>{L('至 ','through ')}{month}</span>
   <button disabled={busy||confirm||!from||from>month} className="desk-primary" onClick={reload}>{rows?L('重新核对余额','Reload balances'):L('读取待缴账单','Load balances')}</button>
  </div>
  {result&&<p role="status" className="desk-confirm">{result}</p>}
  {rows&&<div hidden={mode!=='followup'}><Followup key={version} rows={rows} busy={busy} run={run} refresh={refresh} openInvoice={openInvoice}/></div>}
  {rows&&record&&mode==='payments'&&<>
   <p>{L('支持同一笔转账分给 1 至 5 张月费账单。小时课请用预收余额结算。','Apply a transfer to 1–5 monthly invoices. Use prepayment balances for hourly fees.')}</p>
   <details className="desk-import" open={bank.length?true:undefined}><summary>{L('导入银行 CSV 核对','Reconcile bank CSV')}</summary>
    <p>{L('只导入到账记录，每批最多 200 笔。日期用 YYYY-MM-DD，金额单位 RM。文件留在本机，核对时只发送参考号。未入账清单离开页面后清空。','Up to 200 credits. Use YYYY-MM-DD and RM. Only references are sent for matching. Unposted rows are cleared on exit.')}</p>
    <div className="desk-tools">
     <button onClick={()=>saveSheet('TickMinder-Bank',[template])}>{L('下载模板','Template')}</button>
     <label>{L('选择 CSV 文件','Select CSV')}<input type="file" accept=".csv,text/csv" disabled={busy||confirm} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f&&(!pending.length||window.confirm(L('替换当前核对清单？','Replace current list?'))))void importBank(f);}}/></label>
    </div>
    {bank.length>0&&<>
     <p>{L('总入账流水 ','Bank credits ')}{cash(sum(bank.map(b=>b.amount)))} · {L('待核对 ','To check ')}{pending.length} · {cash(sum(pending.map(b=>b.amount)))}</p>
     <div className="desk-items">{bank.map(b=><div key={b.reference} className="desk-row">
      <span>{b.date} · {b.reference}<small>{b.memo}</small></span><b>{cash(b.amount)}</b>
      {posted[b.reference]?<span>{posted[b.reference]===b.amount?L('已有记录','Recorded'):L('同号金额不符','Amount conflict')}</span>:<button disabled={busy||confirm} onClick={()=>{reset();setEntry({...blank(),...b,value:(b.amount/100).toFixed(2)});setResult('');}}>{L('核对分账','Match')}</button>}
     </div>)}</div>
     {!!pending.length&&<button onClick={()=>saveSheet('TickMinder-Pending-'+dayMY(),[template,...pending.map(b=>[b.date,b.reference,(b.amount/100).toFixed(2),b.memo])])}>{L('导出未核对流水','Export pending')}</button>}
    </>}
   </details>
   <fieldset disabled={busy||confirm}><legend>{L('实际到账','Payment received')}</legend>
    <div className="desk-fields">
     <label>{L('银行流水号','Reference')}<input value={entry.reference} maxLength={100} onChange={e=>update('reference',e.target.value)}/></label>
     <label>{L('到账金额 RM','Amount RM')}<input value={entry.value} inputMode="decimal" placeholder="0.00" onChange={e=>update('value',e.target.value)}/></label>
     <label>{L('到账日期','Date')}<input type="date" max={dayMY()} value={entry.date} onChange={e=>update('date',e.target.value)}/></label>
     <label>{L('收款方式','Method')}<select value={entry.method} onChange={e=>update('method',e.target.value)}><option value="bank_transfer">{L('银行转账','Transfer')}</option><option value="duitnow">DuitNow</option><option value="tng">Touch ’n Go</option></select></label>
    </div>
    {entry.memo&&<p>{entry.memo}</p>}
    {trace&&!validTrace(trace)&&<p>{L('流水号至少 3 位，使用字母、数字或 . _ : / -','Use at least 3 characters from A–Z, 0–9 or . _ : / -')}</p>}
    {posted[trace]>0&&<p className="desk-alert">{L('该流水号已有收款记录。','Already recorded.')}</p>}
    {imported&&(imported.amount!==total||imported.date!==entry.date)&&<p className="desk-alert">{L('与导入的金额或日期不符。','Amount or date differs from the imported row.')}</p>}
    {!!hints.length&&<><h3>{L('可能匹配，请人工确认','Suggested matches · verify first')}</h3><div className="desk-tools">{hints.filter(x=>!(x.id in draft)).slice(0,5).map(choice)}</div></>}
    <label>{L('查找学生或账单编号','Find student or invoice')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <div className="desk-items desk-picker">{visible.filter(x=>!(x.id in draft)).map(choice)}{!visible.length&&<p>{L('未找到待缴月费账单。','No monthly invoices found.')}</p>}</div>
   </fieldset>
   {selected.map(b=><div key={b.id} className="desk-row">
    <span>{b.student} · {b.number}<small>{L('待缴 ','Due ')}{cash(b.remaining)} · {L('余欠 ','After ')}{moneyInput(draft[b.id])>=0&&moneyInput(draft[b.id])<=b.remaining?cash(b.remaining-moneyInput(draft[b.id])):L('请核对金额','Check amount')}</small></span>
    <label>{L('分配 RM','Apply RM')}<input disabled={busy||confirm} value={draft[b.id]} inputMode="decimal" onChange={e=>setDraft({...draft,[b.id]:e.target.value})}/></label>
    <button disabled={busy||confirm} onClick={()=>choose(b)}>{L('移除','Remove')}</button>
   </div>)}
   <div className="desk-confirm">
    <strong>{L('已分配 ','Applied ')}{cash(applied)} · {remaining<0?L('超出 ','Excess '):L('未分配 ','Unassigned ')}{total<0?'—':cash(Math.abs(remaining))}</strong>
    <p>{L('请核实付款人及每位学生的金额。差额未核清前整笔暂不入账。','Verify payer and allocations. No posting until the entire credit is matched.')}</p>
    {confirm?<><p>{trace} · {entry.date} · {cash(total)} · {L('确认已在银行查到这笔款？提交后会分别生成收据。','Verified with the bank? One receipt per invoice will be created.')}</p>
    <button onClick={()=>setConfirm(false)}>{L('返回','Back')}</button><button className="desk-primary" disabled={busy||!valid} onClick={submit}>{L('确认到账并分账','Confirm and post')}</button></>:<>
    <button disabled={busy} onClick={()=>{reset();onDirty(!!pending.length);}}>{L('清空本笔','Reset entry')}</button>
    <button disabled={busy||!valid} onClick={()=>setConfirm(true)} className="desk-primary">{L('复核分配','Review allocation')}</button></>}
   </div>
  </>}
 </>;
}
