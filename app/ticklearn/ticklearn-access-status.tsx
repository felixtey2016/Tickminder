'use client';

import {useState} from 'react';
import {TickLearnSessionHistory} from '@/components/ticklearn-navigation';
import type {TickLearnAccountIssue} from '@/lib/ticklearn-access';
import {signOutLearningBrowser} from '@/lib/ticklearn-browser-session';
import {tickLearnAuthLink,tickLearnContinue,tickLearnStudyOrigin,tickMinderApexOrigin,type TickLearnLanguage} from '@/lib/ticklearn-routes';
import './ticklearn-portal.css';

const copy = {
  zh: {
    pending: ['账号等待审批', '你已登录。请联系补习中心管理员分配角色，审批后再重新检查。'],
    setup: ['请先完成账号设置', '请前往 TickMinder 设置用户名和密码，或更换临时密码。'],
    unavailable: ['当前账号无法访问此内容', '请确认账号权限，或换一个有访问权限的账号。'],
    retry: '重新检查', settings: '前往 TickMinder', home: '返回 TickLearn', switchAccount: '退出并切换账号', error: '退出失败，请重试。',
  },
  en: {
    pending: ['Waiting for account approval', 'You are signed in. Ask your tuition centre administrator to assign a role, then check again.'],
    setup: ['Complete your account setup', 'Go to TickMinder to set up your username and password or change your temporary password.'],
    unavailable: ['This account cannot access this content', 'Check your account permissions or switch to an account with access.'],
    retry: 'Check again', settings: 'Go to TickMinder', home: 'Back to TickLearn', switchAccount: 'Sign out and switch account', error: 'Could not sign out. Please try again.',
  },
  ms: {
    pending: ['Menunggu kelulusan akaun', 'Anda sudah log masuk. Minta pentadbir pusat tuisyen menetapkan peranan, kemudian semak semula.'],
    setup: ['Lengkapkan persediaan akaun', 'Buka TickMinder untuk menetapkan nama pengguna dan kata laluan atau menukar kata laluan sementara.'],
    unavailable: ['Akaun ini tiada akses kepada kandungan ini', 'Semak kebenaran akaun atau tukar kepada akaun yang mempunyai akses.'],
    retry: 'Semak semula', settings: 'Ke TickMinder', home: 'Kembali ke TickLearn', switchAccount: 'Log keluar dan tukar akaun', error: 'Log keluar gagal. Sila cuba lagi.',
  },
};

export function TickLearnAccessStatus({issue,destination,language,accountId,setupOrigin}: {
  issue: TickLearnAccountIssue; destination: string; language: TickLearnLanguage; accountId: string; setupOrigin?: string;
}) {
  const words = copy[language];
  const [title,description] = words[issue];
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const home = new URL('/ticklearn/study', tickLearnStudyOrigin);
  home.searchParams.set('lang', language);

  async function switchAccount() {
    setBusy(true);
    setError(false);
    try {
      await signOutLearningBrowser(accountId);
      document.documentElement.setAttribute('data-ticklearn-private-hidden', '');
      window.location.replace(tickLearnAuthLink(destination, language));
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  return <main className="ticklearn-portal" lang={language}>
    <TickLearnSessionHistory/>
    <section className="ticklearn-portal-card">
      <h1>{title}</h1>
      <p>{description}</p>
      <div className="ticklearn-form">
        <div className="ticklearn-auth-options">
          {issue === 'setup' ?
            <a href={setupOrigin || tickMinderApexOrigin}>{words.settings}</a> :
            <a href={tickLearnContinue(new URL(destination)).href}>{words.retry}</a>}
          {issue === 'unavailable' && <a href={home.href}>{words.home}</a>}
        </div>
        <button type="button" disabled={busy} onClick={switchAccount}>{words.switchAccount}</button>
      </div>
      {error && <p className="ticklearn-portal-error" role="alert">{words.error}</p>}
    </section>
  </main>;
}
