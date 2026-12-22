# Engine extract: plan

Status: plan only. No app code is changed by this PR.

Goal, in the owner's words: separate the code logic from the engine part. The engine does drag and drop
and creating elements. The app is put together from parts: Host, Sidebar, Board (the main area), Top bar,
Right bar, Bottom bar. Today's pieces, like the right-click menu and the zoom control, become separate
components that can be placed or swapped.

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
Low = could move to an engine almost as is. High = needs splitting first.

| Group | Where | Size | Tangle | Notes |
| --- | --- | --- | --- | --- |
| State and refs | 110-205 | ~95 | high | 40+ `useState`/`useRef`. `S.current` (168-169) mirrors state so handlers read fresh values without re-binding. |
| Load and live sync | 206-316 | ~110 | high | `load()` (230), `openEvents` handlers (247-278), saved-items list (280-298), view saved to localStorage (308-315). |
| Viewport: pan, zoom, wheel | 317-327, 381-467, 1349-1363 | ~170 | low | `toWorld` (318), `zoomAt` (432), wheel (450-466), `fitAll` (1349). Limits `MIN_S`/`MAX_S` (44-45). Layer redraw after zoom settles (389-410) is a performance trick. |
| Measuring card boxes | 328-380, 2380-2387 | ~65 | low | Height is not stored (`h: null`, 496): every box is read from the DOM by `data-card-id` (331-369) and kept in `rects`. Hit tests and arrows use these boxes. |
| Pinch and touch | 1955-2121 | ~165 | medium | One finger pans, two pinch (2034-2045), hold 280 ms picks up a card (2006-2015), hold 550 ms on empty space opens the add menu (2019-2024), double tap (2080-2087). Knows which card types "open" (2086). |
| Mouse/pen gestures | 1659-1954 | ~295 | high | `onPointerDown` (1660) picks a gesture by DOM target; `beginRef` (1801) runs it: `pan`, `resize`, `arrow`, `box`, `maybe-drag`, `drag`, `tool`. Drop handling (1882-1950) calls server writes directly. |
| Selection and marquee | 1660-1734, 1816-1828, 1344-1347 | ~60 | low | Click, Shift/Ctrl toggle, box select over `rectOf` (1820-1826). Cards in a column are skipped. |
| Drag / move | 1829-1868, 1889-1914 | ~70 | high | Lifts a card out of a column (1836-1839), brings dragged cards on top (1832-1843), drop into a column, onto a board card, or in place. |
| Drop into a board | 1736-1795 | ~60 | medium | Shrinks dragged cards and "sucks" them into a board card. Direct DOM animation. |
| Drop targets / hit testing | 56, 1629-1658, 1918 | ~35 | high | `document.elementsFromPoint` plus `.closest('.card-column')` / `[data-drop-board]`. |
| Resize | 1688-1691, 1825-1828, 1886 | ~10 | low | Width only, min 120. Height follows content. |
| Snapping and guides | none | 0 | - | There is no snapping today. `GRID = 24` (46) is only the dotted background (2762-2773). |
| Arrows | 92-108, 604-651, 2444-2507 | ~180 | medium | Style helpers, create/delete/patch with server calls, SVG layer, arrow bar position. |
| Columns | spread out | ~79 mentions | high | `column_id`/`sort` in measure, culling, drag, drop, delete, select. `ColumnBody` in Cards.jsx:662. |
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

### Things the plan must keep

- **The DOM contract.** 28 of the e2e files find cards by `data-card-id`, 11 use `data-handle`, 9 use
  `.toolbar`, 7 use `.ctx-menu`, 4 use `.zoom-ctl`. Class names and data attributes stay the same.
- **Fresh state in handlers.** Handlers read `S.current` (168) so they don't re-bind on every move.
  The engine must keep this trick, or pointer moves will re-render everything.
- **Performance work.** The GPU layer (381-410), culling (2329-2363), image sizes by zoom, FarSnapshot,
  measuring only dragged cards during a drag (376-379). `e2e/step7.mjs` measures it.
- **Heights come from the DOM.** An engine that wants `h` on every element would be wrong for zboard.
  The engine must accept "width given, height measured".

## 2. Target structure

### Layers

1. **Engine** (`web/src/engine/`). Knows boxes, a view and pointers. Knows nothing of cards, the
   server or roles. No `api`, no `role.js`, no card type names.
2. **App** (`web/src/app/`). Zboard's card types, the server adapter, roles, clipboard format, uploads,
   arrange commands, menus' contents.
