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
  } else if (c.type === 'link') h += w + 80; // its picture, title and text
  else if (c.type === 'drawing') h = (w * (d.vh || 1)) / (d.vw || 1);
  return Math.ceil(h) || 0;
}

const widthOf = (c) => c.w || DEFAULT_W[c.type];

// A number for what is in a card: another number means that its size may be another too.
function hash(text, h = 7) {
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return h;
}

export function createCardIndex() {
  const index = createSpatialIndex();
  // id -> { w, h: how big it counts as, box: where, content: a number for what is in it, seen: that number when it
  // was last measured }
  const held = new Map();
  const again = new Set(); // measured again at the same size: nothing else says that they are sure now
  const looks = new WeakMap(); // a card's data -> { w, file, cover, h, content }: made again only when one changes
  let cards = [];
  let rects = new Map();
  let drawn = []; // the measured box of each card, in the same order

  // The guess for a card, and the number for what is in it. A column's come from the cards in it as well.
  function lookAt(c, kids, files, w = widthOf(c)) {
    const file = files?.[cardFileId(c)];
    const cover = c.child?.cover;
    let l = looks.get(c.data);
    if (!l || l.w !== w || l.file !== file || l.cover !== cover) {
      const content = hash(JSON.stringify([c.data, w, file?.width, file?.height, cover]));
      looks.set(c.data, (l = { w, file, cover, h: guessHeight(c, file, w), content }));
    }
    if (c.type !== 'column') return l;
    let { h, content } = l;
    for (const k of kids?.get(c.id) || []) {
      const kid = lookAt(k, null, files, w - 20);
      h += 12 + Math.max(SHORTEST, kid.h);
      content = (Math.imul(content, 31) + kid.content) | 0;
    }
    return { h, content };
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
        // Every card comes past here each time a few come in, so no lookup by id before this.
        const same = cards[i] === c && drawn[i] === r && !(again.size && again.has(c.id));
        if (same && c.type !== 'column') continue;
        const old = held.get(c.id);
        const { h, content } = lookAt(c, kids, files);
        if (same && old.content === content) continue; // the cards in a column change without it
        if (cards[i]?.id !== c.id) sameIds = false;
        // As big as it was last measured. But one that changed since then may have grown while it wasn't drawn.
        const tall = Math.max(SHORTEST, h);
        const sure = r && old?.seen === content;
        const size = { w: sure ? r.w : Math.max(r?.w ?? 0, widthOf(c)), h: sure ? r.h : Math.max(r?.h ?? 0, tall), content, seen: old?.seen };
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
      again.clear();
      cards = nextCards;
      rects = nextRects;
      drawn = nextDrawn;
    },
    // A card was measured as it is now.
    measured(id) {
      const card = held.get(id);
      if (!card || card.seen === card.content) return;
      if (card.seen !== undefined) again.add(id); // the first time its size is new, which is enough
      card.seen = card.content;
    },
    near: index.near,
    boxOf: (id) => held.get(id)?.box,
    // Its place from the card, only its size from here: a card that just moved.
    placeOf: (c) => ({ x: c.x, y: c.y, w: held.get(c.id).w, h: held.get(c.id).h }),
  };
}
