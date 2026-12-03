import {tickLearnLogoutAccountHeader,tickLearnSessionOrigins} from './ticklearn-routes';

export async function signOutLearningBrowser(accountId?: string) {
  const origin = window.location.origin;
  const options = {method: 'DELETE', cache: 'no-store', credentials: 'include'} as const;
  const response = await fetch('/api/auth', options);
  if (!response.ok) throw new Error('Sign-out failed');

  if (!accountId || !tickLearnSessionOrigins.includes(origin)) return;
  await Promise.allSettled(tickLearnSessionOrigins.filter(site => site !== origin).map(site =>
    fetch(new URL('/api/auth', site), {...options, keepalive: true, signal: AbortSignal.timeout(4500),
      headers: {[tickLearnLogoutAccountHeader]: accountId}})));
}
