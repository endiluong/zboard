# Engine extract: plan (TypeScript core + React/Vue adapters)

Status: plan only. No app code is changed by this PR.

Goal, in the owner's words: separate the code logic from the engine part. The engine does drag and drop
and creating elements. The app is put together from parts: Host, Sidebar, Board (the main area), Top bar,
Right bar, Bottom bar. Today's pieces, like the right-click menu and the zoom control, become separate
components that can be placed or swapped.

Owner's decisions (second round, after the first version of this plan):

1. The engine is a **TypeScript core with no React or Vue import**: a headless state machine that takes
   commands and plain pointer events, and emits events. Thin adapters for **React** (zboard uses it) and
   **Vue** (proved by a small example app).
2. It will later move to **its own repo** (a name like `zb-sdk`) and be **published on npm**. It is built
   inside the zboard repo first, as npm workspaces.

All line numbers are from `main` at `175e1fd`. Sizes are measured with `wc -l` and from the section
comments (`// ---------- ... ----------`) inside `web/src/Board.jsx`.

## 1. Map of today

### The files

| File | Lines | What it is |
| --- | --- | --- |
| `web/src/Board.jsx` | 3,064 | One component, `Board` (Board.jsx:110 to the end). Almost everything. |
| `web/src/styles.css` | 4,899 | All styles, one file, 27 `@media` blocks. |
| `web/src/Cards.jsx` | 878 | Card bodies per type, `CardView`, `SelectionFrame`. |
| `web/src/Menu.jsx` | 667 | The ☰ menu: backup, cleanup, Clipper, extension. |
| `web/src/PdfReader.jsx` | 387 | Full-screen PDF reader (lazy). |
| `web/src/Draw.jsx` | 344 | Drawing layer (pen, eraser, its own keys). |
| `web/src/uploads.js` | 322 | Big, resumable uploads in pieces. |
| `web/src/pack.js` | 272 | "Pack tight". Pure maths, already has a test (`web/test/pack.mjs`). |
| `web/src/SavedPanel.jsx` | 271 | Saved items (clips) panel. |
| `web/src/App.jsx` | 243 | Login, routing by hash, the top bar, opens Search/Menu/History. |
| `web/src/MoveTo.jsx` | 209 | "Move to board" window. |
| `web/src/History.jsx` | 182 | The server's change log. Not undo. |
| `web/src/Search.jsx` | 176 | Search panel. |
| `web/src/FarSnapshot.jsx` | 174 | Far-out view of a big board drawn as one picture. |
| `web/src/api.js` | 141 | `api()`, uploads, `openEvents()` (server events, api.js:115). |
| `web/src/land.js` | 105 | Where moved cards land on another board. |
| `web/src/ContextMenu.jsx` | 88 | The menu box only. Its items are built in Board.jsx. |
| `web/src/TextReader.jsx` | 85 | Full-screen text/Markdown reader. |
| `web/src/util.js` | 69 | `clamp`, `uid`, `DEFAULT_W`, `COLORS`, `sortBetween`... |
| `web/src/role.js` | 15 | Who is signed in and what they may do. |
| `web/src/stack.js` | 8 | `bornOrder`, `stackOrder` (z-order). |

### Board.jsx, by group

"Tangle" says how much the code knows about zboard itself: the server API, card types, roles.
Low = could move to the core almost as is. High = needs splitting first.

