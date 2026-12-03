import {tickLearnSessionOrigins} from './ticklearn-routes';

async function signOutOrigin(origin: string) {
  const response = await fetch(new URL('/api/auth', origin), {
    method: 'DELETE', cache: 'no-store', credentials: 'include', keepalive: true,
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error('Sign-out failed');
}

export async function signOutLearningBrowser() {
  const origin = window.location.origin;
  if (tickLearnSessionOrigins.includes(origin)) {
    const siblings = tickLearnSessionOrigins.filter(site => site !== origin);
    // Keep the initiating session available for another attempt if a sibling fails.
    const results = await Promise.allSettled(siblings.map(signOutOrigin));
    if (results.some(result => result.status === 'rejected')) throw new Error('Sign-out failed');
  }
  await signOutOrigin(origin);
}
