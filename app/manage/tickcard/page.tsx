import type {Metadata} from 'next';
import {notFound,redirect} from 'next/navigation';
import {headers} from 'next/headers';
import {KronikSettings} from '@/components/kronik-settings';
import {tickCardAdminViewer} from '@/lib/tickcard-access';
import {campaignAdmin} from '@/lib/kronik-rewards';
import {tickCardName} from '@/lib/kronik-rewards-rules';
import {tickLearnAccountOrigin,tickMinderApexOrigin} from '@/lib/ticklearn-routes';
import '@/components/legal-document.css';
import '@/components/tickgame-demo.css';

export const metadata:Metadata={title:tickCardName+' · Admin',robots:{index:false,follow:false}};
export const dynamic='force-dynamic';

export default async function Page({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  const host=(await headers()).get('host');
  if (host!==new URL(tickLearnAccountOrigin).host&&host!==new URL(tickMinderApexOrigin).host) notFound();
  const language=(await searchParams).lang==='en'?'en':'zh';
  const viewer=await tickCardAdminViewer();
  if(!viewer) redirect('/?lang='+language);
  if(!await campaignAdmin(viewer))notFound();
  return <main className="legal-shell legal-reader tickgame-shell" lang={language==='zh'?'zh-CN':'en'}>
    <header className="legal-topbar">
      <span className="legal-brand tickgame-brand"><img src="/branding/tickcard-icon.png" width={44} height={44} alt=""/><strong>{tickCardName}</strong></span>
      <a className="legal-back tickgame-back" href={'/?lang='+language}>{language==='zh'?'返回 TickMinder':'Back to TickMinder'}</a>
    </header>
    <article className="legal-paper tickgame-demo">
      <h1>{language==='zh'?'TickCard 活动设置':'TickCard activity settings'}</h1>
      <KronikSettings language={language}/>
    </article>
  </main>;
}
