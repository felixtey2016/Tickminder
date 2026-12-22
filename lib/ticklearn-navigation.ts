import {tickMinderEntryQuery,tickLearnAccountOrigin,tickMinderApexOrigin,tickLearnContinue,tickLearnStudyOrigin,tickLearnGameOrigin,tickLearnPlayOrigin,tickLearnProductLanguage,type TickLearnLanguage,type TickMinderEntry} from './ticklearn-routes';
import {isTickCardPath,tickCardName,tickCardPlayPath} from './kronik-rewards-rules';

export const tickLearnNavStyles = '/branding/ticklearn-navigation.css?v=interaction-7';
export const tickLearnSessionScript = '/branding/ticklearn-session.js';
export type TickLearnProduct = 'quiz'|'play'|'game'|'card';
export const tickLearnProducts = [
  {key:'quiz',name:'TickQuiz',path:tickLearnStudyOrigin+'/quizzes',logo:'/tickquiz-logo.webp'},
  {key:'play',name:'TickPlay',path:tickLearnPlayOrigin+'/',logo:'/branding/tickplay-logo.webp'},
  {key:'game',name:'TickGame',path:tickLearnGameOrigin+'/',logo:'/branding/tickgame-logo.webp'},
  {key:'card',name:tickCardName,path:tickLearnStudyOrigin+tickCardPlayPath,logo:'/branding/tickcard-icon.png'},
] as const;

export const tickLearnHomeLogo = '/branding/ticklearn-logo.png';
export function tickLearnHomeItem(language:TickLearnLanguage, entry?:TickMinderEntry) {
  return {key:'home' as const,name:{zh:'首页',en:'Home',ms:'Laman Utama'}[language],
    href:tickLearnStudyOrigin+'/ticklearn/study?lang='+language+tickMinderEntryQuery(entry),logo:tickLearnHomeLogo};
}
export function tickMinderReturnItem(language:TickLearnLanguage, entry?:TickMinderEntry) {
  if (!entry) return null;
  return {href: (entry==='apex'?tickMinderApexOrigin:tickLearnAccountOrigin)+'/',
    name:{zh:'返回 TickMinder',en:'Back to TickMinder',ms:'Kembali ke TickMinder'}[language]};
}

export function tickLearnNavItems(language:TickLearnLanguage, entry?:TickMinderEntry) {
  return [tickLearnHomeItem(language,entry),...tickLearnProducts.map(product=>({
    ...product,href:tickLearnProductHref(product.path,language,entry),
  })),{
    key:'settings' as const,name:{zh:'我的账号',en:'Account',ms:'Akaun saya'}[language],
    href:tickLearnStudyOrigin+'/ticklearn/settings?lang='+language+tickMinderEntryQuery(entry),logo:null,
  }];
}

export function tickLearnProductHref(path:string,language:TickLearnLanguage,entry?:TickMinderEntry) {
  const url = new URL(path);
  const card=url.origin===tickLearnStudyOrigin&&isTickCardPath(url.pathname);
  url.searchParams.set('lang',card?language:tickLearnProductLanguage(language));
  if(!card)url.searchParams.set('learn','1');
  if(!card&&language==='ms')url.searchParams.set('learnLang','ms');
  if(entry)url.searchParams.set('minderFrom',entry);
  if(url.origin===tickLearnPlayOrigin){
    url.searchParams.set('enter','1');
    url.searchParams.set('from',tickLearnStudyOrigin);
  }
  return tickLearnContinue(url).href;
}

/** Shared by React and the HTML-only video page. No HTML in the data model. */
export function tickLearnDestinations(language:TickLearnLanguage,entry?:TickMinderEntry) {
  return tickLearnNavItems(language,entry).map(({key,name,href})=>({
    key,name,href,mark:tickLearnNavMark(key),shortName:tickLearnShortLabel(name,key,language),
  }));
}

export const tickLearnHomeLabel=(lang:TickLearnLanguage)=>({
  zh:'返回 TickLearn',en:'Back to TickLearn',ms:'Kembali ke TickLearn',
})[lang];

// Navigation marks are shared with TickPlay's HTML renderer. Only local, fixed paths.
const marks = {
  home:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  quiz:'M14 3H5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9z M14 3v6h6 M8 14l3 3 5-5',
  play:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Z M10 8.5l5.5 3.5-5.5 3.5z',
  game:'M8 6h8c3 0 4 2 5 7l1 5c0 3-3 3-5 0l-2-3H9l-2 3c-2 3-5 3-5 0l1-5c1-5 2-7 5-7Z M6 10.5h4 M8 8.5v4 M15 11.5h.1 M17.5 9.5h.1',
  card:'M8 3h12v16H8z M5 7l-2 1 2 13 10 .5 M14 7l2.5 4-2.5 4-2.5-4Z',
  settings:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2'
} as const;

export function tickLearnNavMark(key:keyof typeof marks) {
  return marks[key];
}
export function tickLearnShortLabel(name:string,key:keyof typeof marks,language:TickLearnLanguage) {
  if(key==='settings')return {zh:'账号',ms:'Akaun',en:'Account'}[language];
  if(key==='home')return language==='ms'?'Utama':name;
  return name.replace(/^Tick/,'').replace(/\s*\(Beta\)$/i,'');
}
