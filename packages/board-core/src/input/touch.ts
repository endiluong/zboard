// Fingers on the board. One finger can become five things, told apart only by time and distance: a tap, a
// double tap, a pan (it moves), a drag (it stays on an element) or the menu (it stays on empty board). That is
// decided here in one place, and the gestures then do the work. A second finger always makes it a pinch.
// A finger on a handle isn't seen here: it pulls the handle as a mouse does.
import type { Timings } from '../config/index.ts';
import { drag } from '../gestures/drag.ts';
import type { Gesture, Press } from '../gestures/gesture.ts';
import { pan } from '../gestures/pan.ts';
import { pinch } from '../gestures/pinch.ts';
import { selected } from '../store/collections.ts';
import type { createStore } from '../store/store.ts';
import { clock } from '../clock.ts';
import type { BoardPolicy, Hit, Point, PointerInput } from '../types.ts';

const NOTHING: ReadonlySet<string> = new Set();
const PANS: Omit<Press, 'hit'> = { button: 'pan', held: [] };

/** A finger that hasn't shown yet what it wants. */
interface Waiting {
  press: PointerInput;
  hit: Hit & { kind: 'element' | 'empty' };
  timer: unknown;
}

interface Options {
  store: ReturnType<typeof createStore>;
  timings: Timings;
  policy: BoardPolicy;
  toWorld(clientX: number, clientY: number): Point;
  /** Starts a gesture that listens to these pointers. */
  begin<S>(gesture: Gesture<S>, e: PointerInput, press: Press, pointers?: readonly number[]): boolean;
  /** Ends the gesture that is going on, as when its pointer was let go. */
  stop(): void;
}

export function createTouch({ store, timings, policy, toWorld, begin, stop }: Options) {
  /** Where each finger is now, at most two: a third one changes nothing. */
  const fingers = new Map<number, PointerInput>();
  let waiting: Waiting | null = null;
  let lastTap: { id: string; time: number } | null = null;

  function stopWaiting() {
    if (!waiting) return;
    clock.clearTimeout(waiting.timer);
    waiting = null;
    store.update({ gesture: null, hold: null });
  }

  /** Held long enough. */
  function held() {
    const { press, hit } = waiting!;
    stopWaiting();
    if (hit.kind === 'empty') {
      const { clientX, clientY } = press;
      store.update({}, { type: 'menu', data: { clientX, clientY, at: toWorld(clientX, clientY), ids: null, how: 'hold', target: press.target } });
      return;
    }
    const { selection, elements } = store.get();
    if (!elements.has(hit.id)) return; // deleted under the finger
    // From where the finger is now: it may have shaken a little.
    if (!begin(drag, fingers.get(press.pointerId)!, { hit, button: 'main', held: [hit.id] })) return;
    store.update({ hold: { id: hit.id, picked: true }, selection: selected(selection, [hit.id], 'replace', elements), selectedLink: null });
  }

  function wait(press: PointerInput, hit: Waiting['hit']) {
    const stays = hit.kind === 'element' && policy.canMove?.([hit.id]) === false; // a tap and a swipe work as usual
    const timer = stays ? null : clock.setTimeout(held, hit.kind === 'element' ? timings.hold : timings.holdEmpty);
    waiting = { press, hit, timer };
    store.update({ gesture: 'hold', hold: hit.kind === 'element' && !stays ? { id: hit.id, picked: false } : null });
  }

  function tap({ press, hit }: Waiting, time: number) {
    const { selection, elements } = store.get();
    if (hit.kind === 'empty') {
      lastTap = null;
      store.update({ selection: selection.size ? NOTHING : selection, selectedLink: null }, { type: 'tap', data: { id: null, target: press.target } });
      return;
    }
    const again = lastTap?.id === hit.id && time - lastTap.time < timings.doubleTap;
    lastTap = again ? null : { id: hit.id, time };
    if (again) {
      const { clientX, clientY, target } = press;
      store.update({}, { type: 'activate', data: { hit, how: 'double-tap', clientX, clientY, at: toWorld(clientX, clientY), target } });
    } else store.update({ selection: selected(selection, [hit.id], 'replace', elements), selectedLink: null }, { type: 'tap', data: { id: hit.id, target: press.target } });
  }

  return {
    /** This finger, or any. */
    isDown: (pointerId?: number) => (pointerId === undefined ? fingers.size > 0 : fingers.has(pointerId)),
    down(e: PointerInput, hit: Hit) {
      if (fingers.size >= 2) return;
      const [first] = fingers.values();
      fingers.set(e.pointerId, e);
      if (first) {
        stopWaiting();
        stop();
        begin(pinch(first), e, { hit, ...PANS }, [first.pointerId, e.pointerId]);
      } else if (hit.kind === 'element' || hit.kind === 'empty') wait(e, hit);
      else if (hit.kind === 'link') store.update({ selection: store.get().selection.size ? NOTHING : store.get().selection, selectedLink: hit.id });
    },
    /** Before the gesture gets the move: this may be the one that starts it. */
    move(e: PointerInput) {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, e);
      if (waiting?.press.pointerId !== e.pointerId) return;
      const { press, hit } = waiting;
      if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) <= timings.swipe) return;
      stopWaiting();
      begin(pan, press, { hit, ...PANS });
    },
    /** After the gesture has ended. */
    up(e: PointerInput, cancelled: boolean) {
      if (!fingers.delete(e.pointerId)) return;
      const was = waiting;
      if (was?.press.pointerId === e.pointerId) {
        stopWaiting();
        if (!cancelled) tap(was, e.time);
      }
    },
    /** The finger that stays when the other one of a pinch is lifted goes on moving the board. */
    panOn() {
      const [rest] = fingers.values();
      if (rest) begin(pan, rest, { hit: { kind: 'empty' }, ...PANS });
    },
    clear() {
      stopWaiting();
      fingers.clear();
    },
  };
}
