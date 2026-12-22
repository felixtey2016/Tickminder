"use client";
import {useState} from 'react';
import type {InvoiceDetail,InvoiceSummary} from '@/lib/invoice';
import type {Candidate} from '@/lib/finance-run';
import {financeLabel as L} from './finance-layout-tools';
import type {RunProps} from './finance-run';
import {call,cash,dayMY,pageAll,reason,scopeName,type RunTask} from './finance-run-tools';

type Item=Candidate&{id:string;bill?:InvoiceSummary};
const makeKey=(c:Candidate)=>c.studentId+'@'+c.scope;
function issueText(k:string){
 if(/rate|policy|subject/.test(k))return L('费率或收费规则','Rate or policy');
 if(/attendance|teaching/.test(k))return L('考勤待核','Attendance');
 if(/replacement/.test(k))return L('补课待核','Make-up class');
 if(k==='inactive')return L('已停课','Inactive');
 if(/future/.test(k))return L('尚有未完成课程','Upcoming lessons');
 if(/source_changed/.test(k))return L('计费依据已变','Source changed');
 return L('需核对费用','Check charges');
}
type Props=RunProps&{month:string;busy:boolean;run:RunTask};
export default function BatchInvoices({create,issue,month,run,busy,openInvoice,openFees}:Props){
 const [rows,setRows]=useState<Item[]|null>(null),[manual,setManual]=useState<InvoiceSummary[]>([]);
 const [selected,setSelected]=useState<string[]>([]),[confirm,setConfirm]=useState(false);
 const [target,setTarget]=useState<'create'|'draft'|'review'>(create?'create':'draft');
 const [status,setStatus]=useState(''),[errors,setErrors]=useState<string[]>([]);
 const [q,setQ]=useState(''),[scope,setScope]=useState('');
 const [stop,setStop]=useState<AbortController|null>(null);
 const reload=async(signal:AbortSignal)=>{
   setRows(null);setSelected([]);setConfirm(false);setQ('');
   const list=await pageAll<InvoiceSummary>('/api/invoices?month='+month,signal);
   const existing=[...new Map(list.map(b=>[b.id,b])).values()];
   const candidates=create?await pageAll<Candidate>('/api/invoices?view=batch&month='+month,signal):[];
   const all=new Map<string,Item>();
   for(const c of candidates){
     const id=makeKey(c);all.set(id,{...c,id});
   }
   for(const bill of existing){
     if(!bill.billingScope||bill.billingScope==='all')continue;
     const c={student:bill.student,studentId:bill.studentId,scope:bill.billingScope,lines:bill.lessonCount,totalCents:bill.totalCents,blockers:[]};
     const id=makeKey(c);all.delete(id);
     if(bill.status==='draft')all.set(id,{...c,id,bill});
   }
   setManual(existing.filter(b=>!b.billingScope||b.billingScope==='all'||b.status!=='draft'));
   setRows([...all.values()]);
 };
 const counts=[(rows||[]).filter(x=>!x.bill&&!x.blockers.length),(rows||[]).filter(x=>x.bill),(rows||[]).filter(x=>x.blockers.length)];
 const visible=counts[target==='create'?0:target==='draft'?1:2].filter(r=>(!scope||r.scope===scope)&&r.student.toLowerCase().includes(q.trim().toLowerCase()));
 const chosen=visible.filter(c=>selected.includes(c.id));
 const total=chosen.reduce((v,r)=>v+r.totalCents,0);
 const canSelect=target==='draft'?issue:target==='create'&&create;
 const clear=()=>{setSelected([]);setConfirm(false);};
 const submit=()=>run(async signal=>{
   if(!chosen.length||!canSelect||!confirm)return;
   const control=new AbortController(),problems:string[]=[];
   let processed=0,success=0;
   setStop(control);setConfirm(false);setErrors([]);
   try{
    for(const row of chosen){
     if(control.signal.aborted)break;
     signal.throwIfAborted();
     const bill=row.bill;
     setStatus((processed+1)+' / '+chosen.length+' · '+row.student);
     try{
      if(!bill){
       await call('/api/invoices',signal,{action:'generate',studentId:row.studentId,month,billingScope:row.scope,batchTotalCents:row.totalCents,operationId:crypto.randomUUID()});
      }else{
       const {invoice,review}=await call<InvoiceDetail>('/api/invoices?id='+encodeURIComponent(bill.id),signal);
       if(invoice.status!=='draft'||invoice.revision!==bill.revision||invoice.totalCents!==bill.totalCents||invoice.month!==month||invoice.billingScope!==row.scope)
        throw Error(L('草稿已变更，请重新查看','Draft has changed'));
       if(review.blockers.length)throw Error(review.blockers.map(issueText).join(' · '));
       await call('/api/invoices',signal,{action:'issue',invoiceId:bill.id,revision:bill.revision,expectedSourceHash:invoice.sourceHash,operationId:crypto.randomUUID()});
      }
      success++;
     }catch(e){
      if(signal.aborted)throw e;
      problems.push(row.student+' · '+scopeName(row.scope)+' · '+reason(e));
      const code=(e as {status?:number}).status;
      if(!code||[401,403,429].includes(code)||code>=500)control.abort();
     }
     processed++;
    }
    setErrors(problems);
    setStatus(L('成功 ','Completed ')+success+L(' 项，待核对 ',' · Review ')+problems.length+L(' 项，未处理 ',' · Not processed ')+(chosen.length-processed));
    await reload(signal);
    if(success&&target==='create')setTarget('draft');
   }finally{setStop(null);}
 });
 return <>
  <div className="desk-tools">
   <button type="button" className="desk-primary" disabled={busy} onClick={()=>{setStatus('');setErrors([]);void run(reload);}}>{rows?L('重新核对','Refresh'):L('核对本月账单','Review month')}</button>
   <span>{L('先预览，生成草稿后单独确认正式开单。','Preview, draft and issue in separate steps.')}</span>
  </div>
  {status&&<p role="status">{status}</p>}
  {stop&&<button onClick={()=>{stop.abort();setStatus(L('完成当前一张后停止','Stopping after current invoice'));}}>{L('停止后续处理','Stop after current')}</button>}
  {!!errors.length&&<ul className="desk-alert">{errors.map((e,i)=><li key={i}>{e}</li>)}</ul>}
  {rows&&<>
   <div className="desk-tools">
    {(['create','draft','review'] as const).map((key,i)=>!create&&i!==1?null:<button key={key} disabled={busy||confirm} aria-pressed={target===key} onClick={()=>{setTarget(key);clear();}}>{[L('可生成','Ready'),L('已有草稿','Drafts'),L('需核对','Review')][i]} · {counts[i].length}</button>)}
   </div>
   <div className="desk-tools">
    <label>{L('学生','Student')}<input type="search" disabled={busy||confirm} value={q} onChange={e=>{setQ(e.target.value);clear();}}/></label>
    <label>{L('计费类型','Type')}<select value={scope} disabled={busy||confirm} onChange={e=>{setScope(e.target.value);clear();}}>
     <option value="">{L('全部','All')}</option><option value="monthly">{scopeName('monthly')}</option><option value="hourly">{scopeName('hourly')}</option>
    </select></label>
    {canSelect&&visible.length>0&&<button disabled={busy||confirm} onClick={()=>setSelected(visible.length===chosen.length?[]:visible.map(c=>c.id))}>{visible.length===chosen.length?L('取消全选','Clear'):L('全选当前结果','Select visible')}</button>}
   </div>
   {target==='draft'&&<p>{L('按当前草稿金额开单。请先打开查看，确认折扣、到期日及计费内容。资料已变化的账单会被跳过。','Review discounts, due dates and charges before issuing. Changed drafts are skipped.')}</p>}
   <div className="desk-items">
    {visible.length===0&&<p>{L('当前分类没有账单。','No entries in this category.')}</p>}
    {visible.map(r=><div className="desk-row" key={r.id}>
     <label className="desk-check">{canSelect&&<input type="checkbox" disabled={busy||confirm} checked={selected.includes(r.id)} onChange={e=>setSelected(e.target.checked?[...selected,r.id]:selected.filter(k=>k!==r.id))}/>}
      <span>{r.student}<small>{scopeName(r.scope)} · {r.bill?L('到期 ','Due ')+r.bill.dueDate:r.blockers.length?[...new Set(r.blockers.map(issueText))].join(' · '):L('计费项目 ','Items ')+r.lines}</small></span>
     </label><b>{r.blockers.length?'—':cash(r.totalCents)}</b>
     {r.bill&&<button type="button" disabled={busy} onClick={()=>openInvoice(r.bill!.id)}>{L('查看草稿','Review')}</button>}
    </div>)}
   </div>
   {target==='review'&&<button disabled={busy} onClick={openFees}>{L('去学生学费核对','Check student fees')}</button>}
   {chosen.length>0&&<div className="desk-confirm">
     <strong>{month} · {chosen.length}{L(' 张',' invoices')} · {cash(total)}</strong>
     {confirm?<><p>{target==='draft'?L('正式开单将锁定关联计费资料。请核对下面的学生和金额。','Issuing locks the related billing records. Review the list below.'):L('仅生成草稿，不会开正式账单。','Drafts only. No invoice will be issued.')}</p>
     <ul>{chosen.map(r=><li key={r.id}>{r.student} · {scopeName(r.scope)} · {cash(r.totalCents)}{r.bill&&r.bill.dueDate<dayMY()?' · '+L('已过到期日','Past due date'):''}</li>)}</ul>
     <button onClick={()=>setConfirm(false)}>{L('返回','Back')}</button>
     <button className="desk-primary" onClick={submit}>{target==='draft'?L('确认正式开单','Confirm issue'):L('确认生成草稿','Confirm drafts')}</button></>:<button className="desk-primary" disabled={busy} onClick={()=>setConfirm(true)}>{target==='draft'?L('复核正式开单','Review before issuing'):L('预览草稿清单','Preview drafts')}</button>}
   </div>}
   <details><summary>{L('已开单或历史综合单，已排除','Issued or legacy invoices excluded')} · {manual.length}</summary>
    {manual.map(r=><button disabled={busy} key={r.id} onClick={()=>openInvoice(r.id)}>{r.student} · {r.number||scopeName(r.billingScope||'all')}</button>)}
   </details>
  </>}
 </>;
}
