"use client";

import {TickLearnSessionHistory} from '@/components/ticklearn-navigation';
import dynamic from "next/dynamic";
import {useCallback,useEffect,useRef,useState} from "react";
import {reportClientException} from "@/lib/diagnostics-client";
import {BRAND_NAME} from "@/lib/brand";
import {setLanguage,t,type Language} from "@/lib/i18n";
import {readBrowserLanguagePreference,rememberLanguagePreference} from "@/lib/language-preference";
import {groupFetch,setClientGroup} from "@/lib/group-client";
import {alertActionFailure,readApiJson,showActionToast} from "@/lib/action-feedback";
import {LoginForm,AuthLanguageSwitcher,TickMinderMark} from "./login-form";
import type {SchedulerAuth} from "./scheduler";
import {readClientAuth,submitClientAuth,SignupPhoneRequired,type GoogleLogin} from '@/lib/client-auth-read';
import type {StudentContactInput} from '@/lib/student-contact';
import {installPrivateReadEvents} from '@/lib/private-read-lifecycle';
import {PrivateReadInvalidatedError} from '@/lib/private-read-flight';
import {workspaceIdentityKey} from '@/lib/workspace-page-data';
import type {Account} from '@/lib/workspace-client-types';
import {tickLearnAuthLink} from '@/lib/ticklearn-routes';

// Authentication is deliberately outside the management bundle. An anonymous
// visitor only downloads the login/recovery UI; the workspace starts after auth.
const Workspace = dynamic(() => import("./scheduler").then(module => module.Scheduler), {
  ssr: false,
  loading: ({error}) => <WorkspaceStartup error={error}/>,
});
const TikQuiz = dynamic(() => import("./tikquiz-entry"), {
  ssr: false,
  loading: ({error}) => <WorkspaceStartup error={error}/>,
});

