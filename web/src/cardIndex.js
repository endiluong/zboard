// Finds the cards near a place without going through the whole board: for drawing only what is near the
// screen. It holds a box for every card that isn't in a column.
import { boundsOf, createSpatialIndex } from '@scope/board-core';
import { cardFileId, DEFAULT_W } from './util.js';

// A guess at how tall a card is that isn't drawn, from what is in it. Better too tall than too short: a card
// guessed too short is left out while its end is on the screen, and then it is never measured either.
// file: the card's picture or file, for its shape. A column is guessed without the cards in it.
const SHORTEST = 320;
function guessHeight(c, file, w) {
  const d = c.data || {};
  const lines = (text) => Math.ceil(String(text || '').length / Math.max(1, (w - 28) / 9));
  let h = 80;
  if (c.type === 'note') {
    // Each paragraph, list item or break ends its line; a line break in the text can too.
    for (const part of String(d.html || '').split(/<\/(?:p|div|li|h\d|pre|blockquote)>|<br[^>]*>|\n/i)) h += 34 * Math.max(1, lines(part.replace(/<[^>]*>/g, '')));
  } else if (c.type === 'todo') {
    for (const i of d.items || []) h += 8 + 24 * Math.max(1, lines(i.text) * 1.3);
  } else if (c.type === 'image' || c.type === 'file') {
    const tall = file?.width && file?.height ? (d.rotate % 180 ? file.width / file.height : file.height / file.width) : 1.5;
    h += w * tall * (d.crop ? d.crop.h / d.crop.w : 1) + 24 * lines(d.caption);
  } else if (c.type === 'drawing') h = (w * (d.vh || 1)) / (d.vw || 1);
  return Math.ceil(h) || 0;
}

const widthOf = (c) => c.w || DEFAULT_W[c.type];

export function createCardIndex() {
  const index = createSpatialIndex();
  const held = new Map(); // id -> { w, h: how big it counts as, box: where, guess, known: its measured size and the guess then }
  const guesses = new WeakMap(); // card -> { w, file, h }: made again only when the card changes
  let cards = [];
  let rects = new Map();
  let drawn = []; // the measured box of each card, in the same order

  function guess(c, kids, files, w = widthOf(c)) {
    const file = files?.[cardFileId(c)];
    let g = guesses.get(c);
    if (!g || g.w !== w || g.file !== file) guesses.set(c, (g = { w, file, h: guessHeight(c, file, w) }));
    let h = g.h;
    if (c.type === 'column') for (const k of kids?.get(c.id) || []) h += 12 + Math.max(SHORTEST, guess(k, null, files, w - 20));
    return h;
  }
  // As big as it was last measured. But one that changed since then may have grown while it wasn't drawn.
  function sizeOf(c, r, now) {
    const tall = Math.max(SHORTEST, now);
    if (!r) return { w: widthOf(c), h: tall, guess: now };
    let known = held.get(c.id)?.known;
    if (!known || known.w !== r.w || known.h !== r.h) known = { w: r.w, h: r.h, guess: now };
    const same = known.guess === now;
    return { w: same ? r.w : Math.max(r.w, widthOf(c)), h: same ? r.h : Math.max(r.h, tall), guess: now, known };
  }

  return {
    // Call it before every look. A drag makes a new list on every move, so it must stay cheap on a big
    // board: a card that is the same object, at the same place in the list, costs one comparison.
    // kids: the cards of each column; files: by id.
    update(nextCards, nextRects, kids, files) {
      if (cards === nextCards && rects === nextRects) return;
      let sameIds = cards.length === nextCards.length;
      const nextDrawn = new Array(nextCards.length);
      for (let i = 0; i < nextCards.length; i++) {
        const c = nextCards[i];
        const r = nextRects.get(c.id);
        nextDrawn[i] = r;
        const same = cards[i] === c && drawn[i] === r;
        if (same && c.type !== 'column') continue;
        const now = guess(c, kids, files);
        if (same && held.get(c.id).guess === now) continue; // the cards in a column change without it
        if (cards[i]?.id !== c.id) sameIds = false;
        const size = sizeOf(c, r, now);
        const place = { x: c.x, y: c.y, w: size.w, h: size.h };
        // Both places while they differ: a card that just moved is measured a moment later.
        size.box = r ? boundsOf([r, place]) : place;
        held.set(c.id, size);
        index.set(c.id, size.box);
      }
      if (!sameIds) {
        const ids = new Set(nextCards.map((c) => c.id));
        for (const c of cards) {
          if (ids.has(c.id)) continue;
          index.delete(c.id);
          held.delete(c.id);
        }
      }
      cards = nextCards;
      rects = nextRects;
      drawn = nextDrawn;
    },
    near: index.near,
    boxOf: (id) => held.get(id)?.box,
    // Its place from the card, only its size from here: a card that just moved.
    placeOf: (c) => ({ x: c.x, y: c.y, w: held.get(c.id).w, h: held.get(c.id).h }),
  };
}