| Group | Where | Size | Tangle | Notes |
| --- | --- | --- | --- | --- |
| State and refs | 110-205 | ~95 | high | 40+ `useState`/`useRef`. `S.current` (168-169) mirrors state so handlers read fresh values without re-binding. |
| Load and live sync | 206-316 | ~110 | high | `load()` (230), `openEvents` handlers (247-278), saved-items list (280-298), view saved to localStorage (308-315). |
| Viewport: pan, zoom, wheel | 317-327, 381-467, 1349-1363 | ~170 | low | `toWorld` (318), `zoomAt` (432), wheel (450-466), `fitAll` (1349). Limits `MIN_S`/`MAX_S` (44-45). Layer redraw after zoom settles (389-410) is a performance trick. |
| Measuring card boxes | 328-380, 2380-2387 | ~65 | low | Height is not stored (`h: null`, 496): every box is read from the DOM by `data-card-id` (331-369) and kept in `rects`. Hit tests and arrows use these boxes. |
| Pinch and touch | 1955-2121 | ~165 | medium | One finger pans, two pinch (2034-2045), hold 280 ms picks up a card (2006-2015), hold 550 ms on empty space opens the add menu (2017-2024), double tap (2080-2087). Knows which card types "open" (2086). |
| Mouse/pen gestures | 1659-1954 | ~295 | high | `onPointerDown` (1660) picks a gesture by DOM target; `beginRef` (1801) runs it: `pan`, `resize`, `arrow`, `box`, `maybe-drag`, `drag`, `tool`. Drop handling (1882-1950) calls server writes directly. |
| Selection and marquee | 1660-1734, 1816-1828, 1344-1347 | ~60 | low | Click, Shift/Ctrl toggle, box select over `rectOf` (1820-1826). Cards in a column are skipped. |
| Drag / move | 1829-1868, 1889-1914 | ~70 | high | Lifts a card out of a column (1836-1839), brings dragged cards on top (1832-1843), drop into a column, onto a board card, or in place. |
| Drop into a board | 1736-1795 | ~60 | medium | Shrinks dragged cards and "sucks" them into a board card. Direct DOM animation. |
| Drop targets / hit testing | 56, 1629-1658, 1918 | ~35 | high | `document.elementsFromPoint` plus `.closest('.card-column')` / `[data-drop-board]`. |
| Resize | 1688-1691, 1825-1828, 1886 | ~10 | low | Width only, min 120. Height follows content. |
| Snapping and guides | none | 0 | - | There is no snapping today. `GRID = 24` (46) is only the dotted background (2762-2773). |
| Arrows | 92-108, 604-651, 2444-2507 | ~180 | medium | Style helpers, create/delete/patch with server calls, SVG layer, arrow bar position. |
| Columns | spread out | 79 mentions | high | `column_id`/`sort` in measure, culling, drag, drop, delete, select. `ColumnBody` in Cards.jsx:662. |
| Z-order | 474-477, 1195-1211, stack.js | ~30 | low | `topZ`, `bringToFront`, `sendToBack`. Cards stay in DOM birth order; CSS `zIndex` does the stacking (stack.js:1-3). |
| Create cards | 479-531, 863-885 | ~75 | high | Optimistic add, then `POST /api/boards/:id/cards`. Default widths `DEFAULT_W` (util.js:12). |
| Paste / drop / files | 724-886, 2146-2312 | ~330 | high | Uploads, previews of PDFs and videos, image URLs, links, text. Window `paste`/`copy`/`cut` (2229-2268), HTML5 drop (2283-2311). |
| Clipboard (cards) | 59-69, 1428-1565 | ~150 | high | Own format `application/x-zboard`, localStorage copy, cut across tabs. |
| Undo | 469-473, 653-662 | ~20 | low | A stack of up to 100 closures. Each write pushes its own reverse. |
| Keyboard shortcuts | 2156-2281 | ~125 | medium | Space pans, Ctrl+Z/A/C/X/V/D, Delete, Enter, +/-/0, Shift+1. Many "who owns this key" guards (2158-2178). |
| Card actions passed to bodies | 887-1147 | ~260 | high | The `actions` object (1014) for note, todo, link, image, video, drawing, colour, board cards. |
| Selection commands | 1148-1343 | ~195 | medium | Duplicate, colour, strip, arrange grid / by label / pack tight / even images. |
| Move to board | 1365-1427 | ~60 | high | Uses `land.js` and the server. |
| Context menu items | 1566-1628 | ~60 | high | `menuItems()` (1582) builds the list from roles and card types. `ContextMenu.jsx` only draws it. |
| Rendering: culling, layers | 2313-2549 | ~235 | medium | Only cards near the screen are drawn past 150 cards (2329-2363). Image size by zoom (2365-2370). `FarSnapshot` below 20% (2372-2378). |
| Action panel (left toolbar) | 2550-2759, 2775-2813 | ~250 | high | The toolbar flips to the selection's actions (2551). Popovers (2624). |
| Overlays in JSX | 2814-3064 | ~250 | medium | Format bar (2908), cover picker, draw layer (2937), context menu (2939), zoom control (2941-2955), saved panel (2965), readers (2989), video player (2997), toast (3011). |

Roles and permissions: `role.js` (15 lines) holds the rules. Board.jsx calls them in 46 places
(`canAdd`, `isMaster`, `owns`, `mayArrange`, `mayPatch`). The server checks again (role.js:2).
Server calls: 18 `api(` calls in Board.jsx, plus `openEvents`.
Direct DOM work: 25 `document.` / `querySelector` / `elementsFromPoint` uses in Board.jsx.

### How the web app is built and installed today

These places all run `npm ci` or the build inside `web/`, with `web/package-lock.json`:

- `Dockerfile:4-9`: copies only `web/package.json`, `web/package-lock.json`, then `web/`.
- `.github/workflows/pages.yml:30-38`: caches on `web/package-lock.json`, runs `npm ci`, `demo/test.mjs`
  and `demo/build.mjs` in `web/`.
- `.github/workflows/zeview-smoke.yml:32`: `cd web && npm run build`.
- `.zeview/helpers/ci-setup.sh:10`, `start.sh:43`, `start.ps1:24-29`: `npm ci` in `web/`.

The server (`server/`) and `e2e/` have their own installs. The repo has **no LICENSE file**.

