'use client';
import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {QuizMath} from '@/components/quiz-math';
import {groupFetch} from '@/lib/group-client';
import {readApiJson} from '@/lib/action-feedback';
import {t} from '@/lib/i18n';
import {quizReadText} from '@/lib/quiz';
import type {QuizComposeQuestions,QuizComposeSelection} from '@/lib/quiz-compose-types';
import './quiz-compose.css';

type Source={id:string;title:string;subject:string;exam:string;questionCount:number};
type Selection=QuizComposeSelection&{title:string};
async function api<T>(url:string,init?:RequestInit){const response=await groupFetch(url,init),data=await readApiJson<T&{error?:string}>(response);if(!response.ok)throw Error(data.error||'quiz.unavailable');return data;}
function code(error:unknown){return error instanceof Error&&error.message.startsWith('quiz.')?error.message:'quiz.network';}
export default function QuizComposeDialog({onClose,onCreated,presentation='dialog'}:{onClose:()=>void;onCreated:(id:string)=>void;presentation?:'dialog'|'page'}){
 const isPage=presentation==='page',Title=isPage?'h1':DialogTitle,Description=isPage?'p':DialogDescription;
 const [title,setTitle]=useState(''),[bank,setBank]=useState(true),[search,setSearch]=useState(''),[query,setQuery]=useState('');
 const [sources,setSources]=useState<Source[]>([]),[sourceMore,setSourceMore]=useState(false),[sourceId,setSourceId]=useState(''),[loading,setLoading]=useState(false),[questionsLoading,setQuestionsLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [page,setPage]=useState<QuizComposeQuestions|null>(null),[selections,setSelections]=useState<Selection[]>([]),[discard,setDiscard]=useState(false);
 const listEpoch=useRef(0),questionEpoch=useRef(0),lock=useRef(false),operation=useRef<{stamp:string;id:string;operationId:string}|null>(null);
 const total=selections.reduce((sum,s)=>sum+s.questionIds.length,0),current=selections.find(s=>s.quizId===sourceId),selected=new Set(current?.questionIds||[]);
 useEffect(()=>{
  if(!isPage||(!busy&&!total&&!title.trim()))return;
  const prevent=(event:Event)=>{event.preventDefault();if(!busy)setDiscard(true);};
  const unload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('tickminder-navigate',prevent);
  window.addEventListener('beforeunload',unload);
  return()=>{window.removeEventListener('tickminder-navigate',prevent);window.removeEventListener('beforeunload',unload);};
 },[isPage,title,total,busy]);
 async function loadSources(offset=0){const epoch=++listEpoch.current;setLoading(true);setError('');try{const data=await api<{items:Source[];hasMore:boolean}>('/api/quizzes?'+new URLSearchParams({bank:bank?'1':'0',graded:'1',search:query,offset:String(offset)}));if(epoch!==listEpoch.current)return;setSources(old=>offset?[...old,...data.items.filter(s=>!old.some(o=>o.id===s.id))]:data.items);setSourceMore(data.hasMore);}catch(e){if(epoch===listEpoch.current)setError(code(e));}finally{if(epoch===listEpoch.current)setLoading(false);}}
 useEffect(()=>{setSources([]);setSourceId('');setPage(null);questionEpoch.current++;void loadSources();return()=>{listEpoch.current++;};},[bank,query]);
 useEffect(()=>()=>{questionEpoch.current++;},[]);
 async function loadQuestions(id:string,offset=0){const epoch=++questionEpoch.current;setQuestionsLoading(true);setError('');if(!offset)setPage(null);try{const data=await api<QuizComposeQuestions>('/api/quiz-compose?'+new URLSearchParams({quizId:id,bank:bank?'1':'0',offset:String(offset)}));if(epoch!==questionEpoch.current)return;setPage(old=>offset&&old?{...data,questions:[...old.questions,...data.questions]}:data);}catch(e){if(epoch===questionEpoch.current)setError(code(e));}finally{if(epoch===questionEpoch.current)setQuestionsLoading(false);}}
 function chooseSource(id:string){setSourceId(id);if(id)void loadQuestions(id);else{questionEpoch.current++;setPage(null);setQuestionsLoading(false);}}
 function toggle(ids:string[],checked:boolean){if(!page)return;const existing=selections.find(s=>s.quizId===page.quizId);if(existing&&existing.versionId!==page.versionId){setError('quiz.composeChanged');return;}const nextIds=checked?[...new Set([...(existing?.questionIds||[]),...ids])]:(existing?.questionIds||[]).filter(id=>!ids.includes(id));const next=selections.filter(s=>s.quizId!==page.quizId);if(nextIds.length)next.push({quizId:page.quizId,versionId:page.versionId,bank,questionIds:nextIds,title:page.title});if(next.length>10||next.reduce((n,s)=>n+s.questionIds.length,0)>150){setError('quiz.composeLimit');return;}setError('');setSelections(next);}
 function close(){if(busy)return;if(total||title.trim())setDiscard(true);else onClose();}
 async function create(){if(lock.current||!total||!title.trim())return;lock.current=true;setBusy(true);setError('');try{const intent={title:title.trim(),selections:selections.map(({title:_,...selection})=>selection)},stamp=JSON.stringify(intent);if(operation.current?.stamp!==stamp)operation.current={stamp,id:crypto.randomUUID(),operationId:crypto.randomUUID()};const result=await api<{id:string}>('/api/quiz-compose',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...intent,id:operation.current.id,operationId:operation.current.operationId})});onCreated(result.id);}catch(e){setError(code(e));}finally{setBusy(false);lock.current=false;}}
 const body=<><Title>{t('quiz.compose')}</Title><Description>{t('quiz.composeDescription')}</Description>
  <div className="quiz-compose-body"><label className="quiz-field"><span>{t('quiz.composeTitle')}</span><input maxLength={160} disabled={busy} value={title} onChange={e=>setTitle(e.target.value)}/></label>
   <p className="quiz-hint">{t('quiz.composeSelectionLimit')}</p>
   <div className="quiz-fields"><label className="quiz-field"><span>{t('quiz.composeScope')}</span><select disabled={busy} value={bank?'shared':'mine'} onChange={e=>setBank(e.target.value==='shared')}><option value="shared">{t('quiz.composeShared')}</option><option value="mine">{t('quiz.composeMine')}</option></select></label><form onSubmit={e=>{e.preventDefault();setQuery(search.trim());}} className="quiz-field"><label htmlFor="quiz-compose-search">{t('quiz.search')}</label><div className="quiz-compose-search"><input id="quiz-compose-search" value={search} maxLength={100} disabled={busy} onChange={e=>setSearch(e.target.value)}/><Button type="submit" variant="outline" disabled={busy||loading}>{t('quiz.search')}</Button></div></form></div>
   <label className="quiz-field"><span>{t('quiz.composeChoose')}</span><select value={sourceId} disabled={loading||busy} onChange={e=>chooseSource(e.target.value)}><option value="">{t('quiz.composeChoose')}</option>{sources.map(s=><option key={s.id} value={s.id}>{s.title} · {s.exam} · {s.subject} ({s.questionCount})</option>)}</select></label>
   {loading&&<p role="status">{t('quiz.loading')}</p>}{!loading&&!sources.length&&<p>{t('quiz.composeEmpty')}</p>}{sourceMore&&<Button variant="outline" disabled={loading||busy} onClick={()=>void loadSources(sources.length)}>{t('quiz.composeMoreSources')}</Button>}
   {selections.length>0&&<section className="quiz-compose-selected"><strong>{t('quiz.composeSelectedSources')}</strong>{selections.map(s=><div key={s.quizId}><span>{s.title} · {s.questionIds.length}</span><Button variant="outline" size="sm" disabled={busy} onClick={()=>setSelections(old=>old.filter(item=>item.quizId!==s.quizId))}>{t('quiz.composeRemoveSource')}</Button></div>)}</section>}
   {page&&<><p className="quiz-hint">{t('quiz.composeSourceVersion')}</p><Button type="button" variant="outline" disabled={busy||questionsLoading} onClick={()=>toggle(page.questions.map(q=>q.id),true)}>{t('quiz.composeSelectPage')}</Button><div className="quiz-compose-questions">{page.questions.map((q,index)=><label className="quiz-compose-question" key={q.id}><input type="checkbox" disabled={busy} checked={selected.has(q.id)} onChange={e=>toggle([q.id],e.target.checked)}/><div><div className="quiz-compose-question-meta">{index+1} · {t('quiz.'+q.type)} · {t('quiz.'+q.difficulty)} · {q.points} {t('quiz.points')}</div><QuizMath text={quizReadText(q.prompt)}/>{q.prompt.primary&&q.prompt.en&&<small>{q.prompt.en}</small>}{q.imageId&&<img loading="lazy" src={'/api/quiz-images?id='+encodeURIComponent(q.imageId)} alt={t('quiz.promptImage')}/>}</div></label>)}</div>{page.hasMore&&<Button variant="outline" disabled={busy||questionsLoading} onClick={()=>void loadQuestions(sourceId,page.questions.length)}>{t('quiz.composeMoreQuestions')}</Button>}</>}
   {questionsLoading&&<p role="status">{t('quiz.composeQuestionsLoading')}</p>}{error&&<div className="quiz-error" role="alert">{t(error)}</div>}
  </div><footer className="quiz-compose-footer"><strong>{t('quiz.composeSelected').replace('{count}',String(total)).replace('{sources}',String(selections.length))}</strong><div><Button variant="outline" disabled={busy||!total} onClick={()=>setSelections([])}>{t('quiz.composeClear')}</Button><Button disabled={busy||!total||!title.trim()} onClick={()=>void create()}>{t(busy?'quiz.composeCreating':'quiz.composeCreate')}</Button></div></footer>
 </>;
 const confirmation=discard&&<Dialog open onOpenChange={open=>{if(!open)setDiscard(false);}}><DialogContent className="quiz-confirm-dialog" overlayClassName="content-edit-overlay"><DialogTitle>{t('quiz.unsaved')}</DialogTitle><DialogDescription>{t('quiz.composeLeave')}</DialogDescription><div className="quiz-compose-confirm"><Button variant="outline" onClick={()=>setDiscard(false)}>{t('quiz.cancel')}</Button><Button onClick={onClose}>{t('quiz.composeDiscard')}</Button></div></DialogContent></Dialog>;
 if(isPage)return <><section className="quiz-compose-dialog tikquiz-form-page"><Button type="button" variant="outline" disabled={busy} onClick={close}>{t('quiz.back')}</Button>{body}</section>{confirmation}</>;
 return <><Dialog open onOpenChange={open=>{if(!open)close();}}><DialogContent className="quiz-player-dialog quiz-compose-dialog">{body}</DialogContent></Dialog>{confirmation}</>;
}
