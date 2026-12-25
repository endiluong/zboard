// Which cards a big board renders: only those near the screen. Used by Board.jsx.

// Big boards render only cards near the screen. The window snaps to tiles, so panning re-renders the card
// layer only when it crosses a tile edge.
export const CULL_AFTER = 150;
// Close up few cards fit on the screen, so the window reaches a whole tile past it: pictures are loaded
// before they come in. Far out every card near the screen costs time on every frame (the browser draws them all when the
// board moves) and hundreds fit in such a tile, so the tiles and the edge are smaller there. A board with only a few
// hundred cards is cheap to draw whole: making cards as they come in would cost more.
const NEAR = { tile: 600 };
const FAR = { tile: 128, edge: 96 };
const FAR_BELOW = 0.5;
const FAR_AFTER = 600;
// count: the cards that aren't in a column; all: with those.
export function cullKeyAt(view, size, count, all = count) {
  if (count <= CULL_AFTER) return 'all';
  const { tile: px, edge } = view.s < FAR_BELOW && all > FAR_AFTER ? FAR : NEAR;
  // Tiles are sized for the zoom rounded down to a power of two, so zooming only changes the set
  // of rendered cards when an edge crosses a tile or the zoom passes a doubling, not every step.
  const step = 2 ** Math.floor(Math.log2(view.s));
  const tile = px / step;
  const pad = edge ? edge / view.s : tile;
  const i0 = Math.floor((-view.x / view.s - pad) / tile);
  const j0 = Math.floor((-view.y / view.s - pad) / tile);
  const i1 = Math.ceil(((size.w - view.x) / view.s + pad) / tile);
  const j1 = Math.ceil(((size.h - view.y) / view.s + pad) / tile);
  return `${tile.toFixed(4)}:${i0}:${j0}:${i1}:${j1}`;
}

// A pan brings in a whole strip of cards at a tile edge, far out a hundred or so. Made all in one frame, that frame
// is late. So they come in over a few frames, the nearest to the middle of the window first. In a very fast pan
// more come in than that, and many are only a plain box in their colour (Board.jsx, waiting) until it slows down: the
// board moving smoothly matters more there. Only for a pan: see useSteppedCards.js.
export const FEWEST = 8;
const MOST = 24;
/** Another part of the board: no card of the last window is in this one, so there is no movement to keep smooth. */
export function jumped(near, before) {
  const was = new Set(before);
  return !near.some((id) => was.has(id));
}
// near: the ids of the cards in the window; had: a set of the ids drawn before; placeOf(id): the box of a card.
// may: how many new ones may come in now, at most MOST. Answers the ids to draw now: `near` itself when that is all.
export function stepIn(near, had, area, placeOf, may = MOST) {
  const fresh = near.filter((id) => !had.has(id));
  if (fresh.length <= Math.min(may, FEWEST)) return near;
  if (may < MOST) return near.filter((id) => had.has(id));
  const cx = area.x + area.w / 2;
  const cy = area.y + area.h / 2;
  const far = new Map();
  for (const id of fresh) {
    const { x, y, w, h } = placeOf(id);
    far.set(id, Math.max(Math.abs(x + w / 2 - cx) / area.w, Math.abs(y + h / 2 - cy) / area.h));
  }
  fresh.sort((a, b) => far.get(a) - far.get(b));
  const later = new Set(fresh.slice(Math.min(MOST, Math.max(FEWEST, Math.ceil(fresh.length / 2)))));
  return near.filter((id) => !later.has(id));
}