### Things the plan must keep

- **The DOM contract.** 28 of the e2e files find cards by `data-card-id`, 11 use `data-handle`, 9 use
  `.toolbar`, 7 use `.ctx-menu`, 4 use `.zoom-ctl`. Class names and data attributes stay the same.
- **Fresh state in handlers.** Handlers read `S.current` (168) so they don't re-bind on every move.
- **Performance work.** The GPU layer (381-410), culling (2329-2363), image sizes by zoom, FarSnapshot,
  measuring only dragged cards during a drag (376-379). `e2e/step7.mjs` measures it.
- **Heights come from the DOM.** The core must accept "width given, height measured".

## 2. Target structure

### Packages

```
package.json                 root: { "private": true, "workspaces": ["packages/*", "web"] }
package-lock.json            one lockfile for the workspaces (replaces web/package-lock.json)
packages/
  board-core/                @SCOPE/board-core: TypeScript, no dependencies at all
    src/
      index.ts               the only public entry; exports listed in section 3
      store.ts               element store by id, measured rects
      viewport.ts            toWorld, zoomAt, fit, pinch maths
      geometry.ts            intersects, bounds, edgePoint, cull window
      zorder.ts              stackOrder, bornOrder, toFront/toBack patches (from stack.js)
      pack.ts                packTight, unitsOf (from pack.js)
      undo.ts                undo stack with hooks
      gestures/              mouse, pen and touch machines -> intents
      selection.ts           selection, marquee
      layout.ts              layout config type and check
      board.ts               createBoard(): ties it all together
    test/                    vitest, no browser
  board-react/               @SCOPE/board-react: peer dependency react >= 18
    src/  BoardProvider.tsx  useBoard.ts  Canvas.tsx  useMeasure.ts  Host.tsx  Slot.tsx
  board-vue/                 @SCOPE/board-vue: peer dependency vue >= 3.3
    src/  provide.ts  useBoard.ts  Canvas.vue (or .ts render fn)  useMeasure.ts  Host.ts  Slot.ts
    example/                 tiny Vite + Vue app: notes you can drag, resize, select, pan, pinch
web/                         zboard app, depends on @SCOPE/board-react via the workspace
  src/app/                   zboard-only code: card types, server adapter, roles, uploads, menus
  src/parts/                 zboard's parts: Toolbar, ActionPanel, ContextMenu, ZoomControl...
server/                      unchanged, not a workspace (keeps its own lockfile and Docker stage)
e2e/                         unchanged
```

`@SCOPE` is a placeholder. The owner picks the final scope and names before anything is published.
Until then every package has `"private": true`, so nothing can be published by accident.

### The core's public API

Plain TypeScript. No DOM types in the public API (no `PointerEvent`, no `HTMLElement`), so it also runs
in Node tests and in Vue. The adapter turns DOM events into these plain objects.