3. **Layout** (`web/src/layout/`). Host and slots. Places parts on screen.
4. **Parts** (`web/src/parts/`). Today's pieces as separate components: toolbar, action panel, context
   menu, zoom control, format bar, arrow bar, toast, saved panel, search, history, menu.

### Folders

```
web/src/
  engine/
    geometry.js     rects, intersects, edgePoint, bounds, cull window      (pure)
    viewport.js     toWorld, zoomAt, fit, pinch maths                      (pure)
    zorder.js       stackOrder, bornOrder, toFront/toBack patches          (pure, from stack.js)
    pack.js         packTight, unitsOf                                     (pure, moved as is)
    undo.js         createUndo(limit)                                      (pure)
    gestures.js     mouse + touch gesture machine -> intents               (no React, no DOM reads)
    useViewport.js  view state, wheel, layer redraw after zoom
    useMeasure.js   DOM boxes by [data-card-id], ResizeObserver
    useSelection.js selection set, marquee
    Canvas.jsx      the .canvas/.world/.dots elements, wires gestures
    engine.css      .canvas, .world, .dots, .box-select, .sel-frame (later)
  app/
    types/          one file per card type: note.jsx, todo.jsx, image.jsx ... (from Cards.jsx)
    types/index.js  the type registry
    serverAdapter.js  load, subscribe, create, patch, remove, restore (wraps api.js)
    commands.js     duplicate, colour, arrange..., move to board (uses land.js)
    clipboard.js    copy/cut/paste format (Board.jsx:59-69, 1428-1565)
    menus.js        context menu items (from Board.jsx:1582)
    land.js         stays app: it knows card types and lays out text in the DOM
    BoardScreen.jsx what Board.jsx becomes: engine + app wiring
  layout/
    Host.jsx        owns the engine, the adapter, the board context
    slots.jsx       TopBar, Sidebar, Main, RightBar, BottomBar, Overlays
    layout.js       the default layout config
  parts/
    Toolbar.jsx  ActionPanel.jsx  ContextMenu.jsx  ZoomControl.jsx  FormatBar.jsx
    ArrowBar.jsx  Toast.jsx  SavedPanel.jsx  Breadcrumbs.jsx  SearchButton.jsx ...
```

The rest (`api.js`, `uploads.js`, readers, `Draw.jsx`, `Menu.jsx`) stays where it is until a step needs
to move it. Moving files only to tidy is not worth the review cost.

### Engine interfaces (JSDoc; the repo stays plain JS)

```js
/** A box on the board. h may be null: then the DOM decides and useMeasure reads it. */
/** @typedef {{ id: string, x: number, y: number, w: number, h?: number|null, z: number, parent?: string|null }} El */
/** @typedef {{ x: number, y: number, s: number }} View   // screen = world * s + (x, y) */
/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */

// engine/viewport.js (pure)
toWorld(view, canvasRect, clientX, clientY) -> {x, y}
zoomAt(view, px, py, factor, { min, max }) -> View
fit(rects, { w, h }, { pad, min, max }) -> View
pinch(v0, m0, d0, m, d, canvasRect, limits) -> View

// engine/geometry.js (pure)
intersects(a, b) -> boolean
boundsOf(rects) -> Rect | null
edgePoint(rect, tx, ty) -> {x, y}
cullWindow(view, size, { tile }) -> { key, x0, y0, x1, y1 } | 'all'

// engine/undo.js
createUndo(limit = 100) -> { push(fn), pop() -> fn|undefined, clear() }

// engine/gestures.js: the input is pointer events plus a hit test the caller gives.
/** @typedef {{ kind: 'element'|'handle'|'link'|'empty'|'ui', id?: string, handle?: string }} Hit */
createGestures({
  hitAt: (clientX, clientY, target) => Hit,   // DOM lookup stays in the caller
  getView: () => View,
  canMove: (ids) => boolean,                  // roles live in the app
  isTouch: (e) => boolean,
  timings: { hold: 280, holdEmpty: 550, doubleTap: 350, dragStart: 4 },
  emit: (intent) => void,
}) -> { down(e), move(e), up(e), cancel(e) }

/** Intents, the only output. The app decides what each one does. */
// { type: 'pan', view }            { type: 'select', ids, additive }
// { type: 'box', rect, ids }       { type: 'dragStart', ids }   { type: 'dragMove', dx, dy, clientX, clientY }
// { type: 'dragEnd', ids, dx, dy, clientX, clientY }
// { type: 'resize', id, w, done } { type: 'connect', from, clientX, clientY, done }
// { type: 'menu', clientX, clientY, ids }  { type: 'open', id }  { type: 'edit', id }
// { type: 'hold', id, phase: 'hold'|'pop'|null }

// engine/Canvas.jsx
<Canvas
  engine={engine}                         // from useBoardEngine()
  elements={topElements}                  // already culled
  renderElement={(el, state) => node}     // state: { selected, editing, dragging, live, lowRes }
  layers={{ below, above }}               // arrows, selection frames, FarSnapshot, uploads
  onDrop={(e, at) => ...}                 // HTML5 drop and paste go to the app
/>

// engine/useBoardEngine.js: glue of the hooks above
useBoardEngine({ boardKey, initialView, onViewChange, canMove, findDropTarget, onIntent })
  -> { view, setView, zoomAt, zoomCenter, fit, toWorld, rects, rectOf, measure,
       sel, setSel, box, dragIds, bind /* props for the canvas element */ }
```