function quizAccountReady(account: Account | null | undefined): account is Account {
  if(account?.role==='learner')return !account.mustChangePassword;
  if(account?.tickLearnEnrolled && !account.groupUnavailable)return !account.mustChangePassword;
  return Boolean(account && !account.mustChangePassword && account.nameConfirmedAt &&
    !account.requiresAccountSetup && account.role !== 'pending' && !account.groupUnavailable &&
    !(account.role === 'student' && account.requiresStudentPhone) && !account.showGoogleLinkOnboarding);
}
function WorkspaceStartup({error}:{error?:Error|null}){
  useEffect(()=>{if(error)reportClientException(error,"render_failure");},[error]);
  return <main className="workspace-startup" aria-busy={!error}>
    <TickMinderMark size={56}/>
    <h1>{BRAND_NAME}</h1>
    {error ? <><p role="alert">页面暂时无法加载 / Unable to load the page</p><button type="button" onClick={() => window.location.reload()}>重新加载 / Reload</button></> : <p role="status">正在加载… / Loading…</p>}
  </main>;
}
type GoogleWindow = Window & {google?:{accounts:{id:{
  initialize:(options:{client_id:string;callback:(value:{credential:string})=>void})=>void;
  renderButton:(element:HTMLElement,options:Record<string,unknown>)=>void;
}}}};
export function SchedulerEntry({initialQuizId,quizPath}:{initialQuizId?:string;quizPath?:string}={}){
  const [auth,setAuth]=useState<SchedulerAuth|null>(null);
  const [language,setLanguageState]=useState<Language>("zh"),[ready,setReady]=useState(false);
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0);
  const [invitedGroup,setInvitedGroup]=useState("");
  const [googleSignup,setGoogleSignup]=useState<GoogleLogin|null>(null);
  const googleButton=useRef<HTMLDivElement>(null),inFlight=useRef(false),alive=useRef(true);
  const readLanguage=useCallback(()=>readBrowserLanguagePreference(new URLSearchParams(window.location.search).get('lang')),[]);
  const acceptAuth=useCallback((next:SchedulerAuth)=>{
    if(!next.account){setClientGroup(null);const preference=readLanguage();setLanguage(preference);setLanguageState(preference);}
    setAuth(next);
  },[readLanguage]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(installPrivateReadEvents,[]);
  const legacyView = ready ? new URLSearchParams(window.location.search).get('view') : null;
  const quizDestination = quizPath || (legacyView === 'quizzes' || legacyView === 'quizBank' ? '/quizzes/bank' : undefined);
  const quizOwnsSession = Boolean(quizDestination && quizAccountReady(auth?.account));
  const isTickLearnOnly = auth?.account?.role === 'learner' && !quizDestination;
  const guest = auth !== null && !auth.account;
  const quizNeedsLogin = Boolean(quizDestination && guest);
  const googleClientId = (guest || isTickLearnOnly) && !quizNeedsLogin ? auth?.clientId : undefined;
  useEffect(() => {
    if (!ready || !quizNeedsLogin || !quizDestination) return;
    const destination = quizPath ? window.location.href : new URL(quizDestination, window.location.origin);
    window.location.replace(tickLearnAuthLink(destination, language));
  }, [quizDestination, quizNeedsLogin, quizPath, language, ready]);
  useEffect(()=>{const refresh=()=>{if(auth?.account&&!quizOwnsSession)return;void readClientAuth().then(next=>{if(alive.current)acceptAuth(next);}).catch(error=>{if(alive.current&&!(error instanceof PrivateReadInvalidatedError))setMessage(alertActionFailure(error));});};window.addEventListener('timelyo:auth-refresh',refresh);return()=>window.removeEventListener('timelyo:auth-refresh',refresh);},[acceptAuth,auth?.account,quizOwnsSession]);
  useEffect(()=>{const next=readLanguage();setLanguage(next);},[readLanguage]);
  useEffect(()=>{
    const controller=new AbortController();
    void readClientAuth(controller.signal).then(next=>{
      if(!controller.signal.aborted){setLanguageState(readLanguage());acceptAuth(next);}
    }).catch(error=>{
      if(!controller.signal.aborted&&!(error instanceof PrivateReadInvalidatedError)){
        setLanguageState(readLanguage());setMessage(alertActionFailure(error));
      }
    }).finally(()=>{if(!controller.signal.aborted)setReady(true);});
    return()=>controller.abort();
  },[retry,acceptAuth,readLanguage]);
  useEffect(()=>{
    if(!guest)return;
    const code=new URLSearchParams(location.search).get("group");if(!code)return;
    const controller=new AbortController();
    void groupFetch(`/api/groups?code=${encodeURIComponent(code)}`,{signal:controller.signal,cache:"no-store"}).then(async response=>{
      const result=await readApiJson<{group?:{name:string};error?:string}>(response);
      if(!response.ok)throw new Error(result.error||t("请求失败"));
      if(!controller.signal.aborted)setInvitedGroup(result.group?.name||"");
    }).catch(error=>{if(!controller.signal.aborted)setMessage(alertActionFailure(error));});
    return()=>controller.abort();
  },[guest]);
  const signIn=useCallback(async(body:GoogleLogin | {username:string;password:string},contact?:StudentContactInput)=>{
    if(inFlight.current)return;inFlight.current=true;setBusy(true);setMessage("");
    try{
      const result=await submitClientAuth({...body,...(contact?{phone:contact.phone,phoneKind:contact.kind}:{})});
      const next=result.account?result:await readClientAuth();
      if(alive.current){setGoogleSignup(null);acceptAuth(next);showActionToast('success','登录成功');}
    }catch(error){
      if(!alive.current)return;
      if(error instanceof SignupPhoneRequired && 'credential' in body)setGoogleSignup(body);
      else if(!(error instanceof PrivateReadInvalidatedError))setMessage(alertActionFailure(error));
    }
    finally{inFlight.current=false;if(alive.current)setBusy(false);}
  },[acceptAuth]);
  useEffect(()=>{
    if(!ready||!googleClientId||!googleButton.current)return;
    let active=true;
    const setup=()=>{
      const google=(window as GoogleWindow).google;if(!active||!google||!googleButton.current)return;
      google.accounts.id.initialize({client_id:googleClientId,callback:value=>{if(active)void signIn({...value,groupCode:new URLSearchParams(location.search).get("group")||undefined});}});
      googleButton.current.innerHTML="";
      google.accounts.id.renderButton(googleButton.current,{theme:"outline",size:"large",width:Math.max(200,Math.min(300,googleButton.current.clientWidth)),text:"signin_with",locale:language==="zh"?"zh_CN":"en"});
    };
    if((window as GoogleWindow).google){setup();return()=>{active=false;};}
    let script=document.querySelector<HTMLScriptElement>("#timelyo-google-script");
    if(!script){script=document.createElement("script");script.id="timelyo-google-script";script.src="https://accounts.google.com/gsi/client";script.async=true;script.defer=true;document.head.appendChild(script);}
    script.addEventListener("load",setup);return()=>{active=false;script?.removeEventListener("load",setup);};
  },[ready,googleClientId,language,signIn]);
  function changeLanguage(next:Language){setLanguage(next);setLanguageState(next);rememberLanguagePreference(next);
    const url = new URL(window.location.href);
    if (!quizDestination && url.searchParams.has("lang")) {
      url.searchParams.set("lang", next);
      window.history.replaceState(window.history.state, "", url);
    }
  }
  if(!ready||!auth){
    if(!message)return <WorkspaceStartup/>;
    return <main className="auth-loading"><AuthLanguageSwitcher language={language} change={changeLanguage}/><p role="alert">{message}</p><button type="button" onClick={()=>{setMessage('');setRetry(value=>value+1);}}>{t("重试")}</button></main>;
  }
  if(quizNeedsLogin)return <WorkspaceStartup/>;
  if(!auth.account||isTickLearnOnly)return <LoginForm learningSession={isTickLearnOnly} googleButton={googleButton} clientId={auth.clientId} login={(username,password)=>signIn({username,password})} busy={busy} message={message||(isTickLearnOnly?(language==='zh'?'当前账号可使用 TickLearn，请点上方「进入我的学习」。':'This is a TickLearn account. Choose “Go to my learning” above.'):'')} language={language} changeLanguage={changeLanguage} invitedGroup={invitedGroup} registration={googleSignup?{submit:contact=>signIn(googleSignup,contact),cancel:()=>{setGoogleSignup(null);setMessage('');}}:undefined}/>;
  if(quizDestination && quizAccountReady(auth.account))return <><TickLearnSessionHistory verifySession/><TikQuiz key={workspaceIdentityKey(auth.account)} initialPath={quizDestination} account={auth.account} language={language} changeLanguage={changeLanguage}/></>;
  return <><TickLearnSessionHistory verifySession/><Workspace initialQuizId={initialQuizId} quizPath={quizDestination} initialAuth={auth} onAuthChange={acceptAuth}/></>;
}