```ts
// ---- data ----
export interface BoardElement {
  id: string;
  type: string;            // the core never looks inside; adapters use it to pick a renderer
  x: number; y: number;
  w: number;
  h: number | null;        // null: the host measures it (zboard's cards)
  z: number;
  parent: string | null;   // e.g. a card inside a column; children are skipped by marquee/select all
}
export interface Rect { x: number; y: number; w: number; h: number }
export interface View { x: number; y: number; s: number }   // screen = world * s + (x, y)
export type Patch = Partial<Omit<BoardElement, 'id'>> & { id: string };

// ---- input: plain objects, built by the adapter from DOM events ----
export interface PointerInput {
  pointerId: number;
  pointerType: 'mouse' | 'pen' | 'touch';
  clientX: number; clientY: number;
  button: number;          // -1 on move
  shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean;
  time: number;            // ms
  target?: unknown;        // passed back to host.hitAt untouched (a DOM node in the adapters)
}
export interface WheelInput { clientX: number; clientY: number; deltaX: number; deltaY: number; deltaMode: 0 | 1 | 2; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }

// ---- what the host gives the core ----
export type Hit =
  | { kind: 'element'; id: string }
  | { kind: 'handle'; id: string; handle: 'resize' | 'move' | 'connect' }
  | { kind: 'link'; id: string }          // an arrow in zboard
  | { kind: 'empty' }
  | { kind: 'ui' };                       // buttons, inputs, editors: the core ignores the press

export interface DropTarget { kind: string; id?: string; index?: number; data?: unknown }

export interface BoardHost {
  hitAt(clientX: number, clientY: number, target?: unknown): Hit;
  canvasRect(): Rect;                       // screen box of the board area
  findDropTarget?(clientX: number, clientY: number, dragging: ReadonlySet<string>): DropTarget | null;
  setTimer?(fn: () => void, ms: number): unknown;   // default setTimeout; fake timers in tests
  clearTimer?(handle: unknown): void;
}
export interface BoardPolicy {              // roles live here, in the app
  canMove?(ids: readonly string[]): boolean;
  canResize?(id: string): boolean;
  canConnect?(id: string): boolean;
  canCreate?(type: string): boolean;
}
export interface BoardOptions {
  host: BoardHost;
  policy?: BoardPolicy;
  elements?: readonly BoardElement[];
  view?: View;
  limits?: { minScale: number; maxScale: number; minWidth: number };         // 0.1, 4, 120 today
  timings?: { hold: number; holdEmpty: number; doubleTap: number; dragStart: number; swipe: number }; // 280, 550, 350, 4, 8
  undoLimit?: number;                       // 100
  layout?: LayoutConfig;
}

// ---- state: read with getState(), watch with subscribe() ----
export interface BoardState {
  readonly elements: ReadonlyMap<string, BoardElement>;
  readonly rects: ReadonlyMap<string, Rect>;          // measured, world units
  readonly view: View;
  readonly selection: ReadonlySet<string>;
  readonly selectedLink: string | null;
  readonly marquee: Rect | null;                       // screen units
  readonly dragging: ReadonlySet<string>;
  readonly resizing: string | null;
  readonly held: { id: string; phase: 'hold' | 'pop' } | null;   // touch pick-up look
  readonly dropTarget: DropTarget | null;
  readonly linkPreview: { from: string; x: number; y: number } | null;
  readonly layout: LayoutConfig;
}

// ---- events: what the app turns into writes ----
export interface BoardEvents {
  commit: { kind: 'move' | 'resize' | 'reorder'; patches: Patch[]; before: Patch[]; dropTarget: DropTarget | null };
  connect: { from: string; to: string };
  create: { type: string; at: { x: number; y: number }; dropTarget: DropTarget | null };  // tool dragged or clicked
  open: { id: string };                 // double click / double tap
  edit: { id: string };
  menu: { clientX: number; clientY: number; at: { x: number; y: number }; ids: string[] | null };
  tap: { id: string | null };           // touch tap, for app-side UI such as holding the action bar back
  selectionChange: { ids: ReadonlySet<string> };
  viewChange: { view: View };           // the app may save it (zboard: localStorage)
}

export interface Board {
  getState(): BoardState;
  subscribe(listener: () => void): () => void;                 // any state change
  on<K extends keyof BoardEvents>(type: K, fn: (e: BoardEvents[K]) => void): () => void;

  // input
  pointerDown(e: PointerInput): void;
  pointerMove(e: PointerInput): void;
  pointerUp(e: PointerInput): void;
  pointerCancel(e: PointerInput): void;
  wheel(e: WheelInput): boolean;                               // true: handled, the adapter calls preventDefault
  setSpacePan(on: boolean): void;                              // keys stay in the app; this is the one the core needs
  startTool(type: string, e: PointerInput): void;              // drag a new element in from a toolbar

  // commands
  setElements(list: readonly BoardElement[]): void;            // full replace (load)
  applyPatches(patches: readonly Patch[]): void;               // local or from the server
  removeElements(ids: readonly string[]): void;
  setRects(rects: ReadonlyMap<string, Rect>): void;            // from the adapter's measuring
  setView(view: View): void;
  zoomAt(clientX: number, clientY: number, factor: number): void;
  zoomBy(factor: number): void;                                // around the middle
  fit(ids?: readonly string[], pad?: number): void;
  select(ids: Iterable<string>, mode?: 'replace' | 'add' | 'toggle'): void;
  selectAll(): void;
  clearSelection(): void;
  toFront(ids: readonly string[]): Patch[];                    // returns patches; the app saves them
  toBack(ids: readonly string[]): Patch[];
  toWorld(clientX: number, clientY: number): { x: number; y: number };

  // undo hooks: the app pushes what undoes its own writes
  undo: { push(fn: () => void | Promise<void>): void; undo(): Promise<boolean>; size(): number; clear(): void };

  setLayout(layout: LayoutConfig): void;
  destroy(): void;
}

export function createBoard(options: BoardOptions): Board;

// pure helpers, exported for apps and tests
export { toWorld, zoomAt, fit, pinch } from './viewport';
export { intersects, boundsOf, edgePoint, cullWindow } from './geometry';
export { stackOrder, bornOrder } from './zorder';
export { packTight, unitsOf } from './pack';

// ---- layout config: data only; adapters render it ----
export type SlotName = 'top' | 'sidebar' | 'main' | 'right' | 'bottom' | 'overlays';
export type LayoutConfig = { [K in SlotName]?: readonly string[] };    // part names, in order
export function checkLayout(layout: LayoutConfig, parts: readonly string[]): string[];  // unknown names
```

What the core does **not** have: card types, the server, roles, uploads, clipboard format, keyboard
shortcuts (except Space to pan), menus' contents, arrows' look, columns' rules. Those stay in zboard.

