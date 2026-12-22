// Gives a press to the gesture that wants it, and that pointer's moves until it is let go. The only place that
// carries out what gestures answer.
import type { Limits, Timings } from '../config/index.ts';
import { connect } from '../gestures/connect.ts';
import { drag } from '../gestures/drag.ts';
import type { Change, Gesture, GestureContext, Live, Press } from '../gestures/gesture.ts';
import { marquee } from '../gestures/marquee.ts';
import { pan } from '../gestures/pan.ts';
import { resize } from '../gestures/resize.ts';
import { tool } from '../gestures/tool.ts';
import { patched, sameContent } from '../store/collections.ts';
import type { createFrames } from '../store/frames.ts';
import type { createStore } from '../store/store.ts';
import type { BoardHost, BoardOptions, BoardPolicy, BoardState, PointerInput } from '../types.ts';
import type { createViewport } from '../viewport/index.ts';
import { buttonOf, heldAt, selectionAt } from './press.ts';
import { createTouch } from './touch.ts';

/** The first that wants a press gets it. Pan comes first: it takes what the others may not have. */
const GESTURES = [pan, resize, connect, drag, marquee];

/** The state without a gesture. */
export const IDLE: Live & { gesture: null } = { gesture: null, resizing: new Set(), dragging: new Map(), dropTarget: null, marquee: null, linkPreview: null, tool: null, hold: null };

interface Active {
  name: BoardState['gesture'];
  /** One, or the two of a pinch. */
  pointers: readonly number[];
  move(e: PointerInput): Change | null;
  end(e: PointerInput): Change | null;
}

interface Options {
  store: ReturnType<typeof createStore>;
  frames: ReturnType<typeof createFrames>;
  viewport: ReturnType<typeof createViewport>;
  limits: Limits;
  timings: Timings;
  policy: BoardPolicy;
  platform?: BoardOptions['platform'];
  host?: BoardHost;
}

export function createRouter({ store, frames, viewport, limits, timings, policy, platform, host }: Options) {
  let active: Active | null = null;
  let space = false;
  let lastType: PointerInput['pointerType'] = 'mouse';
  const touch = createTouch({ store, timings, policy, toWorld: viewport.toWorld, begin, stop: () => active && finish(null) });

  const ctx = (): GestureContext => ({
    state: store.get(),
    view: frames.get().view,
    limits,
    timings,
    policy,
    canvasRect: viewport.canvasRect,
    toWorld: viewport.toWorld,
    boxOf: viewport.boxOf,
    dropTargetAt(e, carried) {
      const found = host?.findDropTarget?.(e, carried) ?? null;
      const { dropTarget } = store.get();
      return sameContent(found, dropTarget) ? dropTarget : found; // the host makes a new object on every move
    },
  });

  function begin<S>(gesture: Gesture<S>, e: PointerInput, press: Press, pointers: readonly number[] = [e.pointerId]): boolean {
    const s = gesture.start(e, press, ctx());
    if (!s) return false;
    active = { name: gesture.name, pointers, move: (e) => gesture.move(e, s, ctx()), end: (e) => gesture.end(e, s, ctx()) };
    store.update({ gesture: gesture.name, ...gesture.begin?.(s) });
    return true;
  }

  /** The state changes first, so whoever hears that the moving is over finds the elements as they stay. */
  function finish(change: Change | null) {
    active = null;
    const event = change?.event;
    const { elements } = store.get();
    try {
      viewport.endPan();
      store.update({ ...change?.state, ...IDLE, elements: event?.type === 'commit' ? patched(elements, event.data.patches) : elements }, event);
    } finally {
      frames.set({ resize: null, drag: null });
    }
  }

  /** Whatever ends for this pointer: its gesture, and what its finger was waiting for. */
  function release(e: PointerInput, cancelled: boolean) {
    const ended = active?.pointers.includes(e.pointerId) ? active : null;
    try {
      if (ended) finish(cancelled ? null : ended.end(e));
    } finally {
      // Also when a listener throws: a finger that stays "down" would make a pinch of every next touch.
      touch.up(e, cancelled);
      if (ended?.name === 'pinch') touch.panOn();
    }
  }

  return {
    down(e: PointerInput) {
      if (!host) return;
      lastType = e.pointerType;
      if (touch.isDown(e.pointerId)) release(e, true); // the browser never said that it was lifted
      // A second finger makes a pinch of a pan or of a finger that is waiting. Nothing else is disturbed by
      // another finger or button.
      if (e.pointerType === 'touch' && touch.isDown() && (!active || active.name === 'pan')) return touch.down(e, { kind: 'empty' });
      if (active || touch.isDown()) return;
      const button = buttonOf(e, space, platform);
      if (!button) return;
      const hit = host.hitAt(e);
      if (e.pointerType === 'touch' && hit.kind !== 'handle') return touch.down(e, hit);
      if (button === 'main') store.update(selectionAt(e, hit, store.get()));
      const press: Press = { hit, button, held: button === 'main' ? heldAt(hit, store.get()) : [] };
      GESTURES.some((gesture) => begin(gesture as Gesture<unknown>, e, press));
    },
    startTool(type: string, e: PointerInput) {
      if (!active && !touch.isDown() && buttonOf(e, false, platform) === 'main') begin(tool(type), e, { hit: { kind: 'ui' }, button: 'main', held: [] });
    },
    move(e: PointerInput) {
      touch.move(e);
      if (!active?.pointers.includes(e.pointerId)) return;
      const change = active.move(e);
      if (change?.pan) viewport.panTo(change.pan.x, change.pan.y);
      if (change?.view) viewport.set(change.view);
      if (change?.state) store.update(change.state);
      // Whoever heard of that may have ended the gesture.
      if (change?.transient && active) frames.set(change.transient);
    },
    up: (e: PointerInput) => release(e, false),
    /** The browser took the pointer away: nothing is committed. */
    cancel: (e: PointerInput) => release(e, true),
    stop() {
      touch.clear();
      if (active) finish(null);
    },
    /** A double tap is timed here, and some browsers make a dblclick of it as well: that one is left out. */
    doubleClick(e: PointerInput) {
      if (!host || lastType === 'touch') return;
      const hit = host.hitAt(e);
      if (hit.kind === 'ui') return;
      const { clientX, clientY, target } = e;
      store.update({}, { type: 'activate', data: { hit, how: 'double-click', clientX, clientY, at: viewport.toWorld(clientX, clientY), target } });
    },
    setSpacePan: (on: boolean) => void (space = on),
  };
}
