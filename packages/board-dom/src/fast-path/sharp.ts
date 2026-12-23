import type { Board } from '@scope/board-core';

/**
 * Draws the world sharp again after a zoom. The world is one GPU layer (`will-change: transform` in the app's
 * CSS), so a pan only moves pixels instead of repainting every element, which costs ~85 ms a frame when zoomed
 * in. Making that layer takes 150-250 ms, so it is kept, drawn at the zoom it was made at. Once the view has
 * settled, the layer is dropped for a frame and made again at the new scale; a zoom that barely changed the
 * scale skips it. Answers the function that stops it.
 */
export function redrawSharp(board: Board, world: () => HTMLElement | null): () => void {
  let drawnAt = board.getTransient().view.s;
  let frame = 0;
  const keepLayer = () => {
    const node = world();
    if (node) node.style.willChange = '';
  };
  const off = board.on('settle', ({ view: { s } }) => {
    const node = world();
    if (!node || Math.abs(s - drawnAt) / drawnAt < 0.03) return;
    drawnAt = s;
    node.style.willChange = 'auto';
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => (frame = requestAnimationFrame(keepLayer)));
  });
  return () => {
    off();
    cancelAnimationFrame(frame);
    keepLayer();
  };
}
