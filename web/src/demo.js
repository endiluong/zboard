// True in the online demo build (web/demo/build.mjs), where the server runs in this browser.
/* global __ZB_DEMO__ */
export const DEMO = typeof __ZB_DEMO__ !== 'undefined' && __ZB_DEMO__ === true;
export const REPO_URL = 'https://github.com/endiluong/zboard';

// Forget everything in this browser and start again with the made-up moodboard (web/demo/moodboard.js).
export async function resetDemo() {
  const sw = navigator.serviceWorker?.controller;
  if (sw) {
    await new Promise((resolve) => {
      const done = (e) => e.data?.type === 'reset-done' && (navigator.serviceWorker.removeEventListener('message', done), resolve());
      navigator.serviceWorker.addEventListener('message', done);
      sw.postMessage({ type: 'reset' });
      setTimeout(resolve, 3000);
    });
  }
  try {
    localStorage.removeItem('zb:view:root'); // so the moodboard is fitted to the screen again (Board.jsx)
  } catch {}
  // In bench mode (?bench=1, bench.js) a plain reload would seed and run the bench again at once, so
  // leave bench mode too: Start over then really ends with a new demo.
  const u = new URL(location.href);
  if (u.searchParams.has('bench')) {
    for (const k of ['bench', 'n', 'images', 'auto']) u.searchParams.delete(k);
    location.replace(u.pathname + u.search);
    return;
  }
  location.hash = '';
  location.reload();
}
