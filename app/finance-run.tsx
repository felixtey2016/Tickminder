"use client";
import {useEffect,useRef,useState} from 'react';
import {financeLabel as L} from './finance-layout-tools';
import {dayMY,reason,type RunTask} from './finance-run-tools';
import BatchInvoices from './finance-run-invoices';
import CashDesk from './finance-run-cash';
import './finance-run.css';

export type RunProps={create:boolean;issue:boolean;viewPayments:boolean;record:boolean;openInvoice:(id:string)=>void;openFees:()=>void};
export default function FinanceRun(props:RunProps){
 const {create,issue,viewPayments,record}=props;
 const [mode,setMode]=useState<'batch'|'payments'|'followup'>(create||issue?'batch':record?'payments':'followup');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[month,setMonth]=useState(dayMY().slice(0,7));
 const [dirty,setDirty]=useState(false);
 const current=useRef<AbortController|null>(null);
 useEffect(()=>()=>{current.current?.abort();current.current=null;},[]);
 useEffect(()=>{
   if(!busy&&!dirty)return;
   const nav=(e:Event)=>{
     if(current.current||!window.confirm(L('离开会清空本页的核对清单，已入账数据不受影响。确定离开？','Leave and clear the local review list? Saved payments are unchanged.')))e.preventDefault();
   };
   const unload=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
   window.addEventListener('tickminder-navigate',nav);window.addEventListener('beforeunload',unload);
   return ()=>{window.removeEventListener('tickminder-navigate',nav);window.removeEventListener('beforeunload',unload);};
 },[busy,dirty]);
 const run:RunTask=async task=>{
   if(current.current)return;
   const ctrl=new AbortController();current.current=ctrl;setBusy(true);setError('');
   try{await task(ctrl.signal);}catch(e){if(!ctrl.signal.aborted)setError(reason(e));}
   finally{if(current.current===ctrl){current.current=null;setBusy(false);}}
 };
 const choose=(value:typeof mode)=>{if(!current.current){setMode(value);setError('');}};
 return <section className="money-desk" aria-labelledby="desk-title">
  <header><div><h2 id="desk-title">{L('开单与收款','Billing desk')}</h2>
  <p>{L('核对后再入账。这里不会自动扣款或发送消息。','Review before posting. No automatic charges or messages.')}</p></div>
  <label>{L('收费月份','Billing month')}<input type="month" value={month} disabled={busy} onChange={e=>{
    if(/^20\d\d-\d\d$/.test(e.target.value)&&(!dirty||window.confirm(L('切换月份将清空未完成的核对清单。是否继续？','Changing month clears the current review list. Continue?')))){setMonth(e.target.value);setDirty(false);setError('');}
  }}/></label></header>
  <div className="desk-tabs" role="group" aria-label={L('财务操作','Actions')}>
   {(create||issue)&&<button type="button" disabled={busy} aria-pressed={mode==='batch'} onClick={()=>choose('batch')}>{L('批量开单','Batch invoices')}</button>}
   {record&&<button type="button" disabled={busy} aria-pressed={mode==='payments'} onClick={()=>choose('payments')}>{L('转账与分账','Bank matching')}</button>}
   {viewPayments&&<button type="button" disabled={busy} aria-pressed={mode==='followup'} onClick={()=>choose('followup')}>{L('欠费跟进','Outstanding')}</button>}
  </div>
  {error&&<p role="alert" className="desk-alert">{error}</p>}
  {busy&&<p role="status">{L('正在核对，请勿关闭或重复提交…','Checking records. Please keep this page open…')}</p>}
  {(create||issue)&&<div hidden={mode!=='batch'}><BatchInvoices key={month} {...props} busy={busy} run={run} month={month}/></div>}
  {viewPayments&&<div hidden={mode==='batch'}><CashDesk key={month} month={month} record={record} mode={mode} busy={busy} run={run} openInvoice={props.openInvoice} onDirty={setDirty}/></div>}
 </section>;
}
