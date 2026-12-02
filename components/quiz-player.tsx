'use client';
import {useEffect,useState} from 'react';import {ChevronLeft,ChevronRight,Clock3,Check,X} from 'lucide-react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';import {Button} from '@/components/ui/button';
import {QuizMath} from '@/components/quiz-math';import {t} from '@/lib/i18n';
import {QuizPicture} from '@/components/quiz-picture';
import {quizQuestionLanguages,quizReadText,quizReadingLanguageLabel,type QuizContent,type QuizReadingLanguage,type QuizSolution} from '@/lib/quiz';
import {practiceQuestions} from '@/lib/quiz-sampling';
import '@/app/quiz-player-wave3.css';
function shuffled<T>(a:T[]){return a.map(x=>({x,n:Math.random()})).sort((a,b)=>a.n-b.n).map(x=>x.x);}
type PlayerProps={content:QuizContent;onClose:()=>void;source?:(id:string)=>string;creator?:string;presentation?:'page'|'dialog';solutions?:QuizSolution[]};

export default function QuizPlayer(props:PlayerProps){
 return props.content.mode==='worked_solution'?<WorkedQuizPlayer {...props}/>:<GradedQuizPreview {...props}/>;
}

function WorkedQuizPlayer({content,onClose,source,creator,presentation='dialog',solutions=[]}:PlayerProps){
 const [index,setIndex]=useState(0),[preferredLanguage,setPreferredLanguage]=useState<QuizReadingLanguage>('primary');
 const [revealed,setRevealed]=useState(false);
 const q=content.questions[index],languages=quizQuestionLanguages(q,content.primaryLanguage);
 const language=languages.includes(preferredLanguage)?preferredLanguage:languages[0]||'primary';
 const prompt=quizReadText(q.prompt,language),solution=solutions.find(result=>result.questionId===q.id)?.explanation;
 const page=presentation==='page',Title=page?'h1':DialogTitle,Description=page?'p':DialogDescription;
 function move(next:number){setRevealed(false);setIndex(next);}
 const body=<>
  <div className="quiz-player-heading"><Title>{content.title}</Title><Button type="button" variant="ghost" className="quiz-player-close" aria-label={t('quiz.close')} onClick={onClose}><X size={20} aria-hidden="true"/></Button></div>
  <Description>{t('quiz.workedNote')}{creator&&<span className="quiz-player-creator">{t('quiz.creator')} · {creator}</span>}</Description>
  <div className="quiz-player-top"><span>{t('quiz.questions')} {index+1} / {content.questions.length}</span>{languages.length>1&&<select aria-label={t('quiz.questionDisplayLanguage')} value={language} onChange={event=>setPreferredLanguage(event.target.value as QuizReadingLanguage)}>{languages.map(code=><option key={code} value={code}>{quizReadingLanguageLabel(code,content.primaryLanguage)}</option>)}</select>}</div>
  <section className="quiz-player-question" key={q.id}>
   {prompt&&<h3><QuizMath text={prompt}/></h3>}
   {q.imageId&&<QuizPicture id={q.imageId} source={source} alt={t('quiz.promptImage')}/>}
   {q.extraImageIds.map((id,imageIndex)=><QuizPicture key={imageIndex} id={id} source={source} alt={t('quiz.promptImage')}/>)}
   {Boolean(solution||q.solutionImageId)&&<Button type="button" variant="outline" aria-expanded={revealed} onClick={()=>setRevealed(value=>!value)}>{t(revealed?'quiz.hideSolution':'quiz.showSolution')}</Button>}
   {revealed&&<div className="quiz-worked-solution">{solution&&<QuizMath text={solution}/>}
    {q.solutionImageId&&<QuizPicture id={q.solutionImageId} source={source} alt={t('quiz.solutionImage')}/>}
   </div>}
  </section>
  <div className="quiz-player-nav">
   <Button type="button" variant="outline" disabled={index===0} onClick={()=>move(index-1)}><ChevronLeft size={17}/>{t('quiz.previous')}</Button>
   <Button type="button" disabled={index===content.questions.length-1} onClick={()=>move(index+1)}>{t('quiz.next')}<ChevronRight size={17}/></Button>
  </div>
 </>;
 if(page)return <section className="quiz-player-dialog quiz-player-wave3 quiz-preview-wave3 tikquiz-form-page">{body}</section>;
 return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className="quiz-player-dialog quiz-player-wave3 quiz-preview-wave3" overlayClassName="content-edit-overlay" showCloseButton={false}>{body}</DialogContent></Dialog>;
}

