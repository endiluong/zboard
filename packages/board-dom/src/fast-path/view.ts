import type { Board, View } from '@scope/board-core';

export interface DrawViewOptions {
  /** The node that holds every element. */
  world(): HTMLElement | null;
  /** The dotted background, if there is one: a layer that repeats every `grid` px, see dotsAt. */
  dots?(): HTMLElement | null;
  grid?: number;
}

/**
 * The dots are a layer of their own: panning slides it by less than one gap, so nothing is repainted. As a
 * background of the canvas they were redrawn over the whole screen on every frame, which was nearly all the
 * drawing work of a pan. Far out the gap doubles (24, 48, 96... world px), so it stays 17-34 px on screen
 * instead of running together into plain grey.
 */
export function dotsAt(view: View, grid: number): { scale: number; transform: string } {
  const gapPx = grid * 2 ** Math.max(0, Math.round(-Math.log2(view.s))) * view.s;
  const scale = gapPx / grid;
  const mod = (v: number) => ((v % gapPx) + gapPx) % gapPx;
  return { scale, transform: `translate(${mod(view.x) - gapPx}px, ${mod(view.y) - gapPx}px) scale(${scale})` };
}

/**
 * How big the dots' layer must be to cover a canvas, and how big a dot is drawn in it (`dot`, a share of its
 * usual size, so it stays about the same on the screen). Both change in steps: a layer that changed with every
 * bit of zoom would be made again on every frame.
 */
export function dotsLayer(view: View, size: { w: number; h: number }, grid: number): { width: number; height: number; dot: number } {
  const { scale } = dotsAt(view, grid);
  const step = scale < 1 ? 0.7 : 2 ** Math.floor(Math.log2(scale));
  return { width: Math.ceil(size.w / step) + 2 * grid, height: Math.ceil(size.h / step) + 2 * grid, dot: 1 / Math.max(1, 2 ** Math.round(Math.log2(scale))) };
}

/**
 * Puts the view on the page, at most once per frame, without a framework's render. Nothing else may write
 * these transforms. `paint` does it at once: a host that also renders from the view (new cards, the size of
 * the dots) calls it after its render, so both reach the screen together.
 */
export function drawView(board: Board, { world, dots, grid = 24 }: DrawViewOptions): { paint(): void; stop(): void } {
  let painted: View | null = null;
  let frame = 0;
  function paint() {
    const { view } = board.getTransient();
    const node = world();
    if (painted === view || !node) return;
    painted = view;
    node.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
    const layer = dots?.();
    if (layer) layer.style.transform = dotsAt(view, grid).transform;
  }
  const off = board.subscribeFrame(({ view }) => {
    if (view === painted) return;
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      paint();
    });
  });
  return {
    paint,
    stop() {
      off();
      cancelAnimationFrame(frame);
    },
  };
}
