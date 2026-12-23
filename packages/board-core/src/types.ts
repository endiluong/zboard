// The core's public types. Only what works today is declared: the rest of section 3.2 of
// docs/engine-extract-plan.md is added by the step that implements it.
import type { Limits } from './config/limits.ts';
import type { Timings } from './config/timings.ts';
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
  /** ms. Between elements with the same z the newer one is on top (see stackOrder). */
  created_at?: number | null;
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
  /** An arrow, or whatever else the app draws between elements. Its own id: the board doesn't know links. */
  readonly selectedLink: string | null;

  /** What a pointer is doing, from the press on: a drag that hasn't moved yet is one too. The rest here lives as long. */
  readonly gesture: 'hold' | 'pan' | 'pinch' | 'resize' | 'connect' | 'drag' | 'marquee' | 'tool' | null;
  /**
   * The elements being dragged, bottom first, as to draw them until they are dropped: on top, and out of the
   * element they sat in. `elements` changes at the drop. How far they are is in `transient.drag`.
   */
  readonly dragging: ReadonlyMap<string, BoardElement>;
  /** Where a drop would go now, as the host answered. */
  readonly dropTarget: DropTarget | null;
  /** The selection box, in px on the page. */
  readonly marquee: Rect | null;
  /** The line being pulled out of an element, to this world point. */
  readonly linkPreview: { readonly from: string; readonly x: number; readonly y: number } | null;
  /** A toolbar button being dragged, and where the pointer is on the page. */
  readonly tool: { readonly type: string; readonly clientX: number; readonly clientY: number } | null;
  /** The element under a finger that stays there. picked: long enough, so it comes along when the finger moves. */
  readonly hold: { readonly id: string; readonly picked: boolean } | null;
  /** The elements whose width is being pulled now. */
  readonly resizing: ReadonlySet<string>;
}

/** What changes on every pointer move, outside the state so nothing has to render for it. */
export interface Transient {
  /** The view on the screen now. `state.view` follows when a pan ends. */
  readonly view: View;
  /** How far `state.dragging` is from where it was, in whole world px, or null. */
  readonly drag: { readonly ids: readonly string[]; readonly dx: number; readonly dy: number } | null;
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
export type Hit = { kind: 'element'; id: string } | { kind: 'handle'; id: string; handle: 'resize' | 'move' | 'connect' } | { kind: 'link'; id: string } | { kind: 'empty' } | UiHit;

/** A control the page handles itself, like a button or a text field. id: the element it is in. Only a pan and the menu start there. */
export interface UiHit {
  kind: 'ui';
  id?: string;
}

/** Something that takes what is dropped on it. The board compares kind, id, index and data, and hands them back. */
export interface DropTarget {
  kind: string;
  id?: string;
  index?: number;
  data?: unknown;
}

/** What the pointer is carrying: elements, the end of a new link, or an element still to be made. */
export type Carried = { kind: 'elements'; ids: ReadonlySet<string> } | { kind: 'link'; from: string } | { kind: 'tool'; type: string };

/** What only the one who draws the board can answer. */
export interface BoardHost {
  hitAt(e: PointerInput): Hit;
  /** The canvas' place and size on the page, in screen px. */
  canvasRect(): Rect;
  /**
   * What would take this if it were let go here, or null for the board itself. For a link: the element under the
   * pointer. Look at the pointer's place, not at its target: a finger's stays where it went down.
   */
  findDropTarget?(e: PointerInput, carried: Carried): DropTarget | null;
  /** true: the wheel scrolls what is under it (a long text), not the board. */
  wheelScrollsContent?(e: WheelInput): boolean;
  /** true: this step of a pan must reach the state at once, because something is rendered from it. */
  panNeedsState?(view: View): boolean;
  /** For an element that was never drawn, so never measured. */
  estimateSize?(el: BoardElement): { w: number; h: number };
}

/** What the user may do. Without an answer everything is allowed; roles stay in the app. */
export interface BoardPolicy {
  /** For all of them at once. false: pulling them moves the board instead. */
  canMove?(ids: readonly string[]): boolean;
  /** Asked for every selected element when one of them is pulled, so an app can also say: only the pulled one. */
  canResize?(id: string, pulled: string): boolean;
}

export interface BoardEvents {
  selectionChange: { ids: ReadonlySet<string> };
  /**
   * A gesture changed elements, and the board has the change already. Save it; `before` undoes it.
   * Dropped on a target (`dropTarget`) nothing changed yet and `patches` is empty: that target is the app's, so
   * the app says where the elements in `before` go.
   */
  commit: { kind: 'resize'; patches: Patch[]; before: Patch[] } | { kind: 'move'; patches: Patch[]; before: Patch[]; dropTarget: DropTarget | null };
  /** A line was pulled from one element to another. */
  connect: { from: string; to: string };
  /** at: the world point under the pointer, or in the middle of the canvas for a click. */
  create: { type: string; how: 'click' | 'drop'; at: Point; dropTarget: DropTarget | null };
  /** ids: the elements it is for, or null for the board. target: what the press was on. hold: by a finger that stayed. */
  menu: { clientX: number; clientY: number; at: Point; ids: string[] | null; how: 'press' | 'hold'; target?: unknown };
  /** A finger touched an element, or the empty board, and it is selected already. The mouse has no tap: it selects on the press. */
  tap: { id: string | null; target?: unknown };
  /** Asks to open or edit what is there; which of the two is the app's choice. */
  activate: { hit: Hit; how: 'double-click' | 'double-tap'; clientX: number; clientY: number; at: Point; target?: unknown };
  /**
   * The view changed, has stood still for `timings.settle`, and nothing is being moved: the time for heavy work,
   * which would make a pan right after a zoom stutter.
   */
  settle: { view: View };
}

export interface BoardOptions {
  /** Needed for pointer input; without it presses are ignored. */
  host?: BoardHost;
  policy?: BoardPolicy;
  elements?: readonly BoardElement[];
  view?: View;
  limits?: Partial<Limits>;
  timings?: Partial<Timings>;
  /** mac: Ctrl+click opens the menu, as the right button does. */
  platform?: 'mac' | 'other';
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
  /** Ends the gesture without changing any element. */
  pointerCancel(e: PointerInput): void;
  /** The browser's dblclick. A double tap is found without it. */
  doubleClick(e: PointerInput): void;
  /** A press on a toolbar button that makes such an element. Its moves go through pointerMove like any other. */
  startTool(type: string, e: PointerInput): void;
  /** While Space is held the main button moves the board. */
  setSpacePan(on: boolean): void;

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
  /** Selects a link, or none. Elements stay selected. */
  selectLink(id: string | null): void;
  /** Elements and link. */
  clearSelection(): void;

  readonly undo: Undo;
  /** Ends a gesture that is going on, and drops the listeners and the undo steps. Changes after this reach nobody. */
  destroy(): void;
}
