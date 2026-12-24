// Copy, cut and paste: cards within ZBoard (this tab or another one), and pictures, links and text from elsewhere.
import { useCallback, useEffect, useRef, useState } from 'react';
import { cardTypes } from './Cards.jsx';
import { NOT_YOURS, VIEW_ONLY, canAdd, owns } from './role.js';
import { isUrl, uid } from './util.js';

const EMPTY = new Set();

// Copied cards live in localStorage (shared by every tab) and, as application/x-zboard, on the system clipboard.
const CLIP_KEY = 'zb:clipboard';
const CLIP_TYPE = 'application/x-zboard';
// What the system clipboard gets as text: never empty, or it would keep what it had.
const textOf = (clip) => clip.text || ' ';
function readClip() {
  try {
    const c = JSON.parse(localStorage.getItem(CLIP_KEY));
    return c?.zboard ? c : null;
  } catch {
    return null;
  }
}

// `alone`: only localStorage has these cards, not the system clipboard (yet). Then what that one still holds from an
// earlier copy is not what the user wants.
function setAlone(clip, alone) {
  if (readClip()?.at !== clip.at) return; // something else was copied meanwhile
  try {
    localStorage.setItem(CLIP_KEY, JSON.stringify({ ...clip, alone }));
  } catch {}
}
function newest(clip) {
  const stored = readClip();
  return stored?.alone && stored.at > clip.at ? stored : clip;
}

// The menu has no clipboard event to write into, so use the async API (custom types need the "web " prefix). The
// browser can refuse it, and on plain http there is none.
const toSystemClipboard = (clip) => {
  const text = textOf(clip);
  const there = () => setAlone(clip, false);
  setAlone(clip, true);
  try {
    const item = new ClipboardItem({
      'text/plain': new Blob([text], { type: 'text/plain' }),
      ['web ' + CLIP_TYPE]: new Blob([JSON.stringify(clip)], { type: 'web ' + CLIP_TYPE }),
    });
    navigator.clipboard.write([item]).catch(() => navigator.clipboard.writeText(text)).then(there, () => {});
  } catch {
    navigator.clipboard?.writeText(text).then(there, () => {});
  }
};

/**
 * S: Board.jsx's newest state. pointerWorld: where pasted things go. The rest is what Board.jsx can do.
 * Answers what the keys and the menu use, and cutIds: the cards to show dimmed.
 */
