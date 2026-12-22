// What every gesture is. A gesture looks at the state and answers what should change; it changes nothing
// itself, so undo, saving and the fast path have one place (input/router.ts). Gestures never import each other.
import type { Limits } from '../config/limits.ts';
import type { BoardEvents, BoardPolicy, BoardState, Hit, PointerInput, Transient } from '../types.ts';

export interface GestureContext {
  state: BoardState;
  limits: Limits;
  policy: BoardPolicy;
}

export interface Change {
  /** Shown while the pointer moves, outside the state. */
  transient?: Partial<Transient>;
  /** Applied to the elements and told to the app, which saves it. */
  commit?: BoardEvents['commit'];
}

export interface Gesture<S> {
  name: string;
  /** What the gesture needs to remember, or null when this press isn't for it. */
  start(e: PointerInput, hit: Hit, ctx: GestureContext): S | null;
  /** The elements it is about, for `state.resizing`. */
  ids(s: S): readonly string[];
  move(e: PointerInput, s: S, ctx: GestureContext): Change | null;
  end(e: PointerInput, s: S, ctx: GestureContext): Change | null;
}