Snapping: there is none today. A later option `snap?(rect: Rect): Rect` can go on `BoardOptions`. It is
a new feature, not part of the extract.

### React adapter (`@SCOPE/board-react`)

About 300-500 lines. It adds:

- `<BoardProvider board={board}>` and `useBoard(selector, isEqual?)`: built on `useSyncExternalStore`
  with a selector, so a part re-renders only when its slice changes (the zoom control only on
  `view.s`). `useBoardEvent(type, fn)` for events.
- `<Canvas renderElement={(el, state) => node} layers={{ below, above }} />`: the `.canvas`, `.world`
  and `.dots` elements. It turns DOM pointer and wheel events into `PointerInput`/`WheelInput`, adds the
  window listeners for a running gesture, and sets the CSS transform from `view`. Class names stay
  zboard's today (configurable `classNames` prop, zboard's as default).
- `useMeasure()`: reads boxes of `[data-card-id]` elements (attribute name is an option) with
  `offsetLeft/Top/Width/Height` and a `ResizeObserver`, then calls `board.setRects()`. During a drag it
  measures only the dragged ones, as Board.jsx:376-379 does today.
- `domHitAt(selectors)`: a ready `host.hitAt` that does what Board.jsx does now with `closest()` and
  `elementsFromPoint`. zboard passes its own selectors.
- `<Host layout parts>` and `<Slot name>`: render the parts named in the layout, from a
  `parts: Record<string, React.ComponentType>` map. `Host` owns the board and the provider.

zboard's web app keeps its hot paths in refs, as now. The adapter never puts gesture data into React
state; it reads `board.getState()` in handlers.

### Vue adapter (`@SCOPE/board-vue`)

About 300-500 lines. Same shape:

- `provideBoard(board)` / `useBoard(selector)`: a `shallowRef` updated from `board.subscribe`, with the
  selector compared before writing, so Vue only triggers on real changes. `useBoardEvent`.
- `<BoardCanvas>`: the same markup, with a scoped slot `#element="{ el, state }"` instead of
  `renderElement`.
- `useMeasure()`: the same ResizeObserver logic, in `onMounted`/`onBeforeUnmount`.
- `<BoardHost :layout :parts>` and `<BoardSlot name>`.

The two adapters share no code at first. The DOM helpers (event to `PointerInput`, measuring,
`domHitAt`) are about 150 lines; if they drift, they can move to a fourth package `@SCOPE/board-dom`
later. Not now: one more package costs more than 150 copied lines.

### zboard on top

```js
// web/src/app/BoardScreen.jsx (what Board.jsx becomes)
const board = useMemo(() => createBoard({ host: { hitAt: domHitAt(ZB_SELECTORS), canvasRect, findDropTarget }, policy: zbPolicy }), []);
useBoardEvent('commit', ({ patches, before, dropTarget }) => saveMove(patches, before, dropTarget)); // server, columns, boards
useBoardEvent('connect', ({ from, to }) => createArrow(from, to));
...
<Host board={board} layout={layout} parts={parts} />
```

```js
// web/src/app/layout.js: the default reproduces today's screen exactly
export const layout = {
  top:      ['back', 'logo', 'crumbs', 'search', 'saved', 'history', 'menu'],
  sidebar:  ['toolbar'],          // flips to the action panel when something is selected, as today
  main:     ['board'],
  right:    [],
  bottom:   ['zoom'],
  overlays: ['contextMenu', 'formatBar', 'arrowBar', 'coverPicker', 'moveTo', 'readers', 'toast'],
};
```

Customizing: another `layout`, or another entry in `parts` (`{ ...layout, bottom: [], right: ['zoom'] }`,
`parts.zoom = MyZoom`). No plugin system. Phone layout stays in CSS: the sidebar already moves to the
bottom under 700 px (`e2e/step3.mjs`, "toolbar sits at the bottom under 700 px").

Card types are a plain map in `web/src/app/types/`, built from `BODIES` (Cards.jsx:792). The core never
sees it; `renderElement` looks it up.

## 3. Packaging

- **Workspaces.** A root `package.json` with `"workspaces": ["packages/*", "web"]` and one root
  lockfile. `server/` and `e2e/` stay outside, so the server's Docker stage is unchanged.
- **How web uses the packages.** Each package's `exports` has a `"source"` condition pointing at
  `src/index.ts`, and `web/vite.config.js` adds `resolve.conditions: ['source']`. Vite compiles the
  TypeScript itself, so **zboard's dev server, Docker build and demo build need no package build step**.
  The library build is only for publishing.
- **Library build.** `tsup` per package: ESM only, `.d.ts`, `sideEffects: false`, React/Vue as peer
  dependencies and external. Vite library mode would also work; tsup is less config for `.d.ts`.
  The Vue package builds `.vue` files with Vite library mode plus `vue-tsc` for types if it uses SFCs;
  using render functions in `.ts` avoids that, and the plan prefers that for a package this small.
