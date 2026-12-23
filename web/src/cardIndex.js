// Finds the cards near a place without going through the whole board: for drawing only what is near the
// screen. It holds a box for every card that isn't in a column.
import { boundsOf, createSpatialIndex } from '@scope/board-core';
import { cardFileId, DEFAULT_W } from './util.js';

// A guess at how tall a card is that was never drawn, so never measured. Better too tall than too short: a card
// guessed too short is left out while its end is on the screen, and then it is never measured either.
// kids: the cards of a column; files: by id, for the shape of a picture.
const SHORTEST = 320;
export function guessHeight(c, kids, files, w = c.w || DEFAULT_W[c.type]) {
  const d = c.data || {};
  const lines = (text) => Math.ceil(String(text || '').length / Math.max(1, (w - 28) / 9));
  let h = 0;
  if (c.type === 'column') {
    h = 80;
    for (const k of kids?.get(c.id) || []) h += 12 + guessHeight(k, null, files, w - 20);
  } else if (c.type === 'note') {
    // Each paragraph, list item or break ends its line; a line break in the text can too.
    for (const part of String(d.html || '').split(/<\/(?:p|div|li|h\d|pre|blockquote)>|<br[^>]*>|\n/i)) h += 34 * Math.max(1, lines(part.replace(/<[^>]*>/g, '')));
  } else if (c.type === 'todo') {
    for (const i of d.items || []) h += 8 + 24 * Math.max(1, lines(i.text) * 1.3);
    h += 80;
  } else if (c.type === 'image' || c.type === 'file') {
    const file = files?.[cardFileId(c)];
    const tall = file?.width && file?.height ? (d.rotate % 180 ? file.width / file.height : file.height / file.width) : 1.5;
    h = w * tall * (d.crop ? d.crop.h / d.crop.w : 1) + 100 + 24 * lines(d.caption);
  } else if (c.type === 'drawing') h = (w * (d.vh || 1)) / (d.vw || 1);
  return Math.max(SHORTEST, Math.ceil(h) || 0);
}

// Where a card is drawn: at its own place, as big as it was last measured. guess: how tall it is if it never was.
export const placeOf = (c, r, guess) => ({ x: c.x, y: c.y, w: r ? r.w : c.w || DEFAULT_W[c.type], h: r ? r.h : guess() });

export function createCardIndex() {
  const index = createSpatialIndex();
  let cards = [];
  let rects = new Map();
  const boxes = new Map(); // id -> the box it holds
  let drawn = []; // the measured box of each card, in the same order
  return {
    // Call it before every look. A drag makes a new list on every move, so it must stay cheap on a big
    // board: a card that is the same object, at the same place in the list, costs one comparison.
    update(nextCards, nextRects, kids, files) {
      if (cards === nextCards && rects === nextRects) return;
      let sameIds = cards.length === nextCards.length;
      const nextDrawn = new Array(nextCards.length);
      for (let i = 0; i < nextCards.length; i++) {
        const c = nextCards[i];
        const r = nextRects.get(c.id);
        nextDrawn[i] = r;
        // A column that was never measured is guessed from the cards in it, which change without it.
        if (cards[i] === c && drawn[i] === r && (r || c.type !== 'column')) continue;
        if (cards[i]?.id !== c.id) sameIds = false;
        // Both places while they differ: a card that just moved is measured a moment later.
        const box = r ? boundsOf([r, placeOf(c, r)]) : placeOf(c, null, () => guessHeight(c, kids, files));
        boxes.set(c.id, box);
        index.set(c.id, box);
      }
      if (!sameIds) {
        const ids = new Set(nextCards.map((c) => c.id));
        for (const c of cards) {
          if (ids.has(c.id)) continue;
          index.delete(c.id);
          boxes.delete(c.id);
        }
      }
      cards = nextCards;
      rects = nextRects;
      drawn = nextDrawn;
    },
    near: index.near,
    boxOf: (id) => boxes.get(id),
  };
}
