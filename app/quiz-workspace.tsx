'use client';
import {displayFormatter} from '@/lib/display-preferences';
import {HorizontalMenu} from '@/components/horizontal-menu';
import {usePageHistoryState} from '@/lib/page-history';
import {useDialogState} from '@/lib/use-dialog-state';

import { useAdminAction } from "./admin-permission-context";

import {lazy,Suspense,useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,Copy,Eye,MoreHorizontal,Play,Plus,Search,SlidersHorizontal,SquarePen,Trash2,Upload,UsersRound,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogBody,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import {t,type Language} from '@/lib/i18n';
import {ListLoading,ReadFailure} from '@/components/list-feedback';
import {groupFetch} from '@/lib/group-client';
import {readApiJson,showActionToast} from '@/lib/action-feedback';
import type {QuizContent,QuizSolution} from '@/lib/quiz';
import type {LocalQuiz} from './quiz-editor';
import {importedQuizDraft,newQuizDraft} from './quiz-drafts';
import QuizCopyLinkButton from './quiz-copy-link-button';
import {isQuizLinkId} from '@/lib/quiz-link';
import type {PracticeAttemptSummary,PracticeState} from '@/lib/quiz-practice-types';
import type {PracticeSource} from './quiz-practice-panel';
import {tikQuizPath} from '@/lib/tikquiz-route';
import {useAcademicCatalogue} from '@/lib/use-academic-catalogue';
import {findCatalogueSyllabus,findCatalogueSubject} from '@/lib/academic-catalogue';
import './quiz.css';
import './quiz-layout.css';
import './quiz-library-wave3.css';
import '@/lib/quiz-upgrade-i18n';
const QuizModerationWorkspace=lazy(()=>import('./quiz-moderation-workspace'));
const QuizReportDialog=lazy(()=>import('./quiz-moderation-workspace').then(module=>({default:module.QuizReportDialog})));
const QuizComposeDialog=lazy(()=>import('./quiz-compose-dialog'));
const QuizImportDialog=lazy(()=>import('./quiz-import-dialog'));

const QuizLinkLanding=lazy(()=>import('./quiz-link-landing'));
const QuizEditor=lazy(()=>import('./quiz-editor'));
const QuizPlayer=lazy(()=>import('@/components/quiz-player'));
const QuizPracticePlayer=lazy(()=>import('@/components/quiz-practice-player'));
const QuizPracticePanel=lazy(()=>import('./quiz-practice-panel'));
const QuizAllocateDialog=lazy(()=>import('./quiz-practice-panel').then(module=>({default:module.QuizAllocateDialog})));
const QuizPracticeStart=lazy(()=>import('./quiz-practice-panel').then(module=>({default:module.QuizPracticeStart})));

type QuizTab = 'bank' | 'subjective' | 'mine' | 'assigned' | 'history' | 'manage';
type Standalone = {
 tab: QuizTab;
 assignmentId?: string;
 open: (href: string) => void;
 changeTab: (href: string) => void;
 openAttempt: (id: string, submitted?: boolean) => void;
};

type Catalog={kind:'subtopic'|'chapter_overall'|'level_overall';level:string;chapterCode:string;chapterTitle:string;subtopicCode:string;subtopicTitle:string;setNumber:number};
type Item={id:string;title:string;subject:string;exam:string;grade?:string|null;topic?:string|null;difficulty:string;questionCount:number;totalScore:number;mode?:QuizContent['mode'];visibility:string;sharingMode?:'private'|'public'|'selected'|'organisation';creator:string;organisation:string;bank?:boolean;canEdit:boolean|number;canShare?:boolean|number;canDelete?:boolean|number;revision?:number;sharedRevision:number|null;bankKind?:'platform'|'creator';catalog?:Catalog|null;updatedAt?:string;createdAt?:string};
type Facets={subjects:string[];levels:string[];chapters:{code:string;title:string;level:string;subject:string;exam:string}[];maintenanceImport?:boolean;manageQuizzes?:boolean;canModerate?:boolean};
type Reply={items?:Item[];hasMore?:boolean;nextOffset?:number|null;facets?:Facets;error?:string};
const quizListPageSize = 20;
type Filters={search:string;syllabus:string;subject:string;level:string;chapterCode:string;difficulty:string;sort:'latest'|'oldest'|'title'};
type CopyOperation={id:string;operationId:string;sourceId:string;bank:boolean;title:string;resultId?:string};
type Opening={item:Item;mode:'edit'|'preview'|'copy';token:number;error:string};
const EMPTY_FILTERS:Filters={search:'',syllabus:'',subject:'',level:'',chapterCode:'',difficulty:'',sort:'latest'};
const EMPTY_FACETS:Facets={subjects:[],levels:[],chapters:[]};

function errorCode(error:unknown){return error instanceof Error&&error.message.startsWith('quiz.')?error.message:error instanceof TypeError?'quiz.network':'quiz.unavailable';}
async function api<T extends {error?:string}>(url:string,init?:RequestInit){const response=await groupFetch(url,init);const data=await readApiJson<T>(response);if(!response.ok)throw new Error(data.error||'quiz.unavailable');return data;}
function query(filters:Filters,bank:boolean,extra:Record<string,string>={}){const params=new URLSearchParams({bank:bank?'1':'0',...extra});for(const [name,value] of Object.entries(filters))if(value)params.set(name,value);return '/api/quizzes?'+params.toString();}
function mergeFacets(values:(Facets|undefined)[]):Facets{
 const chapters=new Map<string,Facets['chapters'][number]>();for(const value of values)for(const chapter of value?.chapters||[])chapters.set(JSON.stringify([chapter.exam,chapter.subject,chapter.level,chapter.code]),chapter);
 return {canModerate:values.some(value=>value?.canModerate===true),maintenanceImport:values.some(value=>value?.maintenanceImport===true),manageQuizzes:values.some(value=>value?.manageQuizzes===true),subjects:[...new Set(values.flatMap(value=>value?.subjects||[]))].sort((a,b)=>a.localeCompare(b)),levels:[...new Set(values.flatMap(value=>value?.levels||[]))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),chapters:[...chapters.values()].sort((a,b)=>a.code.localeCompare(b.code,undefined,{numeric:true}))};
}
function FilterField({label,children,className=''}:{label:string;children:(id:string)=>ReactNode;className?:string}){const id=useId();return <div className={'quiz-field '+className}><label htmlFor={id}>{label}</label>{children(id)}</div>;}

function QuizItemMenu({children}:{children:ReactNode}){
 const [open,setOpen]=useState(false),[bottomPadding,setBottomPadding]=useState(12);
 const label=t('更多操作');
 function changeOpen(next:boolean){
  if(next){
   const nav=document.querySelector('.mobile-bottom-nav:not([hidden])')?.getBoundingClientRect();
   const aboveBottomNav=nav&&nav.width>nav.height&&nav.height>0&&nav.bottom>=window.innerHeight-2;
   setBottomPadding(aboveBottomNav?window.innerHeight-nav.top+8:12);
  }
  setOpen(next);
 }
 return <Popover open={open} onOpenChange={changeOpen}>
  <PopoverTrigger asChild><Button type="button" variant="outline" className="quiz-item-more-trigger" aria-label={label} title={label}><MoreHorizontal size={18} aria-hidden="true"/></Button></PopoverTrigger>
  <PopoverContent align="end" sideOffset={6} sticky="always" collisionPadding={{top:12,right:12,bottom:bottomPadding,left:12}} className="quiz-item-secondary-actions" aria-label={label}
   onClick={event=>{if(event.target instanceof Element&&event.target.closest('button:not(:disabled)'))setOpen(false);}}>
   {children}
  </PopoverContent>
 </Popover>;
}

export default function QuizWorkspace({view,language,role='teacher',initialQuizId,onLinkedQuizExit,standalone}:{view:'quizzes'|'quizBank';language:Language;role?:'student'|'teacher'|'admin'|'parent';initialQuizId?:string;onLinkedQuizExit?:()=>void;standalone?:Standalone}){
 const can=useAdminAction();
 const author=role==='teacher'||role==='admin';
 const [linkedQuizId,setLinkedQuizId]=useState<string|null>(()=>isQuizLinkId(initialQuizId)?initialQuizId:null);
 useEffect(()=>{if(isQuizLinkId(initialQuizId))setLinkedQuizId(initialQuizId);},[initialQuizId]);
 const catalogueAllowed=can('quizzes.view'),assignmentsAllowed=can('quizAssignments.view');
 const [historyTab,setTab,replaceTab]=usePageHistoryState<QuizTab>('quiz.tab',role!=='parent'&&view!=='quizBank'&&assignmentsAllowed?'assigned':'bank');
 const tab=standalone?.tab||historyTab;
 const workedTab=tab==='subjective',bank=tab==='bank'||workedTab;
 const catalogTab=catalogueAllowed&&(bank||tab==='mine'||tab==='manage');
 const {catalogue,loading:catalogueLoading,error:catalogueError,reload:reloadCatalogue}=useAcademicCatalogue('quiz',!standalone||catalogTab);
 const [filtersOpen,setFiltersOpen]=useState(false);
 const [mobileFilters,setMobileFilters]=useDialogState<true|null>('quiz.filters.'+tab,null);
 const searchField=useRef<HTMLInputElement>(null);
 const filterTrigger=useRef<HTMLButtonElement>(null);
 function toggleFilters(){
  if(filtersOpen){setFiltersOpen(false);return;}
  if(window.matchMedia('(max-width: 700px), (max-width: 960px) and (max-height: 500px)').matches){
   setMobileFilters(true);
  }else setFiltersOpen(true);
 }
 const toolbarMore=useRef<HTMLDetailsElement>(null);
 const [composeOpen,setComposeOpen]=useState(false),[reviewOpen,setReviewOpen]=useState(false),[reporting,setReporting]=useState<string|null>(null);
 const [filters,setFilters]=useState<Filters>(EMPTY_FILTERS),[searchInput,setSearchInput]=useState('');
 const [facets,setFacets]=useState<Facets>(EMPTY_FACETS),[items,setItems]=useState<Item[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState<string|null>(null),[nextOffset,setNextOffset]=useState<number|null>(null);
 const [loadError,setLoadError]=useState(''),[actionError,setActionError]=useState(''),[actionRetry,setActionRetry]=useState<(()=>void)|null>(null);
 const [importOpen,setImportOpen]=useState(false);
 const [editor,setEditor]=useState<LocalQuiz|null>(null),[preview,setPreview]=useState<{content:QuizContent;creator:string;solutions?:QuizSolution[]}|null>(null),[reload,setReload]=useState(0);
 const [opening,setOpening]=useState<Opening|null>(null);
 const [practiceSource,setPracticeSource]=useState<PracticeSource|null>(null),[allocation,setAllocation]=useState<PracticeSource|null>(null),[attemptId,setAttemptId]=useState<string|null>(null);
 const [ownPending,setOwnPending]=useState<PracticeAttemptSummary[]>([]),[assignedFocus,setAssignedFocus]=useState<string|undefined>(),[linkedReload,setLinkedReload]=useState(0);
 const [deleting,setDeleting]=useState<Item|null>(null),deleteOperation=useRef<{id:string;operationId:string}|null>(null);
 const generation=useRef(0),copyOperations=useRef(new Map<string,CopyOperation>());
 const listAbort=useRef<AbortController|null>(null),openAbort=useRef<AbortController|null>(null),openGeneration=useRef(0),actionLocks=useRef(new Set<string>());
 // Scheduler keys this workspace by groupId; caches never survive a group switch.
 const facetCache=useRef(new Map<string,Facets>());
 const dateFormatter=useMemo(()=>displayFormatter(language==='zh'?'zh-CN':'en-GB',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),[language]);
 function dateLabel(value:string|undefined){if(!value||!Number.isFinite(Date.parse(value)))return null;return <time dateTime={value}>{t('quiz.updatedAt')} {dateFormatter.format(new Date(value))} GMT+8</time>;}
 const suspended=Boolean(importOpen||linkedQuizId||editor||opening||preview||practiceSource||allocation||attemptId);
 const tabs:typeof tab[]=(author?['assigned','bank','subjective','mine','history',...(facets.manageQuizzes?['manage' as const]:[])]:role==='parent'?['bank','subjective','history']:['assigned','bank','subjective','history']).filter(value=>value==='assigned'?assignmentsAllowed:value==='history'?(catalogueAllowed||assignmentsAllowed):catalogueAllowed) as typeof tab[];
 useEffect(()=>{if(!standalone&&!tabs.includes(tab)&&tabs[0])setTab(tabs[0]);},[standalone,tab,tabs.join(',')]);
 useEffect(()=>{
  if(!catalogueAllowed||workedTab||(standalone&&(!catalogTab||tab==='manage'))||linkedQuizId||attemptId)return;
  const controller=new AbortController();
  void api<PracticeState&{error?:string}>('/api/quiz-practice?ownInProgress=1&scope=self',{signal:controller.signal,cache:'no-store'}).then(data=>{if(!controller.signal.aborted)setOwnPending(data.attempts.filter(attempt=>!attempt.assignmentId&&attempt.canAnswer));}).catch(()=>{/* Exact lookup before starting still handles a failed summary request. */});
  return()=>controller.abort();
 },[catalogueAllowed,Boolean(standalone),catalogTab,tab,linkedQuizId,attemptId,reload]);
 const selectedSyllabus=catalogue?findCatalogueSyllabus(catalogue,filters.syllabus):null;
 const chapters=useMemo(()=>facets.chapters.filter(chapter=>(chapter.subject===filters.subject||Boolean(selectedSyllabus&&findCatalogueSubject(selectedSyllabus,filters.subject)?.name===chapter.subject))&&(!filters.level||chapter.level===filters.level)),[facets.chapters,filters.subject,filters.level,selectedSyllabus]);
 const subjectOptions=selectedSyllabus?selectedSyllabus.subjects.filter(s=>s.active):catalogue?[...new Map(catalogue.syllabuses.filter(s=>s.active).flatMap(s=>s.subjects.filter(x=>x.active)).map(s=>[s.id,s])).values()]:[];
 const hasFilters=Boolean(filters.search||filters.syllabus||filters.subject||filters.level||filters.chapterCode||filters.difficulty);
 const filterLabels=[filters.syllabus&&(selectedSyllabus?.name||(filters.syllabus==='__unclassified__'?t('quiz.unclassifiedSyllabus'):filters.syllabus)),filters.subject&&(subjectOptions.find(subject=>subject.id===filters.subject)?.name||filters.subject),filters.level,filters.chapterCode&&(chapters.find(chapter=>chapter.code===filters.chapterCode)?.title||filters.chapterCode),filters.difficulty&&t('quiz.'+filters.difficulty),filters.sort!=='latest'&&t(filters.sort==='oldest'?'quiz.sortOldest':'quiz.sortTitle')].filter(Boolean);
 const compactLabel=(zh:string,en:string)=>language==='zh'?zh:en;
 const tabLabel=(value:typeof tab)=>author&&value==='assigned'?compactLabel('已布置','Assigned work'):author&&value==='history'?compactLabel('作答记录','Answer records'):t(value==='subjective'?'quiz.workedMode':value==='bank'?'quiz.catalogTab':value==='mine'?'quiz.mineTab':value==='assigned'?'quiz.assignedTab':value==='manage'?'quiz.manageTab':'quiz.historyTab');
 const itemBank=(item:Item)=>item.bank??bank;
 const visibilityLabel=(item:Item)=>{const mode=item.sharingMode||item.visibility;return mode==='public'?compactLabel('公开','Public'):mode==='private'?compactLabel('不公开','Private'):mode==='organisation'&&!itemBank(item)?compactLabel('集团共享（旧）','Organisation sharing (legacy)'):compactLabel('指定人员','Selected people');};
 function closeTools(){toolbarMore.current?.removeAttribute('open');}

 useEffect(()=>{
  if(!standalone&&['bank','history'].includes(window.history.state?.timelyoQuizTab)){replaceTab(window.history.state.timelyoQuizTab);const next={...window.history.state};delete next.timelyoQuizTab;window.history.replaceState(next,'');}
 },[replaceTab,Boolean(standalone)]);
 useEffect(()=>{
  const close=(event:MouseEvent)=>{if(event.target instanceof Node&&!toolbarMore.current?.contains(event.target))closeTools();};
  document.addEventListener('click',close);return()=>document.removeEventListener('click',close);
 },[]);

 useEffect(()=>{
  const timer=window.setTimeout(()=>setFilters(old=>old.search===searchInput.trim()?old:{...old,search:searchInput.trim()}),300);return()=>window.clearTimeout(timer);
 },[searchInput]);

 async function load(offset=0){
  if(!catalogueAllowed||!catalogTab||suspended||!catalogue||offset&&listAbort.current)return;
  listAbort.current?.abort();const controller=new AbortController();listAbort.current=controller;
  const gen=++generation.current;setLoading(true);setLoadError('');if(!offset){setItems([]);setNextOffset(null);}
  try{
   const scopeKey=JSON.stringify([catalogue?.revision,filters.syllabus,filters.subject,filters.level]),listKey=tab+scopeKey,listFacets=!offset&&!facetCache.current.has(listKey);
   const listReply=await api<Reply>(query(filters,bank,{...(listFacets?{facets:'1'}:{}),offset:String(offset),limit:String(quizListPageSize),...(workedTab?{worked:'1'}:bank?{graded:'1'}:{}),...(tab==='manage'?{manage:'1'}:{})}),{signal:controller.signal});
   if(gen!==generation.current)return;
   const page=listReply.items||[];
   setItems(old=>{
    if(!offset)return page;
    const existing=new Set(old.map(item=>item.id));
    return [...old,...page.filter(item=>!existing.has(item.id))];
   });
   setNextOffset(listReply.hasMore&&page.length?listReply.nextOffset??offset+page.length:null);
   if(!offset){if(listReply.facets)facetCache.current.set(listKey,listReply.facets);setFacets(mergeFacets([facetCache.current.get(listKey)]));}
  }catch(error){if(gen===generation.current&&!controller.signal.aborted)setLoadError(errorCode(error));}finally{if(listAbort.current===controller)listAbort.current=null;if(gen===generation.current)setLoading(false);}
 }
 useEffect(()=>{if(!suspended)void load();return()=>{generation.current++;listAbort.current?.abort();};},[tab,filters,reload,suspended,catalogue?.revision,catalogueAllowed]);
 useEffect(()=>()=>{openGeneration.current++;openAbort.current?.abort();},[]);

 function clearFilters(){setSearchInput('');setFilters({...EMPTY_FILTERS});}
 function cancelOpening(){openGeneration.current++;openAbort.current?.abort();setOpening(null);}
 function changeTab(next:typeof tab){closeTools();cancelOpening();setAssignedFocus(undefined);if(standalone)standalone.changeTab(tikQuizPath(next));else setTab(next);setActionError('');setActionRetry(null);}
 const openAttempt=standalone?.openAttempt||setAttemptId;
 function openAssignment(id:string){
  if(standalone)standalone.open(tikQuizPath('assigned',id));
  else {setAssignedFocus(id);setTab('assigned');}
 }
 async function open(item:Item,previewOnly=false){
  if(standalone){
   standalone.open(tikQuizPath(previewOnly?'preview':'edit',item.id)+(itemBank(item)?'?bank=1':''));
   return;
  }
  openAbort.current?.abort();const controller=new AbortController(),token=++openGeneration.current;openAbort.current=controller;setOpening({item,mode:previewOnly?'preview':'edit',token,error:''});setActionError('');setActionRetry(null);
  try{const data=await api<LocalQuiz&{error?:string;solutions?:QuizSolution[]}>('/api/quizzes?id='+encodeURIComponent(item.id)+(itemBank(item)?'&bank=1':'')+(previewOnly?'&preview=1':''),{signal:controller.signal});if(token!==openGeneration.current)return;if(previewOnly)setPreview({content:data.content,creator:item.creator,solutions:data.solutions});else setEditor({...data,bank:false,maintenanceImport:Boolean(facets.maintenanceImport&&data.sourceKey)});setOpening(null);}
  catch(error){if(token===openGeneration.current&&!controller.signal.aborted)setOpening({item,mode:previewOnly?'preview':'edit',token,error:errorCode(error)});}
 }
 async function duplicate(item:Item){
  if(!can("quizzes.duplicate"))return;
  const operationKey=(itemBank(item)?'bank:':'mine:')+item.id,lock='copy:'+operationKey;if(actionLocks.current.has(lock))return;actionLocks.current.add(lock);setBusy(lock);setActionError('');setActionRetry(null);openAbort.current?.abort();const controller=new AbortController(),token=++openGeneration.current;openAbort.current=controller;setOpening({item,mode:'copy',token,error:''});
  let operation=copyOperations.current.get(operationKey);
  if(!operation){operation={id:crypto.randomUUID(),operationId:crypto.randomUUID(),sourceId:item.id,bank:itemBank(item),title:(item.title+' · '+(language==='zh'?'副本':'Copy')).slice(0,160)};copyOperations.current.set(operationKey,operation);}
  try{
   if(!operation.resultId){const data=await api<{id:string;error?:string}>('/api/quizzes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'duplicate',...operation})});operation.resultId=data.id;}
   facetCache.current.clear();if(token!==openGeneration.current){setReload(value=>value+1);return;}
   if(standalone){copyOperations.current.delete(operationKey);standalone.open(tikQuizPath('edit',operation.resultId));return;}
   const draft=await api<LocalQuiz&{error?:string}>('/api/quizzes?id='+encodeURIComponent(operation.resultId),{signal:controller.signal});if(token!==openGeneration.current)return;copyOperations.current.delete(operationKey);setTab('mine');setEditor({...draft,bank:false});setOpening(null);setReload(value=>value+1);if(!can('quizzes.edit'))showActionToast('success','quiz.copiedDraft');
  }catch(error){if(token===openGeneration.current&&!controller.signal.aborted)setOpening({item,mode:'copy',token,error:errorCode(error)});}finally{actionLocks.current.delete(lock);setBusy(value=>value===lock?null:value);}
 }
 async function beginPractice(source:PracticeSource){
  const lock='resume:'+source.id;if(actionLocks.current.has(lock))return;actionLocks.current.add(lock);setBusy(lock);setActionError('');setActionRetry(null);
  openAbort.current?.abort();const controller=new AbortController(),token=++openGeneration.current;openAbort.current=controller;
  try{
   const state=await api<PracticeState&{error?:string}>('/api/quiz-practice?ownInProgress=1&scope=self&quizId='+encodeURIComponent(source.id),{cache:'no-store',signal:controller.signal});
   if(token!==openGeneration.current||controller.signal.aborted)return;
   const pending=state.attempts.find(attempt=>!attempt.assignmentId&&attempt.canAnswer);
   if(pending)openAttempt(pending.id);else setPracticeSource(source);
  }catch(error){if(token===openGeneration.current&&!controller.signal.aborted){setActionError(errorCode(error));setActionRetry(()=>()=>void beginPractice(source));}}
  finally{actionLocks.current.delete(lock);setBusy(value=>value===lock?null:value);}
 }
 async function importFile(file:File):Promise<boolean>{
  if(!author||!can("quizzes.import")||!facets.maintenanceImport)throw new Error('quiz.forbidden');
  if(actionLocks.current.has('import'))throw new Error('quiz.uploadBusy');actionLocks.current.add('import');setBusy('import');cancelOpening();setActionError('');setActionRetry(null);
  try{const draft=await importedQuizDraft(file,workedTab);setTab('mine');clearFilters();setImportOpen(false);setEditor(draft);return true;}
  finally{actionLocks.current.delete('import');setBusy(value=>value==='import'?null:value);}
 }
 const mayImport=author&&can('quizzes.import')&&facets.maintenanceImport;
 function openImport(){if(standalone)standalone.open(tikQuizPath('import')+(workedTab?'?worked=1':''));else setImportOpen(true);}
 function create(){if(!can('quizzes.create'))return;if(standalone){standalone.open(tikQuizPath('new'));return;}cancelOpening();setTab('mine');clearFilters();setActionError('');setActionRetry(null);setEditor(newQuizDraft(language));}
 async function deleteQuiz(){if(!can("quizzes.delete")||!deleting||actionLocks.current.has('delete'))return;actionLocks.current.add('delete');setBusy('delete');setActionError('');if(!deleteOperation.current)deleteOperation.current={id:deleting.id,operationId:crypto.randomUUID()};try{await api<{ok:boolean;error?:string}>('/api/quizzes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'delete',...deleteOperation.current,...(deleting.revision?{revision:deleting.revision}:{})})});facetCache.current.clear();setDeleting(null);deleteOperation.current=null;setReload(value=>value+1);}catch(error){setActionError(errorCode(error));}finally{actionLocks.current.delete('delete');setBusy(value=>value==='delete'?null:value);}}
 function itemCard(item:Item){
  const worked=item.mode==='worked_solution';
  const source:PracticeSource={id:item.id,title:item.title,subject:item.subject,bank:itemBank(item)},copyBusy=busy==='copy:'+(itemBank(item)?'bank:':'mine:')+item.id,deleteBusy=busy==='delete'&&deleting?.id===item.id;
  const pending=ownPending.find(attempt=>attempt.quizId===item.id),resumeBusy=busy==='resume:'+item.id;
  const deleteAction=author&&Boolean(item.canDelete)&&<Button adminGrant="quizzes.delete" variant="outline" disabled={deleteBusy} onClick={()=>{setDeleting(item);deleteOperation.current=null;setActionError('');}}><Trash2 size={17}/>{t('quiz.deleteQuiz')}</Button>;
  return <article className="quiz-library-item" key={item.id} data-testid="quiz-library-card">
   <div className="quiz-card-content"><div className="quiz-card-heading"><div className="quiz-card-title-row"><h3>{item.title}</h3><span className="quiz-visibility">{visibilityLabel(item)}</span>{worked&&<span className="quiz-visibility">{t('quiz.workedMode')}</span>}</div><p className="quiz-card-context">{[item.subject,item.exam,item.catalog?.level||item.grade].filter(Boolean).join(' · ')}</p></div>
    <div className="quiz-card-byline"><p className="quiz-card-creator"><span>{compactLabel('创作者','Creator')}</span><strong>{item.creator||compactLabel('未提供创作者','Creator unavailable')}</strong></p><div className="quiz-card-facts"><span>{item.questionCount} {item.questionCount===1&&language==='en'?'Question':t('quiz.questions')}</span><span>{t('quiz.'+item.difficulty)}</span>{pending&&<span className="quiz-resume-progress">{t('quiz.answeredProgress').replace('{answered}',String(pending.answeredCount||0)).replace('{total}',String(pending.questionCount||item.questionCount))}</span>}</div></div>
    <details className="quiz-card-details"><summary>{compactLabel('详情','Details')}</summary><div>{!worked&&<p>{item.totalScore} {t('quiz.pointsUnit')}</p>}{item.organisation&&<p>{item.organisation}</p>}{item.topic&&<p>{item.topic}</p>}{item.catalog&&<p>{[item.catalog.chapterCode,item.catalog.chapterTitle,item.catalog.subtopicCode,item.catalog.subtopicTitle].filter(Boolean).join(' · ')}</p>}{dateLabel(item.updatedAt||item.createdAt)&&<p className="quiz-card-date">{dateLabel(item.updatedAt||item.createdAt)}</p>}</div></details>
   </div>
   <div className="quiz-item-actions">
    {tab!=='manage'&&<div className="quiz-item-primary-actions">{author&&!worked&&<Button adminGrant="quizAssignments.assign" data-testid="quiz-assign-to-students" onClick={()=>setAllocation(source)}><UsersRound size={17}/>{compactLabel('布置给学生','Assign to students')}</Button>}{worked?<Button adminGrant="quizzes.view" onClick={()=>void open(item,true)}><Eye size={17}/>{t('quiz.workedOpen')}</Button>:<Button adminGrant="quizzes.view" variant={author?'outline':'default'} data-testid="quiz-card-practice" disabled={resumeBusy} onClick={()=>void beginPractice(source)}><Play size={17}/>{resumeBusy?t('quiz.loading'):pending?t('quiz.resume'):author?compactLabel('试做','Try quiz'):t('quiz.practice')}</Button>}</div>}
    {tab!=='manage'&&<QuizItemMenu>{author&&<>{!itemBank(item)&&Boolean(item.canEdit)&&<Button adminGrant="quizzes.edit" variant="outline" onClick={()=>void open(item)}><SquarePen size={17}/>{t('quiz.edit')}</Button>}{Boolean(item.canShare)&&(!Boolean(item.canEdit)||!can("quizzes.edit"))&&<Button adminGrant="quizzes.share" variant="outline" onClick={()=>void open(item)}>{t("quiz.bankSettings")}</Button>}<Button variant="outline" onClick={()=>void open(item,true)}><Eye size={17}/>{t('quiz.previewQuiz')}</Button><Button adminGrant="quizzes.duplicate" variant="outline" disabled={copyBusy} onClick={()=>void duplicate(item)}><Copy size={17}/>{t(can('quizzes.edit')?'quiz.copyEdit':'quiz.duplicate')}</Button>{deleteAction}</>}<QuizCopyLinkButton quizId={item.id}/>{bank&&item.visibility==='public'&&<Button type="button" variant="outline" onClick={()=>setReporting(item.id)}>{t('quiz.report')}</Button>}</QuizItemMenu>}
    {tab==='manage'&&<><QuizCopyLinkButton quizId={item.id}/>{deleteAction}</>}
   </div>
  </article>;
 }
 function loadingState(){return <ListLoading label={t('quiz.loading')}/>;}
 function emptyState(message:string){return <section className="quiz-empty">
   <h3 role="status">{t(message)}</h3>
   {hasFilters&&<p className="list-hint">{compactLabel('换个关键词，或清除筛选后再试。','Try another keyword or clear the filters.')}</p>}
   <div className="quiz-empty-actions">{hasFilters?<Button variant="outline" onClick={()=>{clearFilters();searchField.current?.focus();}}>{t('quiz.clearFilters')}</Button>:<>{!workedTab&&author&&mayImport&&<Button type="button" adminGrant="quizzes.import" variant="outline" disabled={busy==='import'} onClick={openImport}><Upload size={17}/>{t('quiz.import')}</Button>}{tab==='mine'&&<Button variant="outline" onClick={()=>changeTab('bank')}>{compactLabel('浏览题库','Browse question bank')}</Button>}{!author&&tabs.includes('assigned')&&<Button variant="outline" onClick={()=>changeTab('assigned')}>{compactLabel('查看老师布置','View assigned work')}</Button>}</>}</div></section>;}

 function openingBody(){return <>{opening?.error?<div className="quiz-error" role="alert" data-error-popup-ignore><p>{t(opening.error)}</p><Button variant="outline" onClick={()=>{if(opening.mode==='copy')void duplicate(opening.item);else void open(opening.item,opening.mode==='preview');}}>{t('quiz.retry')}</Button></div>:loadingState()}</>;}
 if(linkedQuizId)return <Suspense fallback={<p role="status">{t('quiz.loading')}</p>}><QuizLinkLanding quizId={linkedQuizId} role={role} language={language} reload={linkedReload} onClose={()=>{setLinkedQuizId(null);setAttemptId(null);setTab('bank');onLinkedQuizExit?.();}} onOpen={setAttemptId}/>{attemptId&&<QuizPracticePlayer attemptId={attemptId} language={language} onClose={()=>{setAttemptId(null);setLinkedReload(value=>value+1);setReload(value=>value+1);}} onChanged={()=>setReload(value=>value+1)}/>}</Suspense>;
 if(reviewOpen)return <Suspense fallback={<p role="status">{t('quiz.loading')}</p>}><QuizModerationWorkspace owner={Boolean(facets.canModerate)} language={language} onBack={()=>{setReviewOpen(false);setReload(value=>value+1);}}/></Suspense>;
 if(editor)return <Suspense fallback={<p role="status">{t('quiz.loading')}</p>}><QuizEditor key={editor.id} initial={editor} onBack={()=>{setEditor(null);setReload(value=>value+1);}} onSaved={(saved,reason)=>{facetCache.current.clear();setReload(value=>value+1);if(reason==='draft'&&saved.content.mode!=='worked_solution'){setEditor(null);clearFilters();setTab('bank');}}}/></Suspense>;
 if(opening&&opening.mode!=='preview')return <section className="quiz-editor quiz-opening" aria-busy={!opening.error}><header className="quiz-editor-header"><Button variant="outline" onClick={cancelOpening}><ArrowLeft size={17}/>{t('quiz.back')}</Button><div className="quiz-editor-title"><h2>{opening.item.title}</h2><p>{t(opening.mode==='copy'?'quiz.copying':'quiz.loading')}</p></div></header>{openingBody()}</section>;
 const filterPanel=<div className="quiz-expanded-filters" id="quiz-expanded-filters" hidden={!filtersOpen&&!mobileFilters}>
     <FilterField label={t('quiz.syllabus')}>{id=><select id={id} data-testid="quiz-syllabus-filter" value={filters.syllabus} disabled={catalogueLoading} onChange={event=>setFilters(old=>({...old,syllabus:event.target.value,subject:'',level:'',chapterCode:''}))}><option value="">{t('quiz.allSyllabuses')}</option>{catalogue?.syllabuses.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}<option value="__unclassified__">{t('quiz.unclassifiedSyllabus')}</option></select>}</FilterField>
     <FilterField label={t('quiz.subject')}>{id=><select id={id} data-testid="quiz-subject-filter" value={filters.subject} onChange={event=>setFilters(old=>({...old,subject:event.target.value,level:'',chapterCode:''}))}><option value="">{t('quiz.allSubjects')}</option>{subjectOptions.map(subject=><option key={subject.id} value={subject.id}>{subject.name}</option>)}</select>}</FilterField>
     {selectedSyllabus&&selectedSyllabus.grades.length>0&&<FilterField label={t('quiz.catalogLevel')}>{id=><select id={id} data-testid="quiz-level-filter" value={filters.level} onChange={event=>setFilters(old=>({...old,level:event.target.value,chapterCode:''}))}><option value="">{t('quiz.allLevels')}</option>{selectedSyllabus?.grades.map(level=><option value={level} key={level}>{level}</option>)}</select>}</FilterField>}
     {filters.syllabus&&filters.subject&&chapters.length>0&&<FilterField label={t('quiz.catalogChapter')}>{id=><select id={id} data-testid="quiz-chapter-filter" value={filters.chapterCode?JSON.stringify([filters.level,filters.chapterCode]):''} onChange={event=>{const chapter=chapters.find(item=>JSON.stringify([item.level,item.code])===event.target.value);setFilters(old=>({...old,chapterCode:chapter?.code||'',level:chapter?.level||old.level}));}}><option value="">{t('quiz.allChapters')}</option>{chapters.map(chapter=><option value={JSON.stringify([chapter.level,chapter.code])} key={chapter.level+':'+chapter.code}>{[chapter.code,chapter.title,!filters.level?chapter.level:''].filter(Boolean).join(' · ')}</option>)}</select>}</FilterField>}
     <FilterField label={t('quiz.difficulty')}>{id=><select id={id} value={filters.difficulty} onChange={e=>setFilters(old=>({...old,difficulty:e.target.value}))}><option value="">{t('quiz.all')}</option>{['easy','medium','hard','mixed'].map(value=><option key={value} value={value}>{t('quiz.'+value)}</option>)}</select>}</FilterField>
     <FilterField label={t('quiz.sort')}>{id=><select id={id} data-testid="quiz-sort-filter" value={filters.sort} onChange={event=>setFilters(old=>({...old,sort:event.target.value as Filters['sort']}))}><option value="latest">{t('quiz.sortLatest')}</option><option value="oldest">{t('quiz.sortOldest')}</option><option value="title">{t('quiz.sortTitle')}</option></select>}</FilterField>
     </div>;
 const inlineTools=standalone&&catalogTab&&!author;
 const practiceTools=Boolean(standalone&&!catalogTab);
 const tools=<div className="quiz-workspace-head"><h2 className="sr-only">{t('quiz.hubTitle')}</h2><div>{author&&!catalogTab&&catalogueAllowed&&<Button type="button" adminGrant="quizAssignments.assign" data-testid="quiz-choose-assignment" onClick={()=>changeTab("bank")}><UsersRound size={17}/>{compactLabel("布置测验","Assign quiz")}</Button>}{workedTab&&mayImport&&<Button type="button" adminGrant="quizzes.import" onClick={openImport}><Upload size={17}/>{t('quiz.workedImport')}</Button>}{author&&catalogTab&&!workedTab&&<Button type="button" adminGrant="quizzes.create" variant={!loading&&!loadError&&!catalogueError&&!items.length&&!hasFilters?'default':'outline'} className="quiz-create-button" data-testid="quiz-create" disabled={busy==='import'} onClick={create}><Plus size={17}/>{t('quiz.createQuiz')}</Button>}<details className="quiz-toolbar-more" ref={toolbarMore} onKeyDown={event=>{if(event.key==='Escape'){closeTools();event.currentTarget.querySelector('summary')?.focus();}}}><summary aria-label={t('更多操作')} title={t('更多操作')} data-testid="quiz-tools-more"><MoreHorizontal size={20}/></summary><div className="quiz-toolbar-menu" onClick={event=>{if((event.target as HTMLElement).closest('button'))closeTools();}}>{author&&<>{!catalogTab&&<Button type="button" adminGrant="quizzes.create" variant="ghost" data-testid="quiz-create" onClick={create}><Plus size={17}/>{t("quiz.createQuiz")}</Button>}{!workedTab&&mayImport&&<Button type="button" adminGrant="quizzes.import" variant="ghost" data-testid="quiz-import" disabled={busy==='import'} onClick={openImport}><Upload size={17}/>{t('quiz.import')}</Button>}{!workedTab&&<Button type="button" adminGrant="quizzes.duplicate" variant="ghost" disabled={busy!==null} onClick={()=>standalone?standalone.open(tikQuizPath('compose')):setComposeOpen(true)}>{t('quiz.compose')}</Button>}</>}<Button type="button" variant="ghost" onClick={()=>standalone?standalone.open(tikQuizPath('moderation')):setReviewOpen(true)}>{t(facets.canModerate?'quiz.moderation':'quiz.reviewReports')}</Button>{standalone&&facets.manageQuizzes&&tab!=='manage'&&<Button type="button" variant="ghost" onClick={()=>changeTab('manage')}>{t('quiz.manageTab')}</Button>}{facets.canModerate&&<Button type="button" variant="ghost" disabled={busy!==null} onClick={()=>{setBusy('seed');void api<{id:string;error?:string}>('/api/quiz-seed',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(async result=>{if(standalone){standalone.open(tikQuizPath('edit',result.id));return;}const data=await api<LocalQuiz&{error?:string}>('/api/quizzes?id='+encodeURIComponent(result.id));setTab('mine');setEditor(data);}).catch(error=>setActionError(errorCode(error))).finally(()=>setBusy(null));}}>{t('quiz.seedDraft')}</Button>}</div></details></div></div>;
 return <div className="quiz-workspace quiz-library-wave3" lang={language==='zh'?'zh-CN':'en'} data-testid="quiz-hub">
  {!inlineTools&&!practiceTools&&<div className={'quiz-hub-navigation'+(author?' is-author':'')}>
  {tools}

  {!standalone&&<HorizontalMenu><div className="quiz-hub-tabs" role="tablist" aria-label={t('quiz.hubTitle')} onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const index=tabs.indexOf(tab),next=event.key==='Home'?tabs[0]:event.key==='End'?tabs[tabs.length-1]:tabs[(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];changeTab(next);document.getElementById('quiz-tab-'+next)?.focus();}}>{tabs.map(value=><button type="button" role="tab" key={value} className="quiz-hub-tab" id={'quiz-tab-'+value} data-testid={'quiz-tab-'+value} aria-selected={tab===value} tabIndex={tab===value?0:-1} aria-controls="quiz-hub-panel" onClick={()=>changeTab(value)}>{tabLabel(value)}</button>)}</div></HorizontalMenu>}
  </div>}
  <section id="quiz-hub-panel" role={standalone?undefined:'tabpanel'} aria-labelledby={standalone?undefined:'quiz-tab-'+tab} aria-label={standalone?tabLabel(tab):undefined}>
   {(catalogTab||!standalone)&&catalogueError&&<div className="quiz-error" role="alert" data-error-popup-ignore><span>{t('quiz.catalogueUnavailable')}</span><Button variant="outline" onClick={()=>void reloadCatalogue()}>{t('quiz.retry')}</Button></div>}
   {!catalogTab?<Suspense fallback={loadingState()}><QuizPracticePanel toolbar={practiceTools?tools:undefined} mode={tab==='assigned'?'assigned':'history'} role={role} language={language} reload={reload} initialAssignmentId={tab==='assigned'?standalone?.assignmentId||assignedFocus:undefined} onAssignmentBack={()=>standalone?standalone.changeTab(tikQuizPath('assigned')):setAssignedFocus(undefined)} onAssignmentSelect={standalone?openAssignment:undefined} separateRoutes={Boolean(standalone)} onOpen={openAttempt} onStart={setPracticeSource} onBrowseLibrary={catalogueAllowed?()=>changeTab("bank"):undefined}/></Suspense>:<>
    <form className="quiz-catalog-filters" onSubmit={event=>{event.preventDefault();setFilters(old=>({...old,search:searchInput.trim()}));}}>
     <div className={'quiz-filter-bar'+(inlineTools?' quiz-filter-inline':'')}>
     <FilterField label={t('quiz.searchPlaceholder')} className="quiz-catalog-search">{id=><div className="quiz-search-input"><Search size={17} aria-hidden="true"/><input ref={searchField} type="search" id={id} value={searchInput} maxLength={100} placeholder={inlineTools?compactLabel('搜索测验','Search quizzes'):t('quiz.searchPlaceholder')} onChange={event=>setSearchInput(event.target.value)}/></div>}</FilterField>
     <Button type="button" variant="outline" className="quiz-filter-toggle" data-testid="quiz-filter-toggle" ref={filterTrigger} aria-expanded={filtersOpen||Boolean(mobileFilters)} aria-controls="quiz-expanded-filters" onClick={toggleFilters}><SlidersHorizontal size={17}/>{t('筛选')}{filterLabels.length>0&&<span className="quiz-filter-count">{filterLabels.length}</span>}</Button>
     {inlineTools&&tools}
     </div>
     {mobileFilters?<Dialog open onOpenChange={open=>{if(!open)setMobileFilters(null);}}>
       <DialogContent className="quiz-filter-sheet" layout="framed" placement="bottom" lang={language==='zh'?'zh-CN':'en'}
         onCloseAutoFocus={event=>{event.preventDefault();filterTrigger.current?.focus({preventScroll:true});}}>
        <DialogHeader>
         <DialogTitle>{t('筛选')}</DialogTitle>
         <DialogDescription>{compactLabel('更改选项后自动筛选。','Results update as you choose.')}</DialogDescription>
        </DialogHeader>
        <DialogBody>{filterPanel}</DialogBody>
        <DialogFooter>
         <Button type="button" variant="outline" disabled={!hasFilters&&filters.sort==='latest'&&!searchInput} onClick={clearFilters}>{t('quiz.clearFilters')}</Button>
         <Button type="button" onClick={()=>setMobileFilters(null)}>{compactLabel('查看结果','View results')}</Button>
        </DialogFooter>
       </DialogContent>
     </Dialog>:filterPanel}
     {(hasFilters||filters.sort!=='latest')&&<div className="quiz-filter-summary"><p>{[filters.search&&'“'+filters.search+'”',...filterLabels].filter(Boolean).join(' · ')}</p><Button type="button" variant="ghost" onClick={clearFilters}>{t('quiz.clearFilters')}</Button></div>}
    </form>
   {actionError&&<div className="quiz-error" role="alert"><span>{t(actionError)}</span>{actionRetry&&<Button variant="outline" onClick={actionRetry}>{t('quiz.retry')}</Button>}</div>}

    {loadError&&!items.length&&!catalogueError&&<ReadFailure title={compactLabel('题目列表未能加载','Could not load this list')}
     detail={loadError==='quiz.unavailable'&&hasFilters?compactLabel('已保留筛选条件，请稍后重试。','Your filters are still applied. Try again in a moment.'):t(loadError)}
     retry={t('quiz.retry')} returnFocus={searchField} onRetry={async()=>{if(!listAbort.current)await load();}}/>}
    {loading&&!items.length&&!catalogueError&&loadingState()}
    {!loading&&!loadError&&!catalogueError&&!items.length&&emptyState(hasFilters?'quiz.noMatches':workedTab?'quiz.noWorked':!bank?'quiz.noDrafts':'quiz.noBank')}
    <span className="sr-only" role="status" aria-atomic="true">{!loading&&!loadError&&items.length>0?compactLabel('已显示 '+items.length+' 项',items.length+' shown'):''}</span>
    <div className="quiz-list" aria-busy={loading}>{items.map(item=>itemCard(item))}</div>{nextOffset!==null&&<div className="quiz-list-pagination">{loadError&&<p className="quiz-error" role="alert" data-error-popup-ignore>{t(loadError)}</p>}<Button type="button" data-testid="quiz-load-more" variant="outline" disabled={loading} aria-busy={loading} onClick={()=>void load(nextOffset)}>{t(loading?'quiz.loading':loadError?'quiz.retry':'quiz.more')}</Button></div>}
   </>}
  </section>
  {opening?.mode==='preview'&&<Dialog open onOpenChange={value=>{if(!value)cancelOpening();}}><DialogContent className="quiz-player-dialog quiz-opening" showCloseButton={false}><div className="quiz-player-heading"><DialogTitle>{opening.item.title}</DialogTitle><Button variant="ghost" className="quiz-player-close" aria-label={t('quiz.close')} onClick={cancelOpening}><X size={20}/></Button></div><DialogDescription>{t('quiz.previewNotice')}</DialogDescription>{openingBody()}</DialogContent></Dialog>}
  {importOpen&&author&&can("quizzes.import")&&facets.maintenanceImport&&<Suspense fallback={<p role="status">{t('quiz.loading')}</p>}><QuizImportDialog language={language} worked={workedTab} disabled={busy!==null} onImport={importFile} onClose={()=>setImportOpen(false)}/></Suspense>}
  {composeOpen&&<Suspense fallback={<p role="status">{t('quiz.loading')}</p>}><QuizComposeDialog onClose={()=>setComposeOpen(false)} onCreated={id=>{setComposeOpen(false);setTab('mine');facetCache.current.clear();void api<LocalQuiz&{error?:string}>('/api/quizzes?id='+encodeURIComponent(id)).then(data=>setEditor(data)).catch(error=>setActionError(errorCode(error)));setReload(value=>value+1);}}/></Suspense>}
  {reporting&&<Suspense fallback={<p role="status">{t('quiz.loading')}</p>}><QuizReportDialog quizId={reporting} onClose={()=>setReporting(null)}/></Suspense>}
  {preview&&<Suspense fallback={<p role="status">{t('quiz.loading')}</p>}><QuizPlayer content={preview.content} solutions={preview.solutions} creator={preview.creator} onClose={()=>setPreview(null)}/></Suspense>}
  {practiceSource&&<Suspense fallback={loadingState()}><QuizPracticeStart source={practiceSource} onClose={()=>setPracticeSource(null)} onOpen={id=>{setPracticeSource(null);openAttempt(id);setReload(value=>value+1);}}/></Suspense>}
  {allocation&&can("quizAssignments.assign")&&<Suspense fallback={loadingState()}><QuizAllocateDialog source={allocation} onClose={()=>setAllocation(null)} onAssigned={id=>{setAllocation(null);openAssignment(id);setReload(value=>value+1);}}/></Suspense>}
  {attemptId&&<Suspense fallback={<p role="status">{t('quiz.loading')}</p>}><QuizPracticePlayer attemptId={attemptId} language={language} onClose={()=>{setAttemptId(null);setReload(value=>value+1);}} onChanged={()=>setReload(value=>value+1)}/></Suspense>}
  <Dialog open={Boolean(deleting)&&can("quizzes.delete")} onOpenChange={open=>{if(!open&&busy!=='delete'){setDeleting(null);deleteOperation.current=null;}}}><DialogContent className="quiz-confirm-dialog quiz-library-dialog"><DialogTitle>{t('quiz.deleteQuiz')}</DialogTitle><DialogDescription>{t('quiz.deleteQuizConfirm').replace('{title}',deleting?.title||'')}</DialogDescription>{actionError&&deleting&&<p className="quiz-error" role="alert">{t(actionError)}</p>}<div className="quiz-confirm-actions"><Button variant="outline" disabled={busy==='delete'} onClick={()=>{setDeleting(null);deleteOperation.current=null;}}>{t('quiz.cancel')}</Button><Button adminGrant="quizzes.delete" variant="destructive" disabled={busy==='delete'} onClick={()=>void deleteQuiz()}>{t('quiz.removeConfirm')}</Button></div></DialogContent></Dialog>
 </div>;
}
