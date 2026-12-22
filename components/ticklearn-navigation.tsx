import {ArrowLeft} from 'lucide-react';
import {tickLearnHomeLabel,tickLearnNavStyles,tickLearnSessionScript,tickLearnDestinations,tickMinderReturnItem,type TickLearnProduct} from '@/lib/ticklearn-navigation';
import type {TickLearnLanguage,TickMinderEntry} from '@/lib/ticklearn-routes';

export function TickLearnSessionHistory({verifySession = false}: {verifySession?: boolean}) {
  return <>
    {verifySession && <meta name="ticklearn-verify-session" content="1"/>}
    <link rel="stylesheet" href={tickLearnNavStyles} precedence="default"/>
    <script src={tickLearnSessionScript} async/>
  </>;
}

export function TickLearnNavigation({active,language,minderEntry,verifySession}:{active?:TickLearnProduct|'home'|'settings';language:TickLearnLanguage;minderEntry?:TickMinderEntry;verifySession?:boolean}) {
  return <>
    <TickLearnSessionHistory verifySession={verifySession}/>
    <nav className="ticklearn-product-nav" aria-label="TickLearn">
      {tickLearnDestinations(language,minderEntry).map(({key,name,href,mark,shortName}) =>
        <a key={key} data-product={key} href={href} aria-label={name} aria-current={active===key?'page':undefined}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.85" aria-hidden="true"><path d={mark}/></svg>
          <span className="learn-nav-label">{name}</span>
          <span className="learn-nav-abbr">{shortName}</span>
        </a>)}
    </nav>
  </>;
}

export function TickLearnBack({href,language,minderEntry,localLabel}:{href:string;localLabel?:string;language:TickLearnLanguage;minderEntry?:TickMinderEntry}) {
  const target=localLabel?null:tickMinderReturnItem(language,minderEntry);
  const label=localLabel??target?.name??tickLearnHomeLabel(language);
  return <span className="ticklearn-back-slot"><a className={'ticklearn-back-button'+(target?' ticklearn-back-button--minder':'')} href={target?.href??href} aria-label={label} title={label}>
    <ArrowLeft size={19} aria-hidden="true"/>
    {target?<span>{target.name}</span>:<span className="ticklearn-back-caption">{label}</span>}
  </a></span>;
}