function GradedQuizPreview({content,onClose,source,creator,presentation='dialog'}:PlayerProps){
 const page=presentation==='page',Title=page?'h1':DialogTitle,Description=page?'p':DialogDescription;
 const [questions]=useState(()=>{const qs=practiceQuestions(content);return qs.map(q=>({...q,options:content.shuffleOptions?shuffled(q.options):q.options}));}),[index,setIndex]=useState(0),[preferredLanguage,setPreferredLanguage]=useState<QuizReadingLanguage>('primary'),[responses,setResponses]=useState<Record<string,string>>({}),[remaining,setRemaining]=useState(content.timeLimitSeconds),[done,setDone]=useState(false);
 useEffect(()=>{if(remaining===null||done)return;const deadline=Date.now()+remaining*1000;const timer=setInterval(()=>{const n=Math.max(0,Math.ceil((deadline-Date.now())/1000));setRemaining(n);if(!n)setDone(true);},250);return()=>clearInterval(timer);},[done]); // fixed deadline for this preview
 const q=questions[index],languages=quizQuestionLanguages(q,content.primaryLanguage);
 const language=languages.includes(preferredLanguage)?preferredLanguage:languages[0]||'primary';
 const body=<><div className="quiz-player-heading"><Title>{content.title}</Title><Button type="button" variant="ghost" className="quiz-player-close" aria-label={t('quiz.close')} onClick={onClose}><X size={20} aria-hidden="true"/></Button></div><Description className={page?'tikquiz-preview-description':undefined}>{t('quiz.previewNotice')}{creator&&<span className="quiz-player-creator">{t('quiz.creator')} · {creator}</span>}</Description>{done?<div className="quiz-preview-done"><Check size={36}/><h3>{t(remaining===0?'quiz.timeUp':'quiz.previewDone')}</h3><p>{t('quiz.previewEndNote')}</p><Button onClick={onClose}>{t('quiz.close')}</Button></div>:<>
 <div className="quiz-player-top"><span>{index+1} / {questions.length}</span><span>{q.points} {t('quiz.points')}</span>{remaining!==null&&<span role="timer"><Clock3 size={16}/>{Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</span>}{languages.length>1&&<><label className="sr-only" htmlFor="quiz-question-language">{t('quiz.questionDisplayLanguage')}</label><select id="quiz-question-language" value={language} onChange={event=>setPreferredLanguage(event.target.value as QuizReadingLanguage)}>{languages.map(code=><option key={code} value={code}>{quizReadingLanguageLabel(code,content.primaryLanguage)}</option>)}</select></>}</div>
 <progress value={index+1} max={questions.length} aria-label={t('quiz.questions')}/>
 <section className="quiz-player-question"><h3><QuizMath text={quizReadText(q.prompt,language)}/></h3>{q.imageId&&<QuizPicture id={q.imageId} source={source} alt={t('quiz.promptImage')}/>} {q.extraImageIds.map(id=><QuizPicture key={id} id={id} source={source} alt={t('quiz.promptImage')}/>)}</section>
 {q.options.length?<div className="quiz-answer-grid">{q.options.map((o,i)=><div className={'quiz-answer-cell'+(responses[q.id]===o.id?' is-selected':'')} key={o.id}><button type="button" className="quiz-option-button" aria-pressed={responses[q.id]===o.id} onClick={()=>setResponses(v=>({...v,[q.id]:o.id}))}><span className="quiz-option-letter">{String.fromCharCode(65+i)}</span><QuizMath text={quizReadText(o.text,language)}/>{responses[q.id]===o.id&&<Check size={20}/>}</button>{o.imageId&&<QuizPicture id={o.imageId} source={source} alt={t('quiz.optionImage')+' '+String.fromCharCode(65+i)}/>}</div>)}</div>:<label className="quiz-field">{t('quiz.yourAnswer')}{q.answerUnit&&<span>{t('quiz.answerUnit')} · {q.answerUnit}</span>}<textarea value={responses[q.id]||''} rows={q.type==='written'?5:2} onChange={e=>setResponses(v=>({...v,[q.id]:e.target.value}))}/></label>}
 <div className="quiz-player-nav"><Button variant="outline" disabled={index===0} onClick={()=>setIndex(i=>i-1)}><ChevronLeft size={17}/>{t('quiz.previous')}</Button><Button onClick={()=>index===questions.length-1?setDone(true):setIndex(i=>i+1)}>{t(index===questions.length-1?'quiz.finish':'quiz.next')}<ChevronRight size={17}/></Button></div>
 </>}</>;
 if(page)return <section className="quiz-player-dialog quiz-player-wave3 quiz-preview-wave3 tikquiz-form-page">{body}</section>;
 return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className="quiz-player-dialog quiz-player-wave3 quiz-preview-wave3" overlayClassName="content-edit-overlay" showCloseButton={false}>{body}</DialogContent></Dialog>;
}
