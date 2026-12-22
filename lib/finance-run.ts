import {normaliseTrace} from './collection-reference';

export type BankRow={reference:string;date:string;amount:number;memo:string};
export type Receivable={id:string;number:string;studentId:string;student:string;month:string;
  scope:'monthly'|'hourly'|'all';dueDate:string;remaining:number;revision:number};
export type Candidate={studentId:string;student:string;scope:'monthly'|'hourly';totalCents:number;lines:number;blockers:string[]};

export function moneyInput(value:string){
  const cleaned=value.trim().replace(/^RM\s*/i,'');
  if(!/^(?:\d{1,7}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(cleaned))return -1;
  const [rm,cents='']=cleaned.replaceAll(',','').split('.');
  const amount=Number(rm)*100+Number(cents.padEnd(2,'0'));
  return amount>100000000?-1:amount;
}

function bankDay(input:string){
  const parts=input.match(/^(\d{2})\/(\d{2})\/(20\d\d)$/);
  const day=parts?parts[3]+'-'+parts[2]+'-'+parts[1]:input;
  const n=Date.parse(day);
  return /^20\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===day?day:'';
}

/** Local-only. Strict input: no guesses for ambiguous amounts, debit signs or duplicate traces. */
export function readBankCsv(input:string):BankRow[]{
  if(input.length>512000)throw Error('size');
  const rows:string[][]=[];let quote=false,cell='',row:string[]=[],closed=false;
  const src=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n';
  for(let i=0;i<src.length;i++){
    const ch=src[i];
    if(quote){
      if(ch!=='"')cell+=ch;
      else if(src[i+1]==='"'){cell+='"';i++;}
      else {quote=false;closed=true;}
    }else if(ch===','||ch==='\n'){
      row.push(cell.trim());cell='';closed=false;
      if(ch==='\n'){if(row.some(Boolean))rows.push(row);row=[];}
    }else if(ch==='"'&&!cell&&!closed)quote=true;
    else if(ch==='"'||closed)throw Error('quote');
    else cell+=ch;
  }
  if(quote||rows.length<2||rows.length>201)throw Error('size');
  const headers=rows.shift()!.map(s=>s.toLowerCase().replace(/[\s_-]/g,''));
  function index(...keys:string[]){
    const match=headers.flatMap((s,i)=>keys.includes(s)?[i]:[]);
    if(match.length>1)throw Error('columns');
    return match[0]??-1;
  }
  const date=index('date','transactiondate','valuedate','日期','交易日期','到账日期');
  const ref=index('reference','transactionid','ref','referenceno','流水号','参考号','银行参考号');
  const amount=index('amount','credit','amount(rm)','credit(rm)','金额','到账金额','收入');
  const memo=index('memo','description','details','备注','摘要');
  if(Math.min(date,ref,amount)<0)throw Error('columns');
  const seen=new Set<string>();
  return rows.map((r,i)=>{
    const day=bankDay(r[date]||''),trace=normaliseTrace(r[ref]||''),cents=moneyInput(r[amount]||'');
    if(r.length!==headers.length||!day||!validTrace(trace)||cents<=0||seen.has(trace))throw Error(String(i+2));
    seen.add(trace);
    return {date:day,reference:trace,amount:cents,memo:(r[memo]||'').slice(0,180)};
  });
}
export function validTrace(trace:string){return /^[A-Z0-9][A-Z0-9._:/-]{2,99}$/.test(trace);}
export function ageDays(today:string,due:string){return Math.round((Date.parse(today)-Date.parse(due))/86400000);}
export function suggestBank(row:BankRow,bills:Receivable[]){
  const memo=row.memo.toLowerCase(),open=bills.filter(x=>x.scope==='monthly');
  const numbered=open.filter(x=>x.number&&memo.includes(x.number.toLowerCase()));
  if(numbered.length)return numbered;
  const named=open.filter(x=>x.student.length>1&&memo.includes(x.student.toLowerCase()));
  return named.length?named:open.filter(x=>x.remaining===row.amount);
}
