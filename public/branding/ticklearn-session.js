(() => {
  const root = document.documentElement;
  if (root.hasAttribute('data-ticklearn-session-history')) return;
  root.setAttribute('data-ticklearn-session-history', '');
  const hidden = 'data-ticklearn-private-hidden';

  // A history snapshot can outlive its server session. Freeze it without
  // visible private content and let a fresh request recheck the session.
  let lastCheck = 0;
  let checking = false;

  async function verifyOnReturn() {
    if (document.visibilityState !== 'visible' || checking || root.hasAttribute(hidden) ||
        Date.now() - lastCheck < 1000 || !document.querySelector('meta[name="ticklearn-verify-session"]')) return;
    checking = true;
    lastCheck = Date.now();
    try {
      const result = await fetch('/api/auth', {method: 'HEAD', cache: 'no-store'});
      if (result.status === 401) {
        root.setAttribute(hidden, '');
        window.location.reload();
      }
    } catch {
      // A transient network failure can be retried on the next return.
    } finally {
      checking = false;
    }
  }

  document.addEventListener('visibilitychange', verifyOnReturn);
  window.addEventListener('focus', verifyOnReturn);
  window.addEventListener('pagehide', () => root.setAttribute(hidden, ''));
  window.addEventListener('pageshow', event => {
    if (event.persisted || root.hasAttribute(hidden)) {
      root.setAttribute(hidden, '');
      window.location.reload();
    }
  });
})();
