"use client";

import {useEffect,useState} from 'react';
import {Moon,Sun} from 'lucide-react';
import {ThemeProvider,useTheme} from 'next-themes';

const cookieName='ticklearn_theme';
const storageKey='tickminder.appearance';
const supportedTheme=(value:unknown)=>value==='dark'||value==='light'?value:null;

function sharedTheme() {
  try {
    return supportedTheme(document.cookie.match(/(?:^|;\s*)ticklearn_theme=(light|dark)(?:;|$)/)?.[1]);
  } catch {return null;}
}

function rememberSharedTheme(theme:'light'|'dark') {
  const host=window.location.hostname;
  // Never use a provider-wide cookie. Only appearance is shared across these apps.
  const scope=['tickminder.com','tickminder-qa-ngedu.workers.dev'].find(domain=>
    host===domain||host.endsWith('.'+domain));
  if(!scope)return;
  try {
    document.cookie=cookieName+'='+theme+'; Max-Age=31536000; Domain='+scope+'; Path=/; Secure; SameSite=Lax';
  } catch { /* Local appearance still works when cookies are disabled. */ }
}

function SynchronizeAppearance() {
  const {theme,setTheme}=useTheme();
  useEffect(()=>{
    const sync=()=>{
      const preferred=sharedTheme();
      if(preferred){
        if(preferred!==theme)setTheme(preferred);
        return;
      }
      const current=supportedTheme(theme);
      if(current)rememberSharedTheme(current);
    };
    sync();
    const changes='cookieStore' in window ? window.cookieStore as EventTarget : null;
    changes?.addEventListener('change',sync);
    window.addEventListener('focus',sync);
    window.addEventListener('pageshow',sync);
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      changes?.removeEventListener('change',sync);
      window.removeEventListener('focus',sync);
      window.removeEventListener('pageshow',sync);
      document.removeEventListener('visibilitychange',sync);
    };
  },[setTheme,theme]);
  return null;
}

export function AppearanceProvider({children}:{children:React.ReactNode}) {
  return <ThemeProvider attribute="class" storageKey={storageKey} defaultTheme="light" enableSystem={false} disableTransitionOnChange><SynchronizeAppearance/>{children}</ThemeProvider>;
}

export function useAppearance() {
  const {theme,setTheme}=useTheme();
  const [ready,setReady]=useState(false);
  useEffect(()=>setReady(true),[]);
  return {dark:ready&&theme==='dark',changeAppearance(next:'light'|'dark'){rememberSharedTheme(next);setTheme(next);}};
}

export function AppearanceToggle({language='zh',showLabel=false,compact=false}:{language?:'zh'|'en'|'ms';showLabel?:boolean;compact?:boolean}) {
  const {dark,changeAppearance}=useAppearance();
  const label=language==='zh'?(dark?'切换浅色外观':'切换深色外观'):language==='ms'?(dark?'Gunakan tema cerah':'Gunakan tema gelap'):(dark?'Use light appearance':'Use dark appearance');
  return <button type="button" className={'appearance-toggle'+(compact?' ticklearn-appearance':'')} aria-label={label} title={label} aria-pressed={dark} onClick={()=>changeAppearance(dark?'light':'dark')}>
    {dark?<Sun size={19} aria-hidden="true"/>:<Moon size={19} aria-hidden="true"/>}
    {showLabel&&<span>{label}</span>}
  </button>;
}

/** Portalled controls inherit from the document, outside a localized main. */
export function DocumentLanguage({language}:{language:'zh'|'ms'|'en'}) {
  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : language;
  }, [language]);
  return null;
}
