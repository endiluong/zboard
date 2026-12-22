import type { PointerInput, View } from '../types.ts';
import { pinch as pinched, type Fingers } from '../viewport/view.ts';
import type { Gesture, GestureContext } from './gesture.ts';

type Two = readonly [PointerInput, PointerInput];

interface Pinch {
  now: Two;
  /** The view and the fingers when the second one came down: every move counts from there. */
  from: { view: View; fingers: Two };
}

const fingersIn = ([a, b]: Two, { canvasRect }: GestureContext): Fingers => {
  const { x, y } = canvasRect();
  return {
    middle: { x: (a.clientX + b.clientX) / 2 - x, y: (a.clientY + b.clientY) / 2 - y },
    apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, // both on the same spot
  };
};

/** Two fingers move and zoom the board at once. It takes the moves of both. */
export const pinch = (first: PointerInput): Gesture<Pinch> => ({
  name: 'pinch',
  start: (second, _press, { view }) => ({ now: [first, second], from: { view, fingers: [first, second] } }),
  move(e, s, ctx) {
    const [a, b] = s.now;
    s.now = e.pointerId === a.pointerId ? [e, b] : [a, e];
    return { view: pinched({ view: s.from.view, fingers: fingersIn(s.from.fingers, ctx) }, fingersIn(s.now, ctx), ctx.limits) };
  },
  end: () => null,
});
