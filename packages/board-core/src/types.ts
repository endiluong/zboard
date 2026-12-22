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
}

export interface BoardEvents {
  selectionChange: { ids: ReadonlySet<string> };
}

export interface BoardOptions {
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

  /** Replaces every element. Rects and selection of elements that are gone go too. */
  setElements(list: readonly BoardElement[]): void;
  /** Changes some fields. Ids the board doesn't have are ignored. */
  applyPatches(patches: readonly Patch[]): void;
  /** Removes exactly these ids. What happens to the elements inside them is the app's choice. */
  removeElements(ids: readonly string[]): void;
  /** Adds measured boxes to the known ones; with replace, forgets the others. */
  setRects(rects: ReadonlyMap<string, Rect>, opts?: { replace?: boolean }): void;
  /** The scale is kept within the limits. */
  setView(view: View): void;

  select(ids: Iterable<string>, mode?: SelectMode): void;
  /** Every element that isn't inside another one. */
  selectAll(): void;
  clearSelection(): void;

  readonly undo: Undo;
  /** Drops the listeners and the undo steps. Changes after this reach nobody. */
  destroy(): void;
}
