# Engine extract: plan (TypeScript core + React/Vue adapters)

Status: plan only. No app code is changed by this PR.

Version 3. It takes in the owner's review notes on version 2 (commit `88fe3be`). Line numbers are from
`main` at `175e1fd`. "Board.jsx:123" means `web/src/Board.jsx`, line 123.

## 0. Goal and decisions

Goal: take the board engine out of `web/src/Board.jsx` (3,064 lines) and make it a standard TypeScript
library. React and Vue use it through thin adapters. It must stay fast.

**Decided by the owner**

- Build, CI and the demo may break while the migration runs. They must work again before it ends.
- Tuned timings and animations become SDK defaults. Apps can override them.
- The code is modular, so each action (drag, resize, pinch...) can be upgraded on its own.
- GPU rendering and multi-core work come at the end, and only if needed (section 9).
- The core has no React or Vue import. It is built here as npm workspaces and moves to its own repo
  later, to be published on npm by the owner.

**Proposed in the review, recommended here, for the owner to confirm (section 11)**

- Extend the SDK with options, policy, events and plug-in gestures. No class inheritance.
- A rendering fast path in the core and the DOM layer from the start.
- A new `board-dom` package shared by the React and Vue adapters.
- Multi-item resize, a spatial index and a debug timing mode in the core design.

**Owner's answers to the open questions (version 3)**

- **Vue waits** until the zboard upgrade is finished. The Vue adapter and the tiny Vue example move to
  the end, after Board.jsx is replaced. The core has no React in it from day one, and one
  adapter-neutral test (the core driven by plain objects in Node) keeps the API from becoming
  React-shaped.
- **Test devices:** the owner's PC with a GPU, an iPad, and an iPhone 13 Pro. Targets and baseline per
  device (section 5).
- **Multi-item resize:** the owner is still thinking. The core resizes a set of ids; zboard gets no UI
  for it yet.
- **License, package names, PR mode:** decide later. `@SCOPE` placeholders and `"private": true` stay.

## 1. Map of today

| File | Lines | What it is |
| --- | --- | --- |
| `Board.jsx` | 3,064 | One component. Almost everything. |
| `styles.css` | 4,899 | All styles. |
| `Cards.jsx` | 878 | Card bodies per type, `CardView`, `SelectionFrame`. |
| `Menu.jsx` | 667 | The ☰ menu. |
| `uploads.js` | 322 | Big, resumable uploads. |
| `pack.js` | 272 | "Pack tight". Pure maths, has a test. |
| `App.jsx` | 243 | Login, routing, top bar. Renders `<Board key={route.board}>` (App.jsx:229-230). |
| `land.js` | 105 | Where moved cards land on another board. Uses the DOM and card types. |
| `role.js` | 15 | What the signed-in password may do. |
| `stack.js` | 8 | Z-order. |

All files are in `web/src/`.

Board.jsx by group. "Tangle" is how much the code knows about zboard's server, card types and roles.

| Group | Where | Lines | Tangle |
| --- | --- | --- | --- |
| State and refs | 110-205 | ~95 | high |
| Load and live sync | 206-316 | ~110 | high |
| Viewport: pan, zoom, wheel, fit | 317-327, 381-467, 1349-1363 | ~170 | low |
| Measuring card boxes | 328-380, 2380-2387 | ~65 | low |
| Touch: pan, pinch, hold, double tap | 1955-2121 | ~165 | medium |
| Mouse/pen gestures | 1659-1954 | ~295 | high |
| Selection and marquee | 1660-1734, 1816-1828, 1344-1347 | ~60 | low |
| Drag / move, columns, drop | 1829-1868, 1882-1914 | ~70 | high |
| Drop into a board (animation) | 1736-1795 | ~60 | medium |
| Drop targets / hit testing | 56, 1629-1658, 1918 | ~35 | high |
| Resize (one card, width only) | 1688-1691, 1825-1828, 1886 | ~10 | low |
| Arrows | 92-108, 604-651, 2444-2507 | ~180 | medium |
| Z-order | 474-477, 1195-1211 | ~30 | low |
| Create, paste, drop, uploads | 479-531, 724-886, 2146-2312 | ~400 | high |
| Clipboard | 59-69, 1428-1565 | ~150 | high |
| Undo (100 closures) | 469-473, 653-662 | ~20 | low |
| Keyboard | 2156-2281 | ~125 | medium |
| Card actions, selection commands | 887-1343 | ~455 | high |
| Context menu items | 1566-1628 | ~60 | high |
| Rendering: culling, layers | 2313-2549 | ~235 | medium |
| Action panel, overlays, JSX | 2550-3064 | ~515 | high |

Facts that shape the design:

- **No snapping exists.** `GRID = 24` (Board.jsx:46) is only the dotted background.
- **Heights come from the DOM.** A new card gets `h: null` (496) and is measured (331-369).
- **The DOM contract.** 28 e2e files find cards by `data-card-id`. Class names and data attributes stay.
- **Hot state lives in refs** (`S.current`, 168; `gesture`, 193; `touchG`, 1957).
- **Linked numbers are copied today.** The hold is 280 ms in Board.jsx:2015 and again as `0.28s` in
  styles.css:390.
- **Six places install or build in `web/`:** Dockerfile:4-9, pages.yml:30-38, zeview-smoke.yml:32,
  ci-setup.sh:10, start.sh:43, start.ps1:24-29.
- **The repo has no LICENSE file.**

## 2. Review findings, checked against the code

I checked each finding in Board.jsx and the build files. I agree with all of them. Notes on each:

**Core API gaps (1-8)**

