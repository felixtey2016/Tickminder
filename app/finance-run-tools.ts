import {groupFetch} from '@/lib/group-client';
import {readApiJson} from '@/lib/action-feedback';
import {financeLabel as L} from './finance-layout-tools';
import {malaysiaDate} from '@/lib/billing';
import type {Receivable} from '@/lib/finance-run';
export const dayMY=()=>malaysiaDate(new Date().toISOString());
export const cash=(cents:number)=>'RM '+(cents/100).toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2});
export const scopeName=(scope:string)=>scope==='monthly'?L('月费','Monthly'):scope==='hourly'?L('小时结算','Hourly'):L('历史综合','Legacy');
export const reason=(e:unknown)=>e instanceof Error&&e.name!=='TypeError'?e.message:L('连接中断，请重新核对结果。','Connection interrupted. Refresh before retrying.');
export async function call<T>(url:string,signal:AbortSignal,body?:unknown):Promise<T>{
  const r=await groupFetch(url,{cache:'no-store',signal,...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await readApiJson<T&{error?:string}>(r);
  if(!r.ok)throw Object.assign(Error(data.error||L('无法完成操作','Unable to complete the operation')),{status:r.status});
  return data;
}
export async function pageAll<T>(url:string,signal:AbortSignal){
  const all:T[]=[];
  for(let page=1;page<=250;page++){
    signal.throwIfAborted();
    const r=await call<{items:T[];more?:boolean;pages?:number}>(url+'&page='+page,signal);
    all.push(...r.items);
    if(!(r.more??(page<(r.pages||1))))return all;
  }
  throw Error(L('记录太多，请缩短月份范围。','Select a shorter period.'));
}
export async function listDue(from:string,to:string,signal:AbortSignal){
  const rows=await pageAll<Receivable>('/api/invoice-finance?view=collections&from='+from+'&to='+to,signal);
  return [...new Map(rows.map(r=>[r.id,r])).values()];
}
export type RunTask=(task:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;
export function saveSheet(name:string,rows:string[][]){
 const escape=(v:string)=>'"'+(/^[=+@\-\t\r]/.test(v)?"'":"")+v.replaceAll('"','""')+'"';
 const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(escape).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
}
