// Which cards a big board renders: only those near the screen. Used by Board.jsx.

// Big boards render only cards near the screen. The window snaps to tiles, so panning re-renders the card
// layer only when it crosses a tile edge.
export const CULL_AFTER = 150;
// Close up few cards fit on the screen, so the window reaches a whole tile past it: pictures are loaded
// before they come in. Far out every card near the screen costs time on every frame (the browser draws them all when the
// board moves) and hundreds fit in such a tile, so the tiles and the edge are smaller there.
const NEAR = { tile: 600 };
const FAR = { tile: 128, edge: 96 };
const FAR_BELOW = 0.5;
export function cullKeyAt(view, size, count) {
  if (count <= CULL_AFTER) return 'all';
  const { tile: px, edge } = view.s < FAR_BELOW ? FAR : NEAR;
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
