// Gives a press to the gesture that wants it, and that pointer's moves until it is let go.
import type { Limits } from '../config/limits.ts';
import type { Change, Gesture, GestureContext } from '../gestures/gesture.ts';
import { resize } from '../gestures/resize.ts';
import { patched } from '../store/collections.ts';
import type { createStore } from '../store/store.ts';
import type { BoardHost, BoardPolicy, PointerInput, Transient } from '../types.ts';

const GESTURES = [resize];
export const NOTHING: Transient = Object.freeze({ resize: null });
const NOBODY: ReadonlySet<string> = new Set();

interface Active {
  pointerId: number;
  move(e: PointerInput): Change | null;
  end(e: PointerInput): Change | null;
}

interface Options {
  store: ReturnType<typeof createStore>;
  limits: Limits;
  policy: BoardPolicy;
  host?: BoardHost;
  show(transient: Transient): void;
}

export function createRouter({ store, limits, policy, host, show }: Options) {
  let active: Active | null = null;
  const ctx = (): GestureContext => ({ state: store.get(), limits, policy });

  function begin<S>(gesture: Gesture<S>, e: PointerInput, s: S): Active {
    store.update({ resizing: new Set(gesture.ids(s)) });
    return { pointerId: e.pointerId, move: (e) => gesture.move(e, s, ctx()), end: (e) => gesture.end(e, s, ctx()) };
  }

  /** The state changes first, so whoever hears that the moving is over finds the elements as they stay. */
  function finish(change: Change | null) {
    active = null;
    const commit = change?.commit;
    const { elements } = store.get();
    try {
      store.update({ resizing: NOBODY, elements: commit ? patched(elements, commit.patches) : elements }, commit && { type: 'commit', data: commit });
    } finally {
      show(NOTHING);
    }
  }

  return {
    down(e: PointerInput) {
      if (active || !host) return; // a second finger or button doesn't disturb what is going on
      const hit = host.hitAt(e);
      for (const gesture of GESTURES) {
        const s = gesture.start(e, hit, ctx());
        if (!s) continue;
        active = begin(gesture, e, s);
        return;
      }
    },
    move(e: PointerInput) {
      if (e.pointerId !== active?.pointerId) return;
      const change = active.move(e);
      if (change?.transient) show(change.transient);
    },
    up(e: PointerInput) {
      if (e.pointerId === active?.pointerId) finish(active.end(e));
    },
    /** The browser took the pointer away, or the board goes: everything back as it was. */
    cancel(pointerId?: number) {
      if (active && (pointerId === undefined || pointerId === active.pointerId)) finish(null);
    },
  };
}
