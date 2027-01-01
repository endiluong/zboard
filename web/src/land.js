// Where cards land on a board that isn't open: in free space below everything on it, as they were
// arranged before. Nobody drew that board here, so how tall its cards are is worked out from their
// data and rounded up: a gap that is a bit too big is fine, a covered card is not.
import { widthOf } from './Cards.jsx';
import { titleOver } from './cardSizes.js';
import { labelTag } from './Labels.jsx';
import { isPdf } from './pdf.js';
import { isVideo } from './video.js';
import { escapeHtml, sanitize, youtubeId } from './util.js';

const START = 40; // top-left corner of the first cards on an empty board
const BELOW = 60; // space between the lowest card and what lands under it
const GAP = 12; // least space around a card that comes out of a column
const IN_COLUMN = 22; // a card in a column is this much narrower than the column

// The text that decides a card's height, with the class that styles it: laid out for real in `heights`.
function textOf(card, w, files) {
  const { type, data } = card;
  if (type === 'note') return ['note-body rich', sanitize(data.html)];
  if (type === 'color') return ['color-name', escapeHtml(data.name || 'name')];
  if ((type === 'image' || type === 'file') && data.caption && !titleOver(card, w, files[data.fileId])) return ['caption', escapeHtml(data.caption)];
  return null;
}

// Everything but that text, from the sizes in styles.css. A picture whose size isn't known counts as a tall one.
function restOf({ type, data, child }, w, files) {
  const labels = data.labels?.length && type !== 'image' && type !== 'file' ? 22 * Math.ceil(data.labels.reduce((sum, l) => sum + labelTag(l).length * 9 + 20, 0) / Math.max(60, w - 24)) + 12 : 0;
  const f = files[data.fileId];
  if (type === 'image') {
    const turned = (data.rotate || 0) % 180;
    const crop = data.crop || { w: 1, h: 1 };
    const tall = f?.width && f?.height ? ((turned ? f.width : f.height) * crop.h) / ((turned ? f.height : f.width) * crop.w) : 2;
    return Math.max(40, w * tall) + (data.source_url ? 40 : 0);
  }
  if (type === 'file') {
    const most = isPdf(f) ? 1.5 : !f || isVideo(f) ? 1.8 : 0.75;
    return w * (f?.width && f?.height ? Math.min(most, f.height / f.width) : most) + 60;
  }
  if (type === 'todo') return 90 + 28 * (data.items?.length || 0) + labels;
  if (type === 'link') return 150 + (youtubeId(data.url) ? (w * 9) / 16 : data.image ? 200 : 0) + labels;
  if (type === 'drawing') return (w * (data.vh || 1)) / (data.vw || 1) + labels;
  if (type === 'color') return 120 + labels;
  if (type === 'note') return labels;
  if (type === 'board') {
    if (child?.cover?.kind !== 'image') return 140 + labels;
    const pic = files[child.cover.fileId];
    return (labels ? Math.max(w, 320) : w) * (pic?.width && pic?.height ? pic.height / pic.width : 2) + 40 + labels; // labels make it wider
  }
  return 200;
}

// Heights of [{ card, w }], on the generous side.
function heights(list, files) {
  const box = document.createElement('div');
  box.style.cssText = 'position: absolute; left: 0; top: 0; visibility: hidden; contain: strict;';
  const texts = list.map(({ card, w }) => {
    const text = textOf(card, w, files);
    if (!text) return null;
    const el = document.createElement('div');
    el.className = text[0];
    el.style.width = w - 2 + 'px';
    el.innerHTML = text[1];
    return box.appendChild(el);
  });
  document.body.append(box);
  const out = list.map(({ card, w }, i) => Math.ceil(1.05 * (restOf(card, w, files) + (texts[i]?.offsetHeight || 0))) + 8);
  box.remove();
  return out;
}

const hits = (a, b) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;

// The lowest edge of what is on a board, and its left edge. null on an empty board.
function edges(cards, files) {
  const ids = new Set(cards.map((c) => c.id));
  const inColumn = (c) => c.column_id && ids.has(c.column_id);
  const widths = new Map(cards.map((c) => [c.id, widthOf(c)]));
  const list = cards.filter((c) => c.type !== 'column').map((card) => ({ card, w: inColumn(card) ? widths.get(card.column_id) - IN_COLUMN : widths.get(card.id) }));
  const tall = new Map(cards.filter((c) => c.type === 'column').map((c) => [c.id, 120]));
  heights(list, files).forEach((h, i) => {
    const c = list[i].card;
    if (inColumn(c)) tall.set(c.column_id, tall.get(c.column_id) + h + 8);
    else tall.set(c.id, h);
  });
  const top = cards.filter((c) => !inColumn(c));
  return top.length ? { left: Math.min(...top.map((c) => c.x)), bottom: Math.max(...top.map((c) => c.y + tall.get(c.id))) } : null;
}

// items: [{ card, x, y, w, h, out }], each where it was on the board it leaves; `files` are that board's.
// `out`: it comes out of a column, where it was drawn at the column's width. On the board it gets its own
// size back, so it moves down as far as it needs to stay clear of the others.
// board: the target, as GET /api/boards/:id?files=1 answers. Returns a Map of id -> { x, y }.
export function landing(items, files, board) {
  const placed = items.filter((it) => !it.out);
  const loose = items.filter((it) => it.out).sort((a, b) => a.y - b.y);
  const tall = heights(loose, files);
  loose.forEach((it, i) => {
    const r = { ...it, h: tall[i] };
    for (let hit; (hit = placed.find((p) => hits(r, p))); ) r.y = hit.y + hit.h + GAP;
    placed.push(r);
  });
  const at = edges(board.cards, board.files || {});
  const dx = Math.round((at ? at.left : START) - Math.min(...placed.map((r) => r.x)));
  const dy = Math.ceil((at ? at.bottom + BELOW : START) - Math.min(...placed.map((r) => r.y)));
  return new Map(placed.map((r) => [r.card.id, { x: r.x + dx, y: r.y + dy }]));
}
