// Markdown and plain-text files (.md, .markdown, .txt): read on the board (a preview of the beginning
// on the card), inside the card, or full screen (TextReader.jsx). The parser and the highlighter
// (markdown.js) load the first time one is shown, like pdf.js for PDFs.
import { useEffect, useState } from 'react';
import { PDF_SUPPORTED, fileUrl, isPdf } from './pdf.js';

export const isMarkdown = (f) => !!f && (/^\.(md|markdown)$/i.test(f.ext || '') || /\.(md|markdown)$/i.test(f.name || '') || f.mime === 'text/markdown');
export const isText = (f) => !!f && (isMarkdown(f) || /^\.txt$/i.test(f.ext || '') || /\.txt$/i.test(f.name || ''));
// Files that open in a reader (full screen, or inside their card) rather than downloading.
export const readable = (f) => (isPdf(f) && PDF_SUPPORTED) || isText(f);
// Bigger files aren't drawn (a phone would stall on a huge page); they offer Download instead.
export const TEXT_MAX = 2 * 1024 * 1024;
// The beginning shown on the card.
const PREVIEW_BYTES = 3000;

let lib = null;
export function loadMarkdown() {
  lib ??= import('./markdown.js');
  lib.catch(() => (lib = null)); // a dropped download can be tried again
  return lib;
}

// A file's text, decoded as UTF-8 (a byte-order mark dropped). part: only the first bytes, cut at the
// last whole line. Files never change once uploaded, so each is fetched once per visit.
const got = new Map();
export function readText(fileId, part = false) {
  const key = fileId + (part ? ':part' : '');
  if (!got.has(key)) {
    const job = fetch(fileUrl(fileId), { credentials: 'same-origin', headers: part ? { Range: `bytes=0-${PREVIEW_BYTES - 1}` } : {} })
      .then(async (r) => {
        if (!r.ok) throw new Error(`the server answered ${r.status}`);
        let bytes = new Uint8Array(await r.arrayBuffer());
        const cut = part && (r.status === 206 || bytes.length > PREVIEW_BYTES);
        if (cut) bytes = bytes.subarray(0, PREVIEW_BYTES);
        let text = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
        if (cut && bytes.length >= PREVIEW_BYTES) text = text.slice(0, Math.max(text.lastIndexOf('\n'), 0) || text.length);
        return text;
      })
      .catch((e) => {
        got.delete(key);
        throw e;
      });
    got.set(key, job);
    if (got.size > 30) got.delete(got.keys().next().value); // keep a few, not every file ever read
  }
  return got.get(key);
}

// The file as safe HTML (markdown.js).
export async function renderFile(file, part = false) {
  const [m, text] = await Promise.all([loadMarkdown(), readText(file.id, part)]);
  return isMarkdown(file) ? m.renderMarkdown(text) : m.renderPlain(text);
}

// For a component: { html } once drawn, { error } if it can't be, { big } for a file over TEXT_MAX
// (part: the beginning is still shown), {} meanwhile.
export function useTextHtml(file, part = false) {
  const big = !part && file?.size > TEXT_MAX;
  const [st, setSt] = useState({});
  useEffect(() => {
    if (!file || big) return;
    let live = true;
    setSt({});
    renderFile(file, part).then(
      (html) => live && setSt({ html }),
      (error) => live && setSt({ error })
    );
    return () => {
      live = false;
    };
  }, [file?.id, part, big]); // eslint-disable-line react-hooks/exhaustive-deps
  return big ? { big: true } : st;
}
