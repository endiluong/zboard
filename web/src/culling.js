// Which cards a big board renders: only those near the screen. Used by Board.jsx.

// Big boards render only cards near the screen. The window snaps to 600-screen-px tiles,
// so panning re-renders the card layer only when it crosses a tile edge.
export const CULL_AFTER = 150;
const TILE = 600;
export function cullKeyAt(view, size, count) {
  if (count <= CULL_AFTER) return 'all';
  // Tiles are sized for the zoom rounded down to a power of two, so zooming only changes the set
  // of rendered cards when an edge crosses a tile or the zoom passes a doubling, not every step.
  const tile = TILE / 2 ** Math.floor(Math.log2(view.s));
  const i0 = Math.floor(-view.x / view.s / tile) - 1;
  const j0 = Math.floor(-view.y / view.s / tile) - 1;
  const i1 = Math.ceil((size.w - view.x) / view.s / tile) + 1;
  const j1 = Math.ceil((size.h - view.y) / view.s / tile) + 1;
  return `${tile.toFixed(4)}:${i0}:${j0}:${i1}:${j1}`;
}