1. **`ui` hit ignores every press.** Confirmed. Today the pan/menu check runs before the "is it a
   button" check: right, middle and Space+drag pan from anywhere (Board.jsx:1681-1685), and only then
   are buttons skipped (1695). Fix: a `ui` hit ignores only a plain primary press and touch.
2. **`WheelInput` has no `target`.** Confirmed: the wheel scrolls notes, text areas and `.scrolls`
   unless Ctrl/Cmd is held (452). Fix: `target` in `WheelInput`, and `host.wheelScrollsContent()`.
3. **`hitAt` gets no modifier keys.** Confirmed: Shift/Ctrl press on a handle goes through to the card
   under it (1666-1670). Fix: `hitAt` gets the whole `PointerInput`.
4. **No platform information.** Confirmed: `IS_MAC` (52) makes Ctrl+click a menu click (1681).
   Fix: option `platform: 'mac' | 'other'`, set by the adapter.
5. **`open`/`edit` carry only an id.** Confirmed: double-click on a board's title renames it (2129),
   on an arrow opens its label (2136-2141), and the open-or-edit choice depends on card type (2130-2133,
   2086). Mouse double-click comes from the browser's `dblclick` (2122); touch double tap is timed in
   the touch code (2080-2087), and `dblclick` is ignored after touch (2124). Fix: one `activate` event
   with the `Hit`, the target and the kind. The adapter forwards `dblclick`; the core times double tap.
6. **No pan or pinch signal in the state.** Confirmed: the layer redraw waits while
   `gesture.current || touchG.current` (396). Fix: `state.gesture`.
7. **No size estimate for undrawn cards.** Confirmed: `rectOf` guesses `DEFAULT_W` × 200 (371), culling
   guesses 320 high (2360), fit uses `rectOf` (1353), and measuring keeps old rects of culled cards
   (351-361). Fix: `host.estimateSize()`, and `setRects` merges.
8. **`parent` only for marquee and select all.** Confirmed: a child of a dragged column is left out
   of the drag (1834), and a child dragged alone is lifted out at its drawn place and width (1836-1839).
   Fix: both rules in the drag contract (section 3.3).

**State (9-10)**

9. **A shared Map hides updates.** Agreed. Version 2 said "keeps the Map otherwise shared", which is
   wrong for selectors. Fix: a new Map per committed change, unchanged elements reused. Per-frame
   movement goes through the fast path, not through `elements`.
10. **Board switching undefined.** Partly. Today it is defined: `<Board key={route.board}>`
    (App.jsx:229-230) remounts per board, so undo (190) and selection (123) reset, and the top bar sits
    outside in App.jsx (153). Version 2 didn't say this. Fix: one core board per board id, the board
    screen keyed by id, the top bar outside it.

**Step order (11-12)**

11. **Version 2's step 11 broke touch until its step 12.** Confirmed: touch enters through `onPointerDown`
    (1674-1676) and hands a held card to `beginRef` (2014).
12. **Version 2's step 11 needed its steps 13 and 14.** Confirmed: the mouse path selects (1704-1714) and drops
    (1889-1914). Fix for both: the new input path is wired all at once (mouse, touch, selection, drop
    targets) behind a flag, with the old path kept until it passes (section 7, step 10).

**Build and CI (13-18)**: all to finish before the migration ends (section 6).

13. Demo copies `sqlite3.wasm` from `web/node_modules` (web/demo/build.mjs:60). Confirmed.
14. The demo's three `build()` calls use `configFile: false` (build.mjs:38, 49, 75). Confirmed.
15. `resolve.conditions` replaces Vite's defaults. I agree from Vite's docs; not tried here.
16. `pages.yml` runs only on pushes to main or by hand, and its paths miss `packages/**` and the root
    lockfile (pages.yml:6-10). Confirmed.
17. † No CI for unit tests. Confirmed: no workflow runs `web/test/pack.mjs` or any unit test.
18. † Published packages and the `source` condition. Partly. It breaks only for a consumer whose
    bundler also uses a `source` condition, but some do. Fix: a private condition name
    (`zb-source`) and strip it at publish.

## 3. Design

### 3.1 Packages and modules

```
packages/
  board-core/src/            no DOM, no framework, no dependencies
    board.ts                 createBoard: wires the rest together
    store/                   elements, rects, selection, undo, spatial index
    viewport/                pan/zoom maths, visible area
    input/                   pointer events -> picks the gesture; hold/tap/double tap/swipe timing
    gestures/                drag  resize  pan  pinch  marquee  connect  tool
    math/                    pure: resizeRects, dragSet, edgePoint, bounds, pack, zorder
    config/                  timings.ts  limits.ts  (every tuned number, with its reason)
    debug/                   timing marks, gesture recorder and replay
  board-dom/src/             shared by React and Vue
    events.ts                DOM event -> PointerInput / WheelInput
    hit.ts                   domHitAt(selectors): today's closest()/elementsFromPoint logic
    fast-path/               writes transforms once per frame
    measure/                 offset* + ResizeObserver -> setRects
    motion/                  pickup  drag  drop  (defaults copy today's CSS)
  board-react/               hooks, Canvas, Host, Slot
  board-vue/                 composables, Canvas, Host, Slot (full version waits, see 3.10)
    example/                 tiny Vite + Vue app
```

Rules:

1. Every gesture has one contract: `match`, `start`, `move`, `end`, `cancel`.
2. Gestures never import each other. Handoffs (pinch to pan, hold to drag) go through `input/`.
3. Gestures return a change; the core applies it. One place for undo, policy and debug timing.
4. Maths sits apart from gestures, as pure functions.
5. No bare numbers in gesture files. They come from `config/`.
6. Dependencies go one way: `board-react`/`board-vue` → `board-dom` → `board-core`. Lint enforces it
   (`eslint-plugin-import` `no-restricted-paths`, or a 20-line script in `npm test`).
