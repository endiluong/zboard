// Finds the cards near a place without going through the whole board: for drawing only what is near the
// screen, and for the selection box. It holds a box for every card that isn't in a column.
import { boundsOf, createSpatialIndex } from '@scope/board-core';
import { DEFAULT_W } from './util.js';

// Where a card is drawn: at its own place, as big as it was last measured. h: a guess for one that never was.
export const placeOf = (c, r) => ({ x: c.x, y: c.y, w: r ? r.w : c.w || DEFAULT_W[c.type], h: r ? r.h : 320 });

export function createCardIndex() {
  const index = createSpatialIndex();
  let cards = [];
  let rects = new Map();
  let drawn = []; // the measured box of each card, in the same order
  return {
    // Call it before every look. A drag makes a new list on every move, so it must stay cheap on a big
    // board: a card that is the same object, at the same place in the list, costs one comparison.
    update(nextCards, nextRects) {
      if (cards === nextCards && rects === nextRects) return;
      let sameIds = cards.length === nextCards.length;
      const nextDrawn = new Array(nextCards.length);
      for (let i = 0; i < nextCards.length; i++) {
        const c = nextCards[i];
        const r = nextRects.get(c.id);
        nextDrawn[i] = r;
        if (cards[i] === c && drawn[i] === r) continue;
        if (cards[i]?.id !== c.id) sameIds = false;
        // Both places while they differ: a card that just moved is measured a moment later.
        index.set(c.id, r ? boundsOf([r, placeOf(c, r)]) : placeOf(c));
      }
      if (!sameIds) {
        const ids = new Set(nextCards.map((c) => c.id));
        for (const c of cards) if (!ids.has(c.id)) index.delete(c.id);
      }
      cards = nextCards;
      rects = nextRects;
      drawn = nextDrawn;
    },
    near: index.near,
  };
}
