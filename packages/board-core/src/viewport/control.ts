// Moves the view. There are two of it: the one on the screen now (`transient.view`, new on every step) and
// the one in the state, which hosts render from. Zooms and jumps change both at once. A pan changes only the
// first, so nothing renders per step, and the state follows when the pan ends, has been still for a moment
// (a wheel never says it is done), or when the host needs it.
import { FIT, WHEEL, type Limits, type Timings } from '../config/index.ts';
import { boundsOf } from '../math/index.ts';
import type { createFrames } from '../store/frames.ts';
import type { createStore } from '../store/store.ts';
import type { BoardElement, BoardHost, Point, Rect, View, WheelInput } from '../types.ts';
import { clampScale, fit, toWorld, zoomAt } from './view.ts';

// The core is typed without a DOM and without Node; both have these.
const clock = globalThis as unknown as { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(timer: unknown): void };

const isView = ({ x, y, s }: View) => [x, y, s].every(Number.isFinite);
const sameView = (a: View, b: View) => a.x === b.x && a.y === b.y && a.s === b.s;

/** A view that isn't made of numbers would lose the board for good: the old one stays. */
export const validView = (view: View, old: View, limits: Limits): View => (isView(view) ? { x: view.x, y: view.y, s: clampScale(view.s, limits) } : old);

interface Options {
  store: ReturnType<typeof createStore>;
  frames: ReturnType<typeof createFrames>;
  limits: Limits;
  timings: Timings;
  host?: BoardHost;
}

export function createViewport({ store, frames, limits, timings, host }: Options) {
  let still: unknown = null; // the timer of a pan with steps the state doesn't have yet
  const now = () => frames.get().view;
  const canvas = (): Rect => host?.canvasRect() ?? { x: 0, y: 0, w: 0, h: 0 };
  const inside = (clientX: number, clientY: number): Point => {
    const { x, y } = canvas();
    return { x: clientX - x, y: clientY - y };
  };

  /** Where an element is, and as big as it was last drawn; a guess for one that never was. */
  function boxOf(el: BoardElement): Rect {
    const { w, h } = store.get().rects.get(el.id) ?? host?.estimateSize?.(el) ?? { w: el.w, h: el.h ?? 0 };
    return { x: el.x, y: el.y, w, h };
  }

  function stopTimer() {
    clock.clearTimeout(still);
    still = null;
  }
  function set(view: View) {
    stopTimer();
    const old = now();
    const next = validView(view, old, limits);
    frames.set({ view: sameView(next, old) ? old : next });
    store.update({ view: now() });
  }
  function endPan() {
    if (still !== null) set(now());
  }
  function panTo(x: number, y: number) {
    const next = { x, y, s: now().s };
    if (!isView(next)) return;
    if (host?.panNeedsState?.(next)) return set(next);
    frames.set({ view: next });
    stopTimer();
    still = clock.setTimeout(endPan, timings.panStill);
  }
  const zoom = (clientX: number, clientY: number, factor: number) => set(zoomAt(now(), inside(clientX, clientY), factor, limits));

  return {
    canvasRect: canvas,
    boxOf,
    set,
    panTo,
    endPan,
    zoomAt: zoom,
    zoomBy(factor: number) {
      const { x, y, w, h } = canvas();
      zoom(x + w / 2, y + h / 2, factor);
    },
    toWorld: (clientX: number, clientY: number) => toWorld(now(), inside(clientX, clientY)),
    fit(elements: readonly BoardElement[], pad: number = FIT.pad) {
      const { rects } = store.get();
      const box = boundsOf(elements.map((el) => rects.get(el.id) ?? { x: el.x, y: el.y, ...(host?.estimateSize?.(el) ?? { w: el.w, h: el.h ?? 0 }) }));
      if (box) set(fit(box, canvas(), { pad, minScale: limits.minScale, maxScale: Math.min(FIT.maxScale, limits.maxScale) }));
    },
    wheel(e: WheelInput): boolean {
      const zooms = e.ctrlKey || e.metaKey;
      if (!zooms && host?.wheelScrollsContent?.(e)) return false;
      const lines = e.deltaMode === 1;
      if (zooms) {
        zoom(e.clientX, e.clientY, Math.exp(-e.deltaY * (lines ? WHEEL.zoomPerLine : WHEEL.zoomPerPx)));
        return true;
      }
      // Shift turns a mouse wheel sideways; some browsers have done so already.
      const sideways = e.shiftKey && !e.deltaX;
      const k = lines ? WHEEL.panPerLine : 1;
      const { x, y } = now();
      panTo(x - (sideways ? e.deltaY : e.deltaX) * k, y - (sideways ? 0 : e.deltaY) * k);
      return true;
    },
    isPanning: () => still !== null,
    stop: stopTimer,
  };
}