7. The core says what is where. The renderer decides how to draw it.
8. Hold, tap, double tap and swipe compete for one finger, so their timing stays together in `input/`.
   Folders inside four packages, not a package per gesture.

### 3.2 The core's public API

Changes from version 2 carry the finding number in a comment.

```ts
// ---- data ----
export interface BoardElement {
  id: string;
  type: string;              // the core never looks inside
  x: number; y: number;
  w: number;
  h: number | null;          // null: measured by the host
  z: number;
  parent: string | null;     // e.g. a card in a column
  order: number | null;      // place inside the parent                          (#8)
}
export interface Rect { x: number; y: number; w: number; h: number }
export interface View { x: number; y: number; s: number }   // screen = world * s + (x, y)
export type Patch = Partial<Omit<BoardElement, 'id'>> & { id: string };

// ---- input: plain objects, made by board-dom from DOM events ----
export interface PointerInput {
  pointerId: number;
  pointerType: 'mouse' | 'pen' | 'touch';
  clientX: number; clientY: number;
  button: number;            // -1 on move
  shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean;
  time: number;
  target?: unknown;          // handed back to the host untouched
}
export interface WheelInput {
  clientX: number; clientY: number;
  deltaX: number; deltaY: number; deltaMode: 0 | 1 | 2;
  ctrlKey: boolean; metaKey: boolean; shiftKey: boolean;
  target?: unknown;                                                               // (#2)
}

// ---- what the host gives ----
export type Hit =
  | { kind: 'element'; id: string }
  | { kind: 'handle'; id: string; handle: 'resize' | 'move' | 'connect' }
  | { kind: 'link'; id: string }          // an arrow in zboard
  | { kind: 'empty' }
  | { kind: 'ui' };   // a plain primary press and touch are ignored; right, middle and Space+drag still pan (#1)

export interface DropTarget { kind: string; id?: string; index?: number; data?: unknown }

export interface BoardHost {
  hitAt(e: PointerInput): Hit;                                                   // (#3)
  canvasRect(): Rect;
  findDropTarget?(e: PointerInput, dragging: ReadonlySet<string>): DropTarget | null;
  wheelScrollsContent?(e: WheelInput): boolean;   // true: leave it to the page      (#2)
  estimateSize?(el: BoardElement): { w: number; h: number };  // for never-drawn elements (#7)
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
}
export interface BoardPolicy {                    // roles stay in the app
  canMove?(ids: readonly string[]): boolean;      // false: the drag pans instead, as today (1803)
  canResize?(id: string): boolean;
  canConnect?(id: string): boolean;
  canCreate?(type: string): boolean;
}

export interface Timings {        // defaults = today's numbers; each has its reason in config/timings.ts
  hold: number;          // 280  ms, touch: hold a card to pick it up
  holdEmpty: number;     // 550  ms, touch: hold empty space for the add menu
  doubleTap: number;     // 350  ms
  dragStart: number;     // 4    px before a press becomes a drag
  swipe: number;         // 8    px before a touch hold becomes a pan
  menuSlop: number;      // 4    px: a right-press that moves less opens the menu
  settle: number;        // 350  ms of no gesture before the heavy layer redraw
}
export interface Limits { minScale: number; maxScale: number; minWidth: number }  // 0.1, 4, 120

export interface BoardOptions {
  host: BoardHost;
  policy?: BoardPolicy;
  platform?: 'mac' | 'other';    // mac: Ctrl+primary press = menu button (Board.jsx:1681) (#4)
  elements?: readonly BoardElement[];
  view?: View;
  timings?: Partial<Timings>;
  limits?: Partial<Limits>;
  undoLimit?: number;            // 100
  index?: { cell: number } | false;               // spatial index, cell size in world px (3.5)
  debug?: { marks?: boolean; record?: boolean };   // (3.8)
  layout?: LayoutConfig;
  /** @internal until zboard uses a custom gesture (3.6) */
  gestures?: readonly Gesture[];
}

// ---- state ----
export type GesturePhase = 'idle' | 'hold' | 'pickup' | 'drag' | 'drop' | 'cancel';
export interface BoardState {
  readonly elements: ReadonlyMap<string, BoardElement>;   // new Map per commit; unchanged elements reused (#9)
  readonly rects: ReadonlyMap<string, Rect>;
  readonly view: View;                // updated at gesture end and at most once per frame for others
  readonly selection: ReadonlySet<string>;
  readonly selectedLink: string | null;
  readonly marquee: Rect | null;
  readonly gesture: null | 'pan' | 'pinch' | 'drag' | 'resize' | 'marquee' | 'connect' | 'tool' | 'hold';  // (#6)
  readonly phase: { name: GesturePhase; ids: readonly string[] };   // for motion (3.7)
  readonly dragging: ReadonlySet<string>;
  readonly resizing: ReadonlySet<string>;   // a set: multi-item resize (3.4)
  readonly dropTarget: DropTarget | null;
  readonly linkPreview: { from: string; x: number; y: number } | null;
  readonly layout: LayoutConfig;
}

// ---- per-frame data, outside the state (fast path, 3.3) ----
export interface Transient {
  view: View;
  drag: { ids: readonly string[]; dx: number; dy: number } | null;
  resize: { sizes: ReadonlyMap<string, { w: number }> } | null;
}

// ---- events ----
export interface BoardEvents {
  commit: { kind: 'move' | 'resize' | 'reorder'; patches: Patch[]; before: Patch[]; dropTarget: DropTarget | null };
  connect: { from: string; to: string };
  create: { type: string; at: { x: number; y: number }; dropTarget: DropTarget | null };
  activate: { hit: Hit; target?: unknown; how: 'double-click' | 'double-tap' };   // replaces open/edit (#5)
  menu: { clientX: number; clientY: number; at: { x: number; y: number }; ids: string[] | null; target?: unknown };
  tap: { id: string | null };
  selectionChange: { ids: ReadonlySet<string> };
  viewChange: { view: View };       // after a gesture ends; the app may save it
  phase: { name: GesturePhase; ids: readonly string[] };
}

export interface Board {
  getState(): BoardState;
  subscribe(listener: () => void): () => void;
  on<K extends keyof BoardEvents>(type: K, fn: (e: BoardEvents[K]) => void): () => void;
  getTransient(): Transient;
  subscribeFrame(fn: (t: Transient) => void): () => void;    // fast path only

  // input
  pointerDown(e: PointerInput): void;
  pointerMove(e: PointerInput): void;
  pointerUp(e: PointerInput): void;
  pointerCancel(e: PointerInput): void;
  doubleClick(e: PointerInput): void;     // the adapter forwards the browser's dblclick (#5)
  wheel(e: WheelInput): boolean;          // true: handled, call preventDefault
  setSpacePan(on: boolean): void;
  startTool(type: string, e: PointerInput): void;

  // commands
  setElements(list: readonly BoardElement[]): void;
  applyPatches(patches: readonly Patch[]): void;
  removeElements(ids: readonly string[]): void;
  setRects(rects: ReadonlyMap<string, Rect>, opts?: { replace?: boolean }): void;  // merges by default (#7)
  setView(view: View): void;
  zoomAt(clientX: number, clientY: number, factor: number): void;
  zoomBy(factor: number): void;
  fit(ids?: readonly string[], pad?: number): void;
  select(ids: Iterable<string>, mode?: 'replace' | 'add' | 'toggle'): void;
  selectAll(): void;
  clearSelection(): void;
  visibleIds(margin?: number): readonly string[];      // from the spatial index
  toFront(ids: readonly string[]): Patch[];
  toBack(ids: readonly string[]): Patch[];
  toWorld(clientX: number, clientY: number): { x: number; y: number };
  undo: { push(fn: () => void | Promise<void>): void; undo(): Promise<boolean>; size(): number; clear(): void };
  debug: { record(): () => readonly PointerInput[]; replay(inputs: readonly PointerInput[], speed?: number): Promise<void> };
  setLayout(layout: LayoutConfig): void;
  destroy(): void;
}

export function createBoard(options: BoardOptions): Board;
export { toWorld, zoomAt, fit, pinch } from './viewport';
export { intersects, boundsOf, edgePoint, resizeRects, dragSet } from './math';
export { stackOrder, bornOrder, packTight, unitsOf } from './math';
export { DEFAULT_TIMINGS, DEFAULT_LIMITS } from './config';

export type SlotName = 'top' | 'sidebar' | 'main' | 'right' | 'bottom' | 'overlays';
export type LayoutConfig = { [K in SlotName]?: readonly string[] };
export function checkLayout(layout: LayoutConfig, parts: readonly string[]): string[];
```

