// What every gesture is. A gesture looks at the state and answers what should change; it changes nothing
// itself, so undo, saving and the fast path have one place (input/router.ts). Gestures never import each other.
import type { Limits, Timings } from '../config/index.ts';
import type { EventOf } from '../store/store.ts';
import type { BoardElement, BoardPolicy, BoardState, Carried, DropTarget, Hit, Point, PointerInput, Rect, Transient, View } from '../types.ts';

export interface GestureContext {
  state: BoardState;
  /** On the screen now. The state's is behind during a pan. */
  view: View;
  limits: Limits;
  timings: Timings;
  policy: BoardPolicy;
  canvasRect(): Rect;
  toWorld(clientX: number, clientY: number): Point;
  /** Where an element is on the board, measured or guessed. */
  boxOf(el: BoardElement): Rect;
  dropTargetAt(e: PointerInput, carried: Carried): DropTarget | null;
}

/** A press as the router read it: selecting is done already. */
export interface Press {
  hit: Hit;
  /** main: the left button, a pen or a finger. menu: the right one, or Ctrl+click on a Mac. pan: the middle one, or with Space held. */
  button: 'main' | 'menu' | 'pan';
  /** The elements this press took hold of: the whole selection when it is on a selected one. */
  held: readonly string[];
}

/** The part of the state that lives only as long as the gesture. When it is over the router clears it. */
export type Live = Pick<BoardState, 'resizing' | 'dragging' | 'dropTarget' | 'marquee' | 'linkPreview' | 'tool' | 'hold'>;

export interface Change {
  state?: Partial<Live & Pick<BoardState, 'selection'>>;
  /** Shown while the pointer moves, outside the state. */
  transient?: Partial<Omit<Transient, 'view'>>;
  /** Moves the board so that its view starts here. */
  pan?: Point;
  /** Shows this view at once. */
  view?: View;
  /** Told to the app. The patches of a commit are applied to the elements first. */
  event?: EventOf;
}

export interface Gesture<S> {
  name: NonNullable<BoardState['gesture']>;
  /** What the gesture needs to remember, or null when this press isn't for it. */
  start(e: PointerInput, press: Press, ctx: GestureContext): S | null;
  /** What shows from the press on, before any move. */
  begin?(s: S): Partial<Live>;
  move(e: PointerInput, s: S, ctx: GestureContext): Change | null;
  /** The pointer was let go. A cancelled gesture isn't asked: nothing of it stays. */
  end(e: PointerInput, s: S, ctx: GestureContext): Change | null;
}
