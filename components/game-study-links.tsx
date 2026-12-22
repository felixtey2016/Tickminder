'use client';

import {useSyncExternalStore} from 'react';
import {TickLearnNavigation,TickLearnBack} from './ticklearn-navigation';
import {tickLearnStudyOrigin,type TickMinderEntry} from '@/lib/ticklearn-routes';

function subscribe(refresh:()=>void) {
  window.addEventListener('popstate',refresh);
  return ()=>window.removeEventListener('popstate',refresh);
}
const fromMalay=()=>new URLSearchParams(location.search).get('learnLang')==='ms';

export function GameStudyLinks({language,minderEntry,href,localLabel,returnMalay=false}:{
  language:'en'|'zh'; minderEntry?:TickMinderEntry; href?:string;localLabel?:string;returnMalay?:boolean;
}) {
  // Use the route's language even when a link is followed before hydration.
  const malay=useSyncExternalStore(subscribe,fromMalay,()=>returnMalay);
  const homeLanguage=malay&&language==='en'?'ms':language;
  if(!href)return <TickLearnNavigation active="game" language={homeLanguage} minderEntry={minderEntry}/>;
  const url=homeLanguage==='ms'&&href.startsWith(tickLearnStudyOrigin+'/ticklearn/study')
    ? href.replace(/([?&])lang=en\b/,'$1lang=ms') : href;
  return <TickLearnBack localLabel={localLabel} language={homeLanguage} minderEntry={minderEntry} href={url}/>;
}