- **Type checks.** `tsc --noEmit -p packages/*` in `npm test`. `strict: true`.
- **Unit tests.** `vitest` for the three packages (TypeScript out of the box, fake timers for the touch
  timings). The core tests run in Node with no DOM. Adapter tests use `happy-dom` only for the event
  translation and slots; the real browser behaviour stays covered by zboard's e2e steps.
- **Public API, small and written down.** Only `src/index.ts` is exported (`exports` has no deep paths).
  A test lists the export names and fails when one is added or removed by accident. `docs/` in each
  package: one README with the API from section 2 and one example.
- **Versioning.** `0.x` while inside zboard, all three packages on the same version, `private: true`.
  Add **changesets** (fixed mode, one version for all three) in the repo split step, when there is
  something to publish. Before 1.0 a minor bump may break the API; say so in the README.
- **License.** The repo has no LICENSE file today. Question for the owner, see section 5.
- **Vue example.** `packages/board-vue/example`: a Vite app with a few notes you can drag, resize,
  select with a box, pan, zoom and pinch, and a zoom control placed by the layout config. One Playwright
  script (`e2e/step49-vue-example.mjs`) drives it the way step2/step3 drive zboard, so Vue is checked on
  every PR that touches the core.
- **Repo split, later.** `git filter-repo` on a fresh clone with `--path packages/ --path package.json
  --path package-lock.json` (and the root config files the packages need), then push to the new repo.
  Not `git subtree split`: it handles one folder at a time, and there are three packages plus root
  files. History from before the move (for example `web/src/pack.js`) stays in zboard; add
  `--path web/src/pack.js --path web/src/stack.js` if the owner wants that too. After the split zboard
  depends on the published packages by version, or on a git tag until the first publish.
- **Publishing** is done later by the owner with their own npm account. No npm token is needed or asked
  for in any step here.

## 4. Order of PRs

Rules for every step:

- zboard looks and acts the same after each PR. Same class names, same data attributes, same timings.
- One move per PR. No behaviour change mixed in.
- Checks: `npm test` (unit tests and type checks), `npm run build -w web`, `node web/demo/test.mjs`, and
  the listed e2e steps, each on a fresh throwaway server (`.zeview/helpers/zv-app.sh`). The full e2e list
  on steps marked **high**, and on step 1.
- `step4` and `step7` need Windows or the stress script; `step8.sh` needs `~/zboard`. Where they can't
  run, the PR says so.

Most e2e steps touch Board.jsx in some way. "Protects" names the ones that check that step's code most
directly.