export function useClipboard({ S, boardId, notify, patchCards, createCards, createArrow, load, setSel, addImages, addLink, addText, pointerWorld }) {
  const [cutIds, setCutIds] = useState(cutHere);
  const eventAt = useRef(0);
  function cutHere() {
    const clip = readClip();
    return clip?.cut && clip.board === boardId ? new Set(clip.cards.map((c) => c.id)) : EMPTY;
  }

  const copySelection = useCallback(
    (cut = false, only = null) => {
      const cs = S.current.cards;
      const ids = new Set([...(only || S.current.sel)].filter((id) => cs[id]));
      if (!ids.size) return null;
      for (const c of Object.values(cs)) if (c.column_id && ids.has(c.column_id)) ids.add(c.id);
      if (cut && ![...ids].every((id) => owns(cs[id]))) {
        notify(canAdd() ? NOT_YOURS : VIEW_ONLY);
        return null;
      }
      const cards = [...ids].map((id) => cs[id]);
      const plain = (c) => cardTypes.get(c.type).text(c);
      const clip = {
        zboard: 1,
        cut,
        board: boardId,
        at: Date.now(),
        cards: cards.map(({ child, ...c }) => c),
        arrows: Object.values(S.current.arrows).filter((a) => ids.has(a.from_card) && ids.has(a.to_card)),
        text: cards.map(plain).filter(Boolean).join('\n\n'),
      };
      try {
        localStorage.setItem(CLIP_KEY, JSON.stringify(clip));
      } catch {}
      setCutIds(cut ? ids : EMPTY);
      const top = cards.filter((c) => !c.column_id || !ids.has(c.column_id)).length;
      notify(`${cut ? 'Cut' : 'Copied'} ${top} card${top > 1 ? 's' : ''}`);
      return clip;
    },
    [boardId, notify]
  );

  // Paste copied cards with their top-left corner at `at`. A cut moves the originals instead.
  const pasteClip = useCallback(
    async (clip, at) => {
      const inClip = new Set(clip.cards.map((c) => c.id));
      const top = clip.cards.filter((c) => !c.column_id || !inClip.has(c.column_id));
      if (!top.length) return;
      const minX = Math.min(...top.map((c) => c.x));
      const minY = Math.min(...top.map((c) => c.y));
      const place = (c) => ({ x: Math.round(at.x + c.x - minX), y: Math.round(at.y + c.y - minY) });
      if (clip.cut) {
        try {
          localStorage.removeItem(CLIP_KEY);
        } catch {}
        setCutIds(EMPTY);
        const back = top.map((c) => ({ id: c.id, board_id: clip.board, x: c.x, y: c.y, column_id: c.column_id ?? null, sort: c.sort ?? null }));
        await patchCards(
          top.map((c) => ({ id: c.id, board_id: boardId, column_id: null, ...place(c) })),
          async () => {
            await patchCards(back);
            load();
          }
        );
        load(); // arrows and stacked cards that came along
        setSel(new Set(top.map((c) => c.id)));
        return;
      }
      const ids = new Map(clip.cards.map((c) => [c.id, uid()]));
      const isTop = new Set(top.map((c) => c.id));
      const list = [...top, ...clip.cards.filter((c) => !isTop.has(c.id))].map((c) => {
        const n = { id: ids.get(c.id), type: c.type, w: c.w, color: c.color, data: { ...c.data } };
        if (isTop.has(c.id)) Object.assign(n, place(c));
        else Object.assign(n, { column_id: ids.get(c.column_id), sort: c.sort });
        if (c.type === 'board') {
          n.copyFrom = c.data.boardId;
          delete n.data.boardId;
        }
        return n;
      });
      const made = await createCards(list);
      if (!made.length) return;
      for (const a of clip.arrows || []) {
        if (ids.has(a.from_card) && ids.has(a.to_card)) createArrow(ids.get(a.from_card), ids.get(a.to_card), { record: false, label: a.label, color: a.color, data: a.data });
      }
      setSel(new Set(top.map((c) => ids.get(c.id))));
    },
    [boardId, patchCards, createCards, createArrow, load]
  );

  // Menu paste: whatever the system clipboard holds if the browser lets us read it, else our own copy.
  const pasteAt = useCallback(
    async (at) => {
      try {
        for (const it of (await navigator.clipboard?.read?.()) || []) {
          if (it.types.includes('web ' + CLIP_TYPE)) return pasteClip(newest(JSON.parse(await (await it.getType('web ' + CLIP_TYPE)).text())), at);
          const img = it.types.find((t) => t.startsWith('image/'));
          if (img) return addImages([new File([await it.getType(img)], 'pasted.' + img.split('/')[1], { type: img })], at);
          if (it.types.includes('text/plain')) {
            const text = await (await it.getType('text/plain')).text();
            const stored = readClip();
            if (stored && textOf(stored) === text) return pasteClip(stored, at);
            if (text.trim()) return isUrl(text) ? addLink(text.trim(), at) : addText(text, at);
          }
        }
      } catch {
        // No permission (or plain http): fall back to our own copy.
      }
      const stored = readClip();
      if (stored) return pasteClip(stored, at);
      notify('Nothing to paste');
    },
    [pasteClip, addImages, addLink, addText, notify]
  );

  // A cut pasted in another tab clears the dimming here.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === CLIP_KEY) setCutIds(cutHere());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [boardId]); // eslint-disable-line react-hooks/exhaustive-deps

  // The copy/cut/paste events below do the work; this is the fallback if the browser sends none.
  const clipKey = useCallback(
    (key) => {
      const t = Date.now();
      setTimeout(() => {
        if (eventAt.current >= t) return;
        if (key === 'v') {
          const clip = readClip();
          if (clip) pasteClip(clip, pointerWorld());
        } else if (S.current.sel.size) copySelection(key === 'x');
      }, 80);
    },
    [S, copySelection, pasteClip, pointerWorld]
  );
  useEffect(() => {
    const copyOrCut = (e) => {
      if (e.target.closest?.('input, textarea, [contenteditable="true"], .card-reader, .text-reader') || !S.current.sel.size) return;
      eventAt.current = Date.now();
      const clip = copySelection(e.type === 'cut');
      if (!clip) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', textOf(clip));
      e.clipboardData.setData(CLIP_TYPE, JSON.stringify(clip));
    };
    const paste = (e) => {
      if (S.current.drawing || e.target.closest?.('input, textarea, [contenteditable="true"]')) return;
      const dt = e.clipboardData;
      if (!dt) return;
      eventAt.current = Date.now();
      const at = pointerWorld();
      // Cards copied in ZBoard (this tab or another): our own format, or our plain text echo.
      let clip = null;
      try {
        clip = JSON.parse(dt.getData(CLIP_TYPE) || 'null');
      } catch {}
      const stored = readClip();
      const plainText = dt.getData('text/plain');
      if (!clip?.zboard && stored && (plainText === textOf(stored) || (!plainText && !dt.files.length))) clip = stored;
      if (clip?.zboard) {
        e.preventDefault();
        pasteClip(newest(clip), at);
        return;
      }
      const files = [...dt.files];
      if (files.length) {
        e.preventDefault();
        addImages(files, at);
        return;
      }
      const text = dt.getData('text/plain');
      if (!text?.trim()) return;
      e.preventDefault();
      if (isUrl(text)) addLink(text.trim(), at);
      else addText(text, at);
    };
    window.addEventListener('paste', paste);
    window.addEventListener('copy', copyOrCut);
    window.addEventListener('cut', copyOrCut);
    return () => {
      window.removeEventListener('paste', paste);
      window.removeEventListener('copy', copyOrCut);
      window.removeEventListener('cut', copyOrCut);
    };
  }, [S, copySelection, pasteClip, pointerWorld, addImages, addLink, addText]);

  // From the menu: no clipboard event comes with it.
  const copy = (ids, cut = false) => {
    const clip = copySelection(cut, ids);
    if (clip) toSystemClipboard(clip);
  };
  return { cutIds, copy, pasteAt, clipKey };
}
