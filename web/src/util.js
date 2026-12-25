import DOMPurify from 'dompurify';

// Ids match the server's pattern; getRandomValues also works on plain-http LAN pages.
export function uid() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const byId = (list) => Object.fromEntries((list || []).map((x) => [x.id, x]));

export const COLORS = [
  { id: null, label: 'None' },
  { id: 'yellow', label: 'Yellow' },
  { id: 'green', label: 'Green' },
  { id: 'blue', label: 'Blue' },
  { id: 'pink', label: 'Pink' },
  { id: 'purple', label: 'Purple' },
  { id: 'grey', label: 'Grey' },
];

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

const ALLOWED_TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'h1', 'h2', 'h3', 'p', 'div', 'br', 'ul', 'ol', 'li', 'a', 'span', 'blockquote', 'code', 'pre'];
// Only text and allowed tags with nothing in them, as most notes are: there is nothing to take out. The full
// cleaning makes a whole document each time, and moving over a big board shows hundreds of notes a second.
const NOT_PLAIN = new RegExp(`<(?!/?(?:${ALLOWED_TAGS.join('|')})>)`);

export const sanitize = (html) => (NOT_PLAIN.test(html || '') ? DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR: ['href', 'target', 'rel'] }) : html || '');

export function htmlText(html) {
  const d = document.createElement('div');
  d.innerHTML = sanitize(html);
  return d.textContent || '';
}

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const textToHtml = (s) => escapeHtml(s).split(/\r?\n/).map((l) => `<div>${l || '<br>'}</div>`).join('');

// Only web addresses are ever opened: a javascript: one would run inside ZBoard.
export const isWebLink = (s) => /^https?:\/\//i.test(String(s || ''));
export const isUrl = (s) => /^https?:\/\/[^\s]+$/i.test(String(s || '').trim());

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

// A sort value between two neighbours (either may be missing).
export function sortBetween(a, b) {
  if (a == null && b == null) return 1;
  if (a == null) return b - 1;
  if (b == null) return a + 1;
  return (a + b) / 2;
}

export const isImageFile = (f) => f.type?.startsWith('image/') || /\.(heic|heif|avif)$/i.test(f.name || '');

// The file a card shows: a picture or file card's own, or the picture a board card uses as its cover.
export const cardFileId = (c) => c.data?.fileId || (c.type === 'board' && c.child?.cover?.kind === 'image' ? c.child.cover.fileId : undefined);

// YouTube links: watch, youtu.be, shorts, live and embed URLs. Returns { id, start } or null.
export function youtubeId(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else id = u.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/)?.[1] ?? null;
  }
  if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
  const t = u.searchParams.get('t') || u.searchParams.get('start') || '';
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  const start = m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  return { id, start };
}