**Board switching (#10).** One core board per board id. The board screen is keyed by the id, as
`<Board key={route.board}>` is today, so undo and selection reset. The top bar stays outside it.

**Not in the core:** card types, the server, roles, uploads, clipboard, keyboard shortcuts (except
Space), menu contents, arrow looks, column rules, `land.js`, FarSnapshot, readers, Draw.

### 3.3 Drag contract and fast path

Drag set (#8), as `dragSet(ids, elements)` in `math/`:

- A child whose parent is also dragged is left out. It moves with its parent (Board.jsx:1834).
- A child dragged alone leaves its parent at its drawn place and width, and goes on top (1836-1839).
  `before` keeps its `parent` and `order`, so undo puts it back.
- Dragged elements go on top and keep their order among themselves (1832-1843).
- The drop target decides where they end up. The app's `commit` handler saves it.

Fast path (proposed, section 5.2 of the notes):

- **Pan and zoom:** the core keeps the view in `Transient` and calls `subscribeFrame`. `board-dom`
  writes `world.style.transform` and the dots' transform directly, once per frame. `state.view`
  updates when the gesture ends, so React or Vue render only then, or when the visible tiles change.
- **Drag:** the core keeps `{ ids, dx, dy }`. `board-dom` moves only those nodes with a transform.
  Arrows touching them are moved by a host callback `onLinksMove(ids, rects)`. `elements` changes
  once, on drop.
- **Resize:** the same, with widths.
- **Floating bars** (format bar, arrow bar, cover picker, selection bar; Board.jsx:2493-2540) are
  placed from the view today, on every render. During pan they follow through the same frame callback,
  or hide until the gesture ends. Recommendation: follow; it is a CSS variable per bar.
- **Everything else** (selection, toolbars, card content) stays in React or Vue.

### 3.4 Multi-item resize

`resizing` is a set. `resizeRects(rects, delta, limits)` is pure.

- Pulling one handle while several elements are selected resizes the whole selection by the same
  delta. Each keeps `minWidth`.
- Pointer moves are handled once per frame. Widths are written first, then measured once.
- Only visible elements resize live. Off-screen ones get their width on release.
- If it is still slow: draw an outline and lay out on release (option `resize.live: false`).
- One `commit` with all patches, one undo step.

zboard today resizes one card (1688-1690). The owner has not decided whether zboard's UI resizes the
whole selection (section 11). Until then zboard passes a policy so only the pulled card resizes, and
the multi-item path is covered by unit tests only.

### 3.5 Spatial index

A grid of buckets (default cell 1,024 world px) in `store/`. Updated on commit, not per frame.
It replaces the scans that grow with the board:

- culling: filters every top card when tiles change (2350-2363),
- marquee: tests every card per move (1820-1826),
- hit tests and `visibleIds` for the fast path.

Rule: work per frame depends on what is visible or selected, never on the total.

### 3.6 Custom gestures (plug-ins)

```ts
interface Gesture<S = unknown> {
  name: string;
  match(e: PointerInput, hit: Hit, ctx: GestureContext): boolean;   // first match wins
  start(e: PointerInput, ctx: GestureContext): S;
  move(e: PointerInput, s: S, ctx: GestureContext): Change | void;
  end(e: PointerInput, s: S, ctx: GestureContext): Change | void;
  cancel(s: S, ctx: GestureContext): Change | void;
}
interface GestureContext {
  state: BoardState; timings: Timings; limits: Limits; policy: BoardPolicy;
  toWorld(x: number, y: number): { x: number; y: number }; now(): number;
}
type Change = {
  transient?: Partial<Transient>; select?: string[]; phase?: GesturePhase;
  commit?: BoardEvents['commit']; emit?: { [K in keyof BoardEvents]?: BoardEvents[K] };
};
```

The built-in gestures use the same contract. `gestures` stays `@internal` (not in the docs, not in
the export list) until zboard uses a custom one for real. A candidate is the pen in `Draw.jsx`.

### 3.7 Timings and motion

- **Feel** (when things happen) is in the core, as `timings`.
- **Look** (what it looks like) is in `board-dom`, as `motion`.

The core announces phases: `hold → pickup → drag → drop`, or `cancel`. `board-dom` plays the matching
animation. Defaults copy today's look: `card-hold` and `card-pop` (styles.css:396-412).

```tsx
<Canvas motion={{
  pickup: { scale: 1.05, duration: 150 },           // tweak a default
  drop: (el, { from, to }) => shrinkIntoBoard(el),  // replace one (zboard's Board.jsx:1736-1795)
  drag: false,                                       // turn one off
}} />
```

Rules:

1. Animations never hold up data: `commit` fires on drop at once.
2. A second finger, a cancel or a new grab interrupts any animation.
3. Linked values have one source. The hold animation reads `timings.hold` through a CSS variable
   (`--zb-hold`), instead of the copy in styles.css:390.
4. Reduced motion is respected by default, as zboard does today (styles.css:413).
5. Every tuned number has its reason next to it in `config/`.

### 3.8 Debug mode and gesture recorder

- `debug.marks`: `performance.mark/measure` around `input → core → DOM write → measure`, named
  `zb:input`, `zb:core`, `zb:write`, `zb:measure`. They show in Chrome DevTools' Performance panel.
- `debug.record`: keeps the `PointerInput`s with their times. `replay()` plays them back.
  A recording is only coordinates and buttons, no board content, so recordings from a phone can
  become unit test fixtures for the ported touch code.

### 3.9 Adapters

**board-dom** (shared): DOM event → `PointerInput`; `domHitAt(selectors)`; the fast path;
`measure` (offset sizes + ResizeObserver → `setRects`, only dragged ones during a drag, as 376-379);
motion defaults; platform detection.

**board-react**: `BoardProvider`, `useBoard(selector, isEqual?)` on `useSyncExternalStore`,
`useBoardEvent`, `<Canvas renderElement layers motion classNames>`, `<Host layout parts>`, `<Slot name>`.

**board-vue**: `provideBoard`, `useBoard(selector)` on a `shallowRef`, `useBoardEvent`,
`<BoardCanvas>` with a `#element` slot, `<BoardHost>`, `<BoardSlot>`.

### 3.10 Vue

Owner's answer: Vue waits until zboard runs on the new engine. `board-vue` and the tiny example
come at the end (step 13). Until then, two things keep the API from becoming React-shaped:

- `board-core` and `board-dom` never import React. The lint rule (3.1, rule 6) checks it.
- **An adapter-neutral test** (`packages/board-core/test/plain.test.ts`, from step 4): it drives the
  core with plain `PointerInput` objects and a fake `hitAt`, reads `getState()` and events, and checks
  pan, select, marquee, resize and (once ported) drag and touch. No adapter, no DOM, no framework.
  If a feature can only be tested through React, the API is wrong.

### 3.11 zboard on top

```js
const board = useMemo(() => createBoard({
  host: { hitAt: domHitAt(ZB_SELECTORS), canvasRect, findDropTarget, wheelScrollsContent, estimateSize },
  policy: zbPolicy, platform: isMac ? 'mac' : 'other',
}), []);                                   // this component is keyed by board id (#10)
useBoardEvent('commit', saveMove);         // server, columns, boards
useBoardEvent('activate', openOrEdit);     // card type decides: open, edit, rename, arrow label
```

Layout config, default = today's screen:

```js
export const layout = {
  top: ['back', 'logo', 'crumbs', 'search', 'saved', 'history', 'menu'],
  sidebar: ['toolbar'], main: ['board'], right: [], bottom: ['zoom'],
  overlays: ['contextMenu', 'formatBar', 'arrowBar', 'coverPicker', 'moveTo', 'readers', 'toast'],
};
```

Swap or move a part: `{ ...layout, bottom: [], right: ['zoom'] }` or `parts.zoom = MyZoom`.

## 4. Packaging

- **Workspaces:** root `package.json` with `"workspaces": ["packages/*", "web"]`, one lockfile.
  `server/` and `e2e/` stay outside.
- **zboard uses source:** each package's `exports` has a `zb-source` condition pointing at
  `src/index.ts`. Vite gets `resolve.conditions: ['zb-source', ...defaultClientConditions]`, also in
  the demo's three `build()` calls (#14, #15). No package build is needed for zboard.
- **Library build:** `npm run pack` (`packages/pack.mjs`): plain `tsc`, ESM + `.d.ts`, React/Vue as peer
  dependencies. Not tsup, so no bundler is needed. The `zb-source` condition is stripped there (#18).
  `npm run test:pack` installs the result in an empty project and compiles the READMEs' code with it.
- **Tests:** vitest. The core runs in Node, no DOM. `board-dom` and adapters use happy-dom for event
  translation only. Browser behaviour stays with zboard's e2e steps.
- **Small API:** only `src/index.ts` is exported. A test lists the export names.
- **Versions:** `0.x`, all packages on one version, `"private": true` until the split. Changesets
  (fixed mode) at the split.
- **Names:** placeholders `@SCOPE/board-core`, `-dom`, `-react`, `-vue`. Suggested real names and npm
  texts: section 12.
- **Repo split:** `git filter-repo --path packages/ --path <root config files>` on a fresh clone.
  Not `git subtree`: it takes one folder at a time. Add `--path web/src/pack.js --path web/src/stack.js`
  to keep their earlier history.
- **Publishing:** later, by the owner, with their own npm account. No npm token in any step.

## 5. Performance targets (proposals, not measurements)

The same tests on every device: a board with 10,000 items; pan, zoom, drag 100 items, resize 100
items (SDK only, through the bench), and today's 1,000-image board.

**Owner's decision: 60 Hz on every device.** The same target for the PC, the iPad and the iPhone 13 Pro,
even where the screen could run faster.

| Device | Target rate | Frame budget | Target: 95% of frames under | Core work |
| --- | --- | --- | --- | --- |
| Owner's PC with a GPU | 60 Hz | 16.7 ms | 16.7 ms | < 2 ms |
| iPad | 60 Hz | 16.7 ms | 16.7 ms | < 2 ms |
| iPhone 13 Pro | 60 Hz | 16.7 ms | 16.7 ms | < 2 ms |
| Headless Chromium (agent-vm) | none | - | trend only | < 2 ms |

Also: open time and fps at 1,000 images no worse than today's step7 (under 3 s to open).

The bench still measures and prints the real frame rate, but judges every device against 16.7 ms.
Safari's default (animation frames near 60 Hz) is fine; no feature flag needs changing.

**How the baselines are taken.** Agents can only measure headless Chromium on agent-vm, so its numbers
are for trends between PRs, not for the targets. Real-device numbers come from the owner:

- Step 2 adds a **bench mode to the online demo build** (`web/dist-demo`, `?bench=1`). The demo runs
  the server in the visitor's own browser, so the bench never touches real data or a real server.
- The owner opens the bench link on each device (from the PR's demo build, or GitHub Pages once
  merged), taps **Start**, and waits about two minutes. It seeds the boards, runs scripted pan, zoom,
  drag and resize with synthetic pointer events, and times each frame.
- At the end it shows one block of text: device, browser, frame rate, p50/p95/max per test. The owner
  pastes it into the PR, and it goes into `docs/perf-baseline.md`.
- The same page is run again after the fast-path and input steps (3, 7, 10, 11) to compare.

How to find where lag comes from:

1. Core only, 10,000 fake items, Node: slow means engine logic.
2. Core + adapter with empty boxes: slow means adapter or DOM writes.
3. Same with real zboard cards: slow means card content.
4. All fast but the app stutters: app code (saving, sync, toolbar).

## 6. Build and CI items (finish before the migration ends)

- By step 4: a PR workflow `.github/workflows/packages.yml` running `npm ci`, type checks, lint (the
  one-way rule and "no React in core or dom") and unit tests, including the adapter-neutral test
  (#17). It gets a Vue example build + smoke job in step 13, when the example exists.
- `pages.yml`: a build-only job on PRs; add `packages/**`, `package.json`, `package-lock.json` to its
  paths (#16).
- `demo/build.mjs`: find `sqlite3.wasm` with `createRequire(...).resolve` (#13); add the condition to
  its three `build()` calls (#14).
- Dockerfile stage 1, `ci-setup.sh`, `start.sh`, `start.ps1`, `zeview-smoke.yml`: install at the root.
- Note: while the Docker build is broken, `image.yml` builds no image, so nothing deploys. Accepted by
  the owner's decision, but the Dockerfile fix should land in the same PR as the workspace.

## 7. Order of work

**Where it stands (24 Dec 2026):** steps 1-10 are merged into `main-rework`; steps 11-13 are in PR 76.
Step 14 waits for the owner's decisions (section 11).

Every step: zboard behaves the same, same class names and data attributes. Checks: unit tests, web
build, the listed e2e steps on a fresh throwaway server, the full list on **high** steps. `step4` and
`step7` need Windows or the stress script; `step8.sh` needs `~/zboard`; where they can't run, the PR
says so.

1. **Lock down today's behaviour.** Add e2e checks that are missing today: Ctrl+click opens the menu
   on a Mac (fake `navigator.platform`); middle-drag pans; right-drag starting on a button or a link
   card still pans; the wheel scrolls inside a long note but Ctrl+wheel zooms there; pinch then lift
   one finger keeps panning. Already covered, keep: Shift-click through a handle (step35:132-137),
   double-click a board title renames (step10:75), right-drag pans (step5:26-33).
   Size ~250 e2e lines. Risk none. Cost: 1 PR.
2. **Baseline.** Bench mode in the demo build (`?bench=1`, section 5) for the owner's three devices,
   and `e2e/bench.mjs` driving the same page in headless Chromium for trends between PRs. 1,000
   images and 10,000 notes, seeded in the browser. Numbers go in `docs/perf-baseline.md`, one block
   per device. No board content. ~300 lines. Risk none. 1 PR, plus the owner's runs on the PC, iPad
   and iPhone 13 Pro.
3. **Fast path prototype, pan only,** in today's Board.jsx: write the transform directly during pan,
   `setView` at the end. Compare with the baseline. Useful even if the extract stops here.
   ~100 lines. Risk medium (floating bars, layer redraw). Protects: step2, step3, step5, step7, step13.
   1 PR.
4. **Workspace + core skeleton + CI.** Root workspace, Dockerfile and install scripts fixed in the same
   PR, `board-core` with store, events, undo, config, the `packages.yml` workflow, the lint rules and
   the adapter-neutral test (3.10). ~500 + lockfile. Risk medium (build). Protects: all, by build;
   step27-demo. 1-2 PRs.
5. **Pure parts into the core:** geometry, viewport, z-order, pack, undo, spatial index. Board.jsx
   calls them. ~600. Risk low. Protects: step2, step3, step7, step17, step35, step44. Unit tests for
   each. 3-4 PRs.
6. **Resize first, as the pattern.** Resize gesture + `resizeRects` (set-capable) in the core,
   `board-dom` with measure and the fast path, the React adapter's skeleton. zboard's resize goes
   through it (one card in the UI). ~600. Risk medium. Protects: step2, step18 (touch resize), step35,
   step40. Unit tests: limits, multi, one commit. 2 PRs.
7. **Viewport through the core** with the fast path from step 3. ~250. Risk medium. Protects: step2,
   step3, step7, step22. Compare with the baseline. 1 PR.
8. **Port the mouse and pen gestures** into the core: same steps, same numbers, from 1660-1954.
   Fake-event tests, added to the adapter-neutral test. Not wired. ~500. Risk low (unused). 1-2 PRs.
9. **Port touch** from 1955-2121, fake timers, plus recorder fixtures from the iPhone and iPad.
   Not wired. ~350. Risk low (unused). 1 PR.
10. **Wire all input at once, behind a flag** (#11, #12): mouse, touch, selection and drop targets
    together, `?input=core` turns it on, the old path stays. Run the full e2e list both ways. The owner
    tests on the iPhone 13 Pro and the iPad. Then flip the default, then remove the old path, in two
    more PRs. ~400 + removal. Risk **high**. Protects: step2, step3, step5, step11, step13, step17,
    step18, step23, step24, step25, step28, step35, step44, step46. 3 PRs.
11. **Replace Board.jsx piece by piece,** comparing with the baseline each time: `<Canvas>`, card types
    (from `BODIES`, Cards.jsx:792), server adapter, layout slots, then parts one per PR (zoom, toast,
    context menu, format bar, arrow bar, toolbar + action panel, saved panel, top bar), clipboard.
    50-900 each. Risk low to medium. Protects per part: zoom step2/step3; menu step5, step35, step43,
    step45, step46, step47; toolbar step13, step18; saved step6, step16, step23; top bar step19,
    step26, step46-pin-topbar; card types step10, 11, 14, 29, 33, 38, 40, 41, 47, 48; server adapter
    step2, step5, step27-demo, step43, step45. 12-14 PRs.
12. **Finish build, CI and demo** (section 6), READMEs and npm texts (section 12), changesets. 2 PRs.
13. **Vue, after zboard is done** (owner's answer): `board-vue` and the tiny example app (pan, zoom,
    select, resize, drag), with a CI job that builds it and `e2e/step57-examples.mjs`. ~800. Done as one
    example in both React and Vue (`packages/example`), which is also the code the READMEs show.
    Risk none for zboard. 2-3 PRs.
14. **Repo split.** Done 25 Dec 2026: [zboard-core](https://github.com/endiluong/zboard-core), MIT. On npm as
    `zboard-core`, `zboard-core-dom` and `zboard-core-react`, which ZBoard installs; `vue` is not released. This plan
    says `@zboard/*` for them. Paths below `packages/` are now in that repo.

Steps 1-3 can start before anything else is decided: they only add tests, a bench and a small speed-up
to today's code.

### Cost

- Version 1: 19 PRs. Version 2: about 31. This version: about **35-40**.
- Added: behaviour lock-down, baseline on three devices, pan prototype, `board-dom`, resize as the
  pattern, the two-path period for input, CI from the start.
- Moved to the end: Vue. It costs the same, but nothing waits on it.
- Rough estimate: **2 to 2.5 times version 1's work.** Most risk sits in step 10; most work sits in
  steps 8-11. The owner's device runs come in steps 2, 3, 7, 10 and 11.

## 8. Risks

1. **Touch and drag regressions.** The gestures are ported, not rewritten. Step 10 keeps the old path
   behind a flag until the new one passes everything and a real phone.
2. **Performance with React.** Hot state stays out of React: refs in zboard, `Transient` in the core.
   `useBoard(selector)` everywhere. A new elements Map only per commit (#9).
3. **Floating bars during the fast path** (3.3). They must follow or hide, or they lag behind.
4. **TypeScript in Docker and the demo.** Vite compiles the packages' source, so no extra build step.
   Steps 4 and 12 prove it, including the demo's own `build()` calls.
5. **Bundle size.** Today's main chunk: 391 kB, 130.6 kB gzip (`vite build` at 175e1fd). The core is
   expected under 15 kB gzip, `board-dom` under 5 kB. Each PR from step 6 on states the size.
6. **API stability before 1.0.** `0.x`, `private` until the split, the export-list test,
   `gestures` internal. Call it 1.0 only after zboard and the Vue example run on it without core
   changes for a while.
7. **What stays in zboard:** card types, server sync, roles, uploads, clipboard, keyboard, menus,
   arrows' look, columns, `land.js`, FarSnapshot, readers, Draw.
8. **CSS.** `styles.css` is not split. Adapters ship no CSS; they take class names. Motion defaults
   move from CSS keyframes to `board-dom` only in step 11, with the same look.

## 9. Later, only if the benchmark misses its targets

After the fast path and the spatial index, if the step 2 targets are still missed:

- **Workers first:** image decoding and resizing, the far-out picture with `OffscreenCanvas`, search,
  auto-layout of large boards. Not drag, resize or hit tests: their maths is tiny and messages add
  delay.
- **Then a GPU renderer for zoomed-out views only,** as an optional `board-gpu` next to `board-dom`.
  It extends what `FarSnapshot` does today to mid-zoom. The real DOM stays for zoomed in, editing,
  video, readers, typing (Vietnamese input) and accessibility. The hard part is hiding the switch.
- No chip detection. Check features, measure frame times, adjust quality.

## 10. What I did not check

- I ran no e2e steps. I read the ones named here to see what they cover.
- No tooling was installed or tried: TypeScript, tsup, vitest, Vue, workspaces, the `zb-source`
  condition, the lint rule.
- Finding 15 (Vite's default conditions) is from Vite's docs, not tried with this repo's Vite 8.
- Nothing was profiled. Section 5's numbers are proposals. Today's numbers come in step 2.
- I did not check that the fast path works with the `.world` layer redraw trick (Board.jsx:381-410).
  Step 3 is there to find out.
- I did not read every line of Board.jsx, and only the start of `Draw.jsx`, `FarSnapshot.jsx`,
  `SavedPanel.jsx`, `PdfReader.jsx`, `TextReader.jsx`, `Menu.jsx`.
- I did not check `extension/` or `cli/`. They talk to the server, not the board UI.
- Sizes are estimates from line ranges. The interfaces are a design, not compiled code.
- Package names on npm were checked on 23 Dec 2026 (section 12). Only a real publish proves that npm
  accepts a name.

## 11. Open questions for the owner

**Answered (version 3)**

- Vue: waits until the zboard upgrade is finished. Adapter and example at the end (step 13). The
  core stays free of React from day one, checked by lint and the adapter-neutral test.
- Test devices: the owner's PC with a GPU, an iPad, an iPhone 13 Pro. Baselines per device, taken by
  the owner with the bench page (section 5). Agents measure only headless Chromium.

**Still open**

1. **Multi-item resize: a zboard UI feature, or only an SDK ability?** The owner is still thinking.
   The core resizes a set of ids either way; zboard gets no UI for it until this is decided.
2. **Confirm the proposed design** (section 0): plug-ins and options instead of inheritance; the fast
   path from the start; the `board-dom` package; multi-item resize, spatial index and debug timings
   in the core.

**Decide later** (not needed before step 14)

3. **License.** Decided: MIT for the packages, in their own repo. This repo still has none.
4. **Package names.** Decided: `@zboard/core`, `dom`, `react`, `vue` (section 12), changed on 25 Dec 2026 to `zboard-core`, `zboard-core-dom` and so on. Every package stays
   `"private": true` until the owner wants them on npm. Check again that the scope is free then.
5. **PR mode:** one PR per step off `main`, merged in order, or all on one branch. Recommendation:
   one PR per step off `main`.

## 12. Being found: npm, Google and AI search

Added 23 Dec 2026. Suggestions for the owner to confirm. Nothing is published or renamed yet.

### Name

Checked on the npm registry on 23 Dec 2026:

| Name | Result |
| --- | --- |
| `board-core`, `board-react` | Taken by others. That `board-core` is also a "framework-free canvas board engine". |
| `board.js`, `boardjs` | No such package, but `board-js` exists, and npm refuses names that [differ only in punctuation](https://blog.npmjs.org/post/168978377570/new-package-moniker-rules). |
| `@boardjs` scope | Already registered, with no public packages. |
| `@zboard`, `@zboardjs` scopes | Not registered. |

- **Recommendation:** `@zboard/core`, `@zboard/dom`, `@zboard/react`, `@zboard/vue`. It matches the app,
  and one scope holds every package.
- "Board.js" as a brand is hard to search for: results mix it with chessboard libraries and other
  board projects.
- The owner creates the npm organization, from their own account. Until then `@SCOPE` stays.

### What each search reads

- **npm** matches the [title, description, README and keywords](https://docs.npmjs.com/searching-for-and-choosing-packages-to-download/).
  A new package can take up to two weeks to show.
- **Google** [ignores the keywords meta tag](https://developers.google.com/search/docs/fundamentals/seo-starter-guide),
  and repeating words breaks its spam rules. Its AI answers need
  [an indexed page with original content](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide);
  it ignores `llms.txt`.
- **ChatGPT search** needs the site's `robots.txt` to [allow `OAI-SearchBot`](https://developers.openai.com/api/docs/bots).

### Text for `package.json` (core)

```json
"description": "Headless infinite canvas engine for whiteboards and moodboards: pan, zoom, drag, resize and undo. Framework-agnostic TypeScript, zero dependencies.",
"keywords": ["infinite-canvas", "whiteboard", "moodboard", "canvas-engine", "pan-zoom", "drag-and-drop", "resize", "headless", "framework-agnostic", "typescript"]
```

- Add `react` and `react-hooks` to the React package only, and `vue` to the Vue package only.
- List only what the package does at release. Drag is not in the core yet.
- "whiteboard" is crowded (678 packages, led by konva and tldraw). "moodboard" (35) and "pan-zoom"
  (39) are easier to stand out in.

### To do, in order of effect

1. Settle the name (section 11, question 4).
2. A README per package (step 12): what it does in the first sentence, install command, short example,
   demo link, measured speed at 10,000 cards.
3. A web page for the engine with the live demo, linked from `homepage` and `repository` in each
   `package.json`.
4. A description and topics on the GitHub repo. It has neither today.

None of this guarantees a ranking.