| # | What changes | Size | Risk | Protects (e2e) | New unit tests (no browser) |
| --- | --- | --- | --- | --- | --- |
| 1 | **Workspace.** Root `package.json` + lockfile, `web/` becomes a workspace, `web/package-lock.json` goes. Dockerfile stage 1, `pages.yml`, `ci-setup.sh`, `start.sh`, `start.ps1` install at the root. No app code. | ~60 + lockfile | medium | all (build only); step27-demo; the Docker image check in `image.yml` | `web/test/pack.mjs` still runs |
| 2 | **Core skeleton.** `packages/board-core` with tsconfig, tsup, vitest; `createBoard` with store, `subscribe`, `on`, `undo`. web does not use it yet. | ~300 | low | - | store, subscribe, events, undo limit 100, export list |
| 3 | **Pure parts into the core:** `pack.js`, `stack.js` → `pack.ts`, `zorder.ts`; web imports them from the core. `web/test/pack.mjs` becomes a vitest test. | ~300 moved | low | step17, step35, step44 | pack (ported), stackOrder ties, toFront/toBack patches |
| 4 | `geometry.ts`: `edgePoint` (100-108), box hit (1820-1826), bounds, cull window (2334-2343). Board.jsx calls them. | ~120 | low | step2 (arrows, fit), step5, step7 | edgePoint on each side; cull key stable across small pans |
| 5 | `viewport.ts`: `toWorld`, `zoomAt`, `fit`, pinch (318-322, 432-441, 1349-1363, 2034-2045). | ~100 | low | step2 (+, 0, fit, Shift+1), step3 (pinch), step7 | zoom keeps the point under the cursor; limits 0.1-4; fit pads 60, never past 1 |
| 6 | Undo: Board.jsx's stack (469-473, 653-662) becomes `board.undo`. | ~30 | low | step2 (undo), step12, step17 | (from step 2) |
| 7 | **Mouse and pen gesture machine** in the core (from 1660-1954), with fake-event tests. Not wired yet. | ~400 | low (unused) | - | click selects, Shift toggles, 3 px no drag / 4 px drag, right-drag pans, right-click menu, marquee, resize min 120, connect |
| 8 | **Touch machine** in the core (from 1955-2121), fake timers. Not wired yet. | ~250 | low (unused) | - | hold 280 ms lifts, swipe > 8 px pans, second finger pinches, pinch back to pan, 550 ms on empty opens menu, double tap 350 ms |
| 9 | **board-react skeleton:** `BoardProvider`, `useBoard(selector)`, `useBoardEvent`, `useMeasure`, `domHitAt`. web creates a board and feeds it elements and rects; Board.jsx still runs everything. | ~350 | medium | step7, step35, step44, step40 | adapter: selector only re-renders on change (happy-dom) |
| 10 | Viewport through the core: wheel, pan, zoom state, `viewChange` saved to localStorage; the layer redraw trick (381-410) stays in the adapter. | ~200 | medium | step2, step3, step7 (fps numbers before/after in the PR) | - |
| 11 | **Mouse/pen wired:** `onPointerDown`/`beginRef` replaced by the core's machine; Board.jsx turns `commit`/`connect`/`create`/`menu` into today's writes. | ~350 | **high** | step2, step5, step11, step13, step17, step35, step44, step46 | - |
| 12 | **Touch wired.** Then a test on a real phone before merge. | ~200 | **high** | step3, step18, step23, step24, step25, step28 | - |
| 13 | Selection and marquee from the core (`select`, `selectAll`, `selectionChange`). | ~80 | medium | step2 (Ctrl+A), step5, step13 | - |
| 14 | Drag and drop with `findDropTarget`: columns and board cards stay in zboard's callback and `commit` handler (1629-1658, 1882-1914). | ~200 | **high** | step2 (column, board tile), step3, step46 | - |
| 15 | `<Canvas>` from board-react replaces the canvas markup (2762-2773, 2856-2907). | ~150 | medium | step2, step3, step7, step22 | - |
| 16 | Card types: Cards.jsx bodies into `web/src/app/types/`, map replaces `BODIES` (792). | ~880 moved | medium (big, no logic) | step10, 11, 14, 29, 33, 38, 40, 41, 47, 48 | each type has a body and the width in `DEFAULT_W` |
| 17 | `web/src/app/serverAdapter.js`: the 18 `api(` calls and `openEvents` in one place. | ~200 | medium | step2 (second browser), step5 (cross tab), step27-demo, step43, step45 | fake `api`: method and path per call |
| 18 | **Layout:** `checkLayout` in the core, `<Host>`/`<Slot>` in board-react; App.jsx's shell (152-241) and `board-wrap` (2775) go into slots. Markup unchanged. | ~250 | medium | step3, step18, step19, step26, step46-pin-topbar | unknown part names are reported |
| 19-26 | **Parts**, one PR each: ZoomControl, Toast, ContextMenu (+ `app/menus.js` from 1582), FormatBar, ArrowBar, Toolbar + ActionPanel, SavedPanel, top bar buttons. | 50-300 each | low-medium | zoom: step2, step3; menu: step5, step35, step43, step45, step46, step47; toolbar: step13, step18; saved: step6, step16, step23; top bar: step19, step26, step46-pin-topbar | `menus` items per role and card type |
| 27 | Clipboard, paste and drop into `web/src/app/clipboard.js` (59-69, 1428-1565, 2229-2311). | ~250 | medium | step5, step15, step30 | format round trip, paste offsets |
| 28 | **board-vue** adapter. | ~400 | low for zboard | - | happy-dom: shallowRef updates, slot renders |
| 29 | **Vue example app** + `e2e/step49-vue-example.mjs`. | ~300 | low for zboard | step49 | - |
| 30 | Package READMEs, API docs, changesets config, `private` stays true. | docs | none | - | export list test |
| 31 | **Repo split** (needs the owner): filter-repo, new repo, zboard depends on the packages by version. | outside | medium | all | - |

After step 27 Board.jsx should be the wiring only, roughly 600-900 lines from 3,064.

### What this costs compared with the first plan

- First plan: 19 PRs, JS only, no packages. This plan: about 31 PRs.
- **New work:** the workspace move (step 1, touches 6 install/build places), the core skeleton and
  tooling (step 2), the gesture machines built and tested on their own before they are wired in (steps 7-8, then 11-12), the
  React adapter as its own package (step 9), the Vue adapter and example (28-29), docs and release setup
  (30), and the split (31).
- **Per step:** TypeScript types on every moved piece, and a stricter line between core and app (no
  `role.js`, no card types, no DOM in the core). This makes each Board.jsx step a bit larger.
- **Rough estimate:** 1.5 to 2 times the first plan's work. The zboard-side steps (gestures, drag,
  parts) keep about the same size and risk; most of the extra is new code (adapters, example, tooling)
  that zboard's users never see.
- **What it buys:** a core tested without a browser, a second framework that keeps the core honest, and
  packages that can leave the repo without a rewrite.

