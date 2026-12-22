// The core's public types. Only what works today is declared: the rest of section 3.2 of
// docs/engine-extract-plan.md is added by the step that implements it.
import type { Limits } from './config/limits.ts';
import type { Undo } from './store/undo.ts';

export interface BoardElement {
  id: string;
  /** The app's own word (note, image, column...). The core never looks inside. */
  type: string;
  x: number;
  y: number;
  w: number;
  /** null: the content decides, and the host measures it (see setRects). */
  h: number | null;
  z: number;
  /** The element this one sits in, e.g. a card in a column. */
  parent: string | null;
  /** Its place inside the parent. */
  order: number | null;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** screen = world * s + (x, y) */
export interface View {
  x: number;
  y: number;
  s: number;
}

export type Patch = Partial<Omit<BoardElement, 'id'>> & { id: string };

/**
 * A snapshot. Nothing in it is changed afterwards: every change makes a new state, with a new Map or Set
 * for the part that changed and the same objects for everything that didn't, so `===` tells what changed.
 */
export interface BoardState {
  readonly elements: ReadonlyMap<string, BoardElement>;
  /** Measured boxes in world px. An element that was never drawn has none. */
  readonly rects: ReadonlyMap<string, Rect>;
  readonly view: View;
  readonly selection: ReadonlySet<string>;
  /** The elements whose width is being pulled now. */
  readonly resizing: ReadonlySet<string>;
}

/** What changes on every pointer move, outside the state so nothing has to render for it. */
export interface Transient {
  /** The view on the screen now. `state.view` follows when a pan ends. */
  readonly view: View;
  /** The widths being pulled, or null. */
  readonly resize: { readonly sizes: ReadonlyMap<string, { w: number }> } | null;
}

/** A pointer event as a plain object. board-dom makes them from the browser's. */
export interface PointerInput {
  pointerId: number;
  pointerType: 'mouse' | 'pen' | 'touch';
  clientX: number;
  clientY: number;
  /** As in the browser: 0 is the main button, -1 none (on a move). */
  button: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  /** ms */
  time: number;
  /** Whatever was under the pointer. The core only hands it back to the host. */
  target?: unknown;
}

export interface WheelInput {
  clientX: number;
  clientY: number;
  deltaX: number;
  deltaY: number;
  /** As in the browser: 0 counts in px, 1 in lines, 2 in pages. */
  deltaMode: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  target?: unknown;
}

/** What a press is on. */
export type Hit = { kind: 'element'; id: string } | { kind: 'handle'; id: string; handle: 'resize' | 'move' | 'connect' } | { kind: 'empty' } | { kind: 'ui' };

/** What only the one who draws the board can answer. */
export interface BoardHost {
  hitAt(e: PointerInput): Hit;
  /** The canvas' place and size on the page, in screen px. */
  canvasRect(): Rect;
  /** true: the wheel scrolls what is under it (a long text), not the board. */
  wheelScrollsContent?(e: WheelInput): boolean;
  /** true: this step of a pan must reach the state at once, because something is rendered from it. */
  panNeedsState?(view: View): boolean;
  /** For an element that was never drawn, so never measured. */
  estimateSize?(el: BoardElement): { w: number; h: number };
}

/** What the user may do. Without an answer everything is allowed; roles stay in the app. */
export interface BoardPolicy {
  canResize?(id: string): boolean;
}

export interface BoardEvents {
  selectionChange: { ids: ReadonlySet<string> };
  /** A gesture changed elements, and the board has the change already. Save it; `before` undoes it. */
  commit: { kind: 'resize'; patches: Patch[]; before: Patch[] };
}

export interface BoardOptions {
  /** Needed for pointer input; without it presses are ignored. */
  host?: BoardHost;
  policy?: BoardPolicy;
  elements?: readonly BoardElement[];
  view?: View;
  limits?: Partial<Limits>;
  /** How many undo steps are kept. */
  undoLimit?: number;
}

export type SelectMode = 'replace' | 'add' | 'toggle';

export interface Board {
  getState(): BoardState;
  /** Called after every change. Answers the function that stops it. */
  subscribe(listener: () => void): () => void;
  on<K extends keyof BoardEvents>(type: K, fn: (e: BoardEvents[K]) => void): () => void;

  getTransient(): Transient;
  /** Called on every pointer move of a gesture: do no more than draw it. Answers the function that stops it. */
  subscribeFrame(fn: (t: Transient) => void): () => void;

  pointerDown(e: PointerInput): void;
  pointerMove(e: PointerInput): void;
  pointerUp(e: PointerInput): void;
  /** Ends the gesture and puts everything back. */
  pointerCancel(e: PointerInput): void;

  /** Replaces every element. Rects and selection of elements that are gone go too. */
  setElements(list: readonly BoardElement[]): void;
  /** Changes some fields. Ids the board doesn't have are ignored. */
  applyPatches(patches: readonly Patch[]): void;
  /** Removes exactly these ids. What happens to the elements inside them is the app's choice. */
  removeElements(ids: readonly string[]): void;
  /** Adds measured boxes to the known ones; with replace, forgets the others. */
  setRects(rects: ReadonlyMap<string, Rect>, opts?: { replace?: boolean }): void;
  /** Jumps there. The scale is kept within the limits. */
  setView(view: View): void;
  /** One step of a pan: the board moves, and the state follows when the pan is over. */
  panTo(x: number, y: number): void;
  endPan(): void;
  /** The world point under the pointer stays there. */
  zoomAt(clientX: number, clientY: number, factor: number): void;
  /** Around the middle of the canvas. */
  zoomBy(factor: number): void;
  /** Shows these elements, or every element that isn't inside another one. pad: screen px kept free around them. */
  fit(ids?: readonly string[], pad?: number): void;
  /** The world point at a place on the page. */
  toWorld(clientX: number, clientY: number): Point;
  /** Pans, or zooms with Ctrl or Cmd. true: handled, so the page must not scroll. */
  wheel(e: WheelInput): boolean;
  /** Whether something is being moved now: a bad moment for heavy work. */
  isBusy(): boolean;

  select(ids: Iterable<string>, mode?: SelectMode): void;
  /** Every element that isn't inside another one. */
  selectAll(): void;
  clearSelection(): void;

  readonly undo: Undo;
  /** Ends a gesture that is going on, and drops the listeners and the undo steps. Changes after this reach nobody. */
  destroy(): void;
}