Element types plug in through a plain map, which is what `BODIES` in Cards.jsx:792 already is:

```js
// app/types/index.js
export const TYPES = {
  note:  { Body: NoteBody,  defaultW: 240, opens: false },
  image: { Body: ImageBody, defaultW: 240, opens: true },
  // ... todo, link, board, column, drawing, color, file
};
```

`renderElement` looks up `TYPES[el.type].Body`. The engine never reads `TYPES`.

The app talks to data through one adapter, so a different backend is one object:

```js
/** app/serverAdapter.js */
{
  load(boardId) -> Promise<{ cards, arrows, files, board, breadcrumbs }>,
  subscribe(boardId, handlers) -> unsubscribe,      // today: openEvents (api.js:115)
  createCards(boardId, list), patchCards(patches), deleteCards(ids) -> { snapshot }, restore(snapshot),
  createArrow(boardId, a), patchArrow(id, patch), deleteArrow(id),
}
```

The online demo needs no second adapter. It already swaps the server for a service worker that runs the
real `server/src/db.js` in the browser (web/demo/build.mjs:1-3), so the same HTTP calls work.

### Layout and parts

`Host` owns the engine, the adapter and a React context. Slots are plain components that render the
parts listed for them. Parts read what they need with `useBoard()`.

```js
// layout/layout.js: the default reproduces today's screen exactly
export const layout = {
  top:      ['back', 'logo', 'crumbs', 'search', 'saved', 'history', 'menu'],
  sidebar:  ['toolbar'],          // flips to the action panel when something is selected, as today
  main:     'board',
  right:    [],
  bottom:   ['zoom'],
  overlays: ['contextMenu', 'formatBar', 'arrowBar', 'coverPicker', 'moveTo', 'readers', 'toast'],
};

// parts are looked up by name
export const parts = { zoom: ZoomControl, contextMenu: ContextMenu, toolbar: Toolbar, ... };

// main.jsx
<Host adapter={serverAdapter} layout={layout} parts={parts} />
```

Customizing means passing another `layout` or another entry in `parts`, for example
`{ ...layout, bottom: [], right: ['zoom'] }`, or `parts.zoom = MyZoom`. No plugin system, no loading
by URL, no events bus. Phone layout stays in CSS as today: the sidebar already moves to the bottom
under 700 px (checked by `e2e/step3.mjs`, "toolbar sits at the bottom under 700 px").

What each part gets from `useBoard()`:

- ZoomControl: `view.s`, `zoomCenter`, `fit` (today Board.jsx:2941-2955).
- ContextMenu: `menu` state, `items` from `app/menus.js`, `close` (today 1566-1628, 2939).
- Toolbar / ActionPanel: tools, `startTool`, selection, commands (today 2550-2813).
- FormatBar: `selBox`, editing note (today 2908-2929).
- ArrowBar: selected arrow, its screen place, `patchArrow`, `deleteArrow` (today 2493-2507).
- Toast: `notify` queue (today 199-204, 3011).

## 3. Order of PRs

Rules for every step:

- Zboard looks and acts the same after each PR. Same class names, same data attributes, same timings.
- One move per PR. No behaviour change mixed in.
- Checks: `cd web && npm run build`, the unit tests, and the listed e2e steps, each on a fresh
  throwaway server (`.zeview/helpers/zv-app.sh`). The full e2e list on steps marked "high".
- `step4` and `step7` need Windows or the stress script; `step8.sh` needs `~/zboard`. Where they can't
  run, the PR says so.

Most e2e steps touch Board.jsx in some way. The "protects" column names the ones that check that step's
code most directly.