## 5. Risks and open questions

1. **TypeScript in the demo and the Docker image.** With the `"source"` export condition, Vite compiles
   the packages' `.ts` during the normal web build, so the Docker stage and `demo/build.mjs` only need
   the workspace install, not a separate `tsc`/`tsup` run. Risk: step 1 changes six install places at
   once (Dockerfile, pages.yml, ci-setup.sh, start.sh, start.ps1, zeview-smoke). Recommendation: do
   step 1 alone, check the Docker image build in `image.yml` and the Pages build on the PR, and keep
   `npm run build` working from inside `web/` (`npm ci` at the root covers it).
2. **Bundle size.** Today the main chunk is 391 kB (130.6 kB gzip) from `vite build` on this commit.
   The core has no dependencies; expected size under 15 kB gzip. Recommendation: put the main chunk size
   in every PR from step 9 on; fail review if it grows more than 5 kB gzip without reason.
3. **Keeping React performance.** Today hot state lives in refs (`S.current`, `gesture`, `touchG`) and
   pointer moves touch only what they must. Risks: a store that copies all elements on every move, or
   parts that subscribe to the whole state. Recommendation: the core changes only the moved elements'
   objects and keeps the Map otherwise shared; `useBoard(selector)` everywhere; gesture details stay
   inside the core and are not in `BoardState`; `step7` fps and open time in each PR from step 10 on.
4. **Touch and pinch regressions.** Tuned timings and handoffs (2047-2058, 2066-2073). The core makes
   them testable with fake timers (step 8) before they are wired (step 12). A real phone test is still
   needed: Playwright touch emulation does not catch everything.
5. **API stability before 1.0.** zboard is the only user, so the API will change as Board.jsx moves.
   Recommendation: stay `0.x`, keep `private: true` until the split, keep the export-list test, and
   write down every break in a changeset once changesets is added. Call it 1.0 only after the Vue
   example and zboard both run on it without core changes for a while.
6. **What stays in zboard:** card types and their bodies, the server adapter and live sync
   (`openEvents`), roles (`role.js` behind `BoardPolicy`), uploads (`uploads.js`, `api.js`), clipboard
   format, keyboard shortcuts, menus' contents, arrows' look and data, columns' rules, `land.js`
   (it knows card types and lays out text in the DOM, land.js:4-8, 51-66), FarSnapshot, readers, Draw.
7. **DOM hit testing** stays in the host (`hitAt`, `findDropTarget`), as before. The core only gets the
   answer, so handles outside a card, iframes and the selection frame keep working.
8. **CSS.** `styles.css` (4,899 lines) is not split during the extract. The adapters ship no CSS; they
   take class names. A small optional `board.css` for the Vue example lives in the example.
9. **License (owner decides).** The repo has no LICENSE file, so today nobody else may legally reuse the
   code. For a published package: MIT is the common choice for small UI libraries and the simplest;
   Apache-2.0 adds a patent grant. Recommendation: MIT for the packages. Whether zboard itself gets a
   license is a separate choice.
10. **Package names (owner decides).** Placeholders `@SCOPE/board-core`, `@SCOPE/board-react`,
    `@SCOPE/board-vue`. Check the name is free on npm before the split. Renaming inside the workspace is
    a find-and-replace.
11. **Columns.** The most tangled feature (79 mentions). They stay entirely in zboard. The core knows
    `parent` only to skip children in marquee and select all.
12. **One branch or many PRs?** Recommendation: each step is its own small PR from its own branch off
    `main`, merged in order; this branch holds the plan. Owner to decide.

## 6. What I did not check

- I did not run any e2e step. I only read them (their first comment lines and check names).
- I ran `node web/test/pack.mjs` (FAILS=0) and `npm run build` in `web/` (builds) for the first version
  of this plan. Nothing was installed or tried for TypeScript, tsup, vitest, Vue or workspaces.
- I did not try the `"source"` export condition with this repo's Vite 8. It is a documented Vite option,
  but step 1-3 must prove it, including in `demo/build.mjs`, which calls Vite's `build()` itself.
- I did not check how `npm ci` at the root behaves with Docker layer caching, or the size of the new
  lockfile.
- I did not read every line of Board.jsx. I read the parts listed in section 1, and only the first lines
  of `Draw.jsx`, `FarSnapshot.jsx`, `SavedPanel.jsx`, `PdfReader.jsx`, `TextReader.jsx`, `Menu.jsx`.
- I did not measure performance. The step7 numbers named here are what the test checks, not results.
- I did not check the Chrome extension (`extension/`) or the CLI (`cli/`). They talk to the server, not
  to the board UI.
- The sizes in section 4 are estimates from line ranges, not from a trial move. The interfaces in
  section 2 are a design, not compiled code.
- I did not check whether the package names are free on npm.
