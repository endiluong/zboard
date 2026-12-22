// The board's view while panning (engine step 3): culling tiles, the dot layer, and the fast pan path
// that moves the board without a React render per step. Used by Board.jsx.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// The dot grid's gap in world px (the dots layer in Board.jsx draws one dot per gap).
export const GRID = 24;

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

// The dots are their own GPU layer: panning slides it by less than one gap, so nothing is repainted. As a
// background of .canvas they were redrawn over the whole screen on every frame, which was nearly all the
// drawing work of a pan (~11 ms a frame without a GPU, on a 1366x1024 screen at 2x). Far out the gap doubles
// (24, 48, 96... world px), so it stays 17-34 px on screen instead of running together into plain grey.
export function dotsAt(view) {
  const gapPx = GRID * 2 ** Math.max(0, Math.round(-Math.log2(view.s))) * view.s;
  const scale = gapPx / GRID;
  const mod = (v) => ((v % gapPx) + gapPx) % gapPx;
  return { scale, transform: `translate(${mod(view.x) - gapPx}px, ${mod(view.y) - gapPx}px) scale(${scale})` };
}

// Fast path for panning: the board's view, moved without a React render per step.
// - `live.current` is always the newest view. Handlers and renders alike read the view there.
// - `setView` (zoom, pinch, jumps) renders every step.
// - `panTo` moves the world and the dots straight in the DOM, at most once per animation frame, and renders
//   only when `needsRender` says so, or once the pan ends (`endPan`) or has been still for PAN_IDLE ms: the
//   wheel has no "end" event.
// Only `paint` writes the two transforms, so React and the fast path can't leave each other's old value there.
const PAN_IDLE = 120;
export function useFastPan(initial, worldRef, dotsRef) {
  const live = useRef(null);
  if (!live.current) live.current = initial();
  const [, render] = useState(live.current); // the last view asked to be rendered
  const painted = useRef(null);
  const frame = useRef(0);
  const idle = useRef(0); // timer; set while a pan has steps React hasn't seen
  const needsRender = useRef(null); // (view) => bool, set by Board on every render

  const paint = useCallback(() => {
    const v = live.current;
    if (painted.current === v) return;
    painted.current = v;
    worldRef.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    dotsRef.current.style.transform = dotsAt(v).transform;
  }, [worldRef, dotsRef]);
  useLayoutEffect(paint); // after every render, before the browser draws it

  const setView = useCallback((next) => {
    clearTimeout(idle.current);
    idle.current = 0;
    cancelAnimationFrame(frame.current); // the render paints it, together with the new size of the dots
    frame.current = 0;
    live.current = typeof next === 'function' ? next(live.current) : next;
    render(live.current);
  }, []);
  const endPan = useCallback(() => {
    if (idle.current) setView(live.current);
  }, [setView]);
  const panTo = useCallback(
    (x, y) => {
      const v = { ...live.current, x, y };
      if (needsRender.current(v)) return setView(v);
      live.current = v;
      if (!frame.current)
        frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          paint();
        });
      clearTimeout(idle.current);
      idle.current = setTimeout(endPan, PAN_IDLE);
    },
    [paint, setView, endPan]
  );
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      clearTimeout(idle.current);
    },
    []
  );
  const isPanning = useCallback(() => !!idle.current, []);
  return { live, setView, panTo, endPan, isPanning, needsRender };
}