| # | What moves | Size | Risk | Protects (e2e) | New unit tests (node, no browser) |
| --- | --- | --- | --- | --- | --- |
| 1 | A test runner: `web/test/run.mjs` runs every `web/test/*.mjs`; `npm test` in web/package.json. Same PASS/FAIL style as `pack.mjs`. | ~30 | none | - | runs `pack.mjs` |
| 2 | `pack.js` and `stack.js` into `engine/` (move, re-export from the old path for one release, then drop). | ~10 changed | very low | step17, step35, step44 | `zorder.mjs`: stackOrder ties, bornOrder |
| 3 | `engine/geometry.js`: `edgePoint` (100-108), box hit (1820-1826), bounds (from `fitAll`, `selBox`), cull window (2334-2343). Board.jsx calls them. | ~120 | low | step2 (arrows, fit), step5, step7 (culling) | `geometry.mjs`: edgePoint on each side, cull keys stable across small pans |
| 4 | `engine/viewport.js`: `toWorld`, `zoomAt`, `fit`, pinch maths (318-322, 432-441, 1349-1363, 2034-2045). | ~100 | low | step2 (+, 0, fit, Shift+1), step3 (pinch in/out), step7 | `viewport.mjs`: zoom keeps the point under the cursor, limits 0.1-4, fit pads 60 and never zooms past 1 |
| 5 | `engine/undo.js`: the stack (469-473, 653-662). Board keeps what it pushes. | ~30 | low | step2 (undo checks), step12, step17 | `undo.mjs`: limit 100 drops oldest, empty pop |
| 6 | `engine/zorder.js` gains `toFront(ids, all)` / `toBack` patch makers (1195-1211, 474-477). | ~40 | low | step2 ("dragged note comes to the front"), step35 | front/back patches, ties, column cards skipped |
| 7 | `engine/useMeasure.js`: `measure`, `rectOf`, ResizeObserver (328-380, 2380-2387). Selector stays `[data-card-id]`. | ~90 | medium | step7, step35, step44, step40 | none (DOM); covered by e2e |
| 8 | `engine/useViewport.js`: view state, wheel, localStorage via a callback, layer redraw after zoom (122, 308-315, 381-467). | ~150 | medium | step2, step3, step7 (fps numbers before/after in the PR) | none new; maths covered in 4 |
| 9 | `engine/gestures.js` for mouse and pen: the gesture machine from 1660-1954, with `hitAt` and intents. Board.jsx turns intents into today's writes. | ~300 | **high** | step2, step5 (right-drag pans, menu), step11, step13, step17, step35, step44, step46 | `gestures.mjs`: fake events + fake `hitAt`: click selects, Shift toggles, 3 px is no drag, 4 px is, right-drag pans, right-click opens menu, box selects |
| 10 | Touch into the same machine (1955-2121). | ~170 | **high** | step3, step18, step23, step24, step25, step28 | `gestures-touch.mjs`: hold 280 ms lifts, swipe > 8 px pans, second finger pinches, 550 ms on empty opens menu, double tap within 350 ms opens |
| 11 | `engine/useSelection.js`: selection set, marquee, select all (123, 1344-1347). | ~60 | medium | step2 (Ctrl+A), step5 (three cards selected), step13 | marquee picks only boxes it touches, skips children |
| 12 | Drag and drop with `findDropTarget` from the app (1629-1658, 1829-1868, 1882-1914). Column and board-card logic stay in the app. | ~150 | **high** | step2 (into column, onto board tile), step3 (long-press into column), step46 | drag deltas at zoom 0.5/2, drop result per target kind |
| 13 | `engine/Canvas.jsx`: the `.canvas`, `.world`, `.dots` markup and its handlers (2762-2773, 2856-2907). | ~150 | medium | step2, step3, step7, step22 | none (DOM) |
| 14 | Card types: Cards.jsx bodies into `app/types/*.jsx`, the registry replaces `BODIES` (792). `CardView` and `SelectionFrame` stay together. | ~880 moved | medium (big diff, no logic change) | step10, step11, step14, step29, step33, step38, step40, step41, step47, step48 | registry: every type has `Body` and `defaultW` equal to `DEFAULT_W` |
| 15 | `app/serverAdapter.js`: all 18 `api(` calls and `openEvents` behind the adapter. | ~200 | medium | step2 (move seen in a second browser), step5 (cross tab), step27-demo, step43, step45 | adapter with a fake `api`: right method and path per call |
| 16 | `layout/Host.jsx` + slots. App.jsx's shell (152-241) and Board's `board-wrap` (2775) move into slots; markup and classes unchanged. | ~250 | medium | step3, step18, step19, step26, step46-pin-topbar | layout config: unknown part name throws a clear error |
| 17 | Parts, one PR each, simplest first: ZoomControl, Toast, ContextMenu (+ `app/menus.js`), FormatBar, ArrowBar, Toolbar + ActionPanel, SavedPanel, top bar buttons. | 50-300 each | low to medium | per part: zoom step2/step3; context menu step5, step35, step43, step45, step46, step47; toolbar step13, step18; saved panel step6, step16, step23; top bar step19, step26, step46-pin-topbar | `menus.mjs`: items per role and card type (today's `menuItems` rules) |
| 18 | Clipboard, paste and drop into `app/clipboard.js` (59-69, 1428-1565, 2229-2311). | ~250 | medium | step5, step15, step30 | clipboard format round trip, paste offsets |
| 19 | Docs: `docs/engine.md` with the API and one worked example of a custom layout. | docs | none | - | - |

After step 18 Board.jsx should be the wiring only: roughly 600-900 lines, from 3,064.

Snapping and guides: there are none today. The drag intent can later go through an optional
`snap(rect) -> rect` the app passes in. That is a new feature, in its own PR after the extract, not part
of it.

## 4. Risks and open questions

1. **Touch and pinch regressions.** The touch code has tuned timings (280, 550, 350 ms; 8 px) and
   handoffs between pinch and pan (2047-2058, 2066-2073). Recommendation: keep every number as a named constant
   in one place, move touch in its own PR (step 10), add the fake-event tests first, and test on a real
   phone before merge. Playwright touch emulation (step3, step18) does not catch everything.
2. **Performance with 300+ cards.** Today handlers read `S.current` and pointer moves only touch what
   they must. A context that re-renders every part on each pointer move would be slow. Recommendation:
   hot state (gesture, pointer) stays in refs; `view` and `sel` go in their own small contexts; parts
   use only what they need. Put `step7` fps and open time in each PR from step 7 on, before and after.
3. **CSS split.** `styles.css` is 4,899 lines and the order of rules matters. Recommendation: do not
   split it during the extract. At the end, move only clearly engine rules (`.canvas`, `.world`,
   `.dots`, `.box-select`, `.sel-frame`, handles) to `engine/engine.css`, imported first from `main.jsx`.
   Keep every class name.
4. **Demo build (`web/demo`).** It builds the same app with a flag and a service-worker server. It should
   keep working with no change, since the adapter still makes the same HTTP calls. `node demo/test.mjs`
   and `e2e/step27-demo.mjs` check it on every PR from step 15 on.
5. **Publishing the engine as a package.** Recommendation: no, not now. Keep it as a folder with a rule
   "engine/ imports nothing from outside engine/ except React". Add a small check script for that rule
   (grep the imports) to `npm test`. Publish later only if a second app wants it.
6. **TypeScript.** Recommendation: no. Stay plain JS with JSDoc types on the engine's public functions.
   A `// @ts-check` at the top of engine files gives editor checks without a build step.
7. **DOM-based hit testing.** Today hit tests use `elementsFromPoint` and `closest()` (56, 1632, 1918).
   Rewriting them as maths on `rects` would be cleaner but changes behaviour (handles that sit outside a
   card, iframes, the selection frame). Recommendation: keep DOM hit testing inside the app's `hitAt`;
   the engine only receives the answer.
8. **Columns.** They are the most tangled feature (79 mentions). Recommendation: keep columns entirely in
   the app. The engine knows `parent` only to skip children in marquee and select-all.
9. **Arrows.** Recommendation: the engine draws nothing of arrows. The app renders them in
   `layers.above` and uses `edgePoint` from `engine/geometry.js`. The "connect" gesture stays generic.
10. **How much to customize.** Recommendation: only placement and swapping of parts through the config.
    No user-facing settings screen until the owner asks for one.
11. **One long branch or many PRs?** The owner chose the branch name `feat/engine-extract`. Recommendation:
    each step is its own small PR from its own branch off `main`, merged in order; this branch holds the
    plan. Owner to decide.

## 5. What I did not check

- I did not run any e2e step. I only read them (their first comment lines and check names).
- I ran `node web/test/pack.mjs` (FAILS=0) and `npm run build` in `web/` (builds). Nothing else.
- I did not read every line of Board.jsx. I read the parts listed in section 1, and only the first lines
  of `Draw.jsx`, `FarSnapshot.jsx`, `SavedPanel.jsx`, `PdfReader.jsx`, `TextReader.jsx`, `Menu.jsx`.
- I did not measure performance. The step7 numbers in this plan are what the test checks, not results.
- I did not check the Chrome extension (`extension/`) or the CLI (`cli/`). They talk to the server, not
  to the board UI, so they should not be affected, but I did not confirm it.
- I did not try the proposed interfaces in code. The sizes in section 3 are estimates from the line
  ranges, not from a trial move.
- I did not check styles.css rule by rule for which rules are engine-only.
