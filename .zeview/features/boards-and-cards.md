# Boards and cards on the canvas

The main surface: an infinite canvas per board holding notes, to-dos, images, links, files, columns and nested boards. Cards are added from the left toolbar, moved, resized, grouped and arranged; nested boards open by double-click and Back walks up the tree.

## Sub-features

- `canvas.add`: add a note, to-do, column or board from the toolbar
- `canvas.move`: drag, resize, multi-select. Resizing runs through the engine packages (`zboard-core: packages/core/src/gestures/resize.ts`, `zboard-core: packages/dom/src/fast-path/resize.ts`): the width is written straight into the page while the handle is held and reaches React's state on release
- `canvas.move-to-board`: Move in the selection's toolbar, or right-click > Move to board, opens a window (`web/src/MoveTo.jsx`) with all boards as a folding tree and a search; a click picks, Move moves. Moved cards, also those dropped on a board card or a breadcrumb, land below everything on the target board (`web/src/land.js`); one undo restores places, columns and arrows
- `canvas.arrange`: Arrange menu tidies a selection into a grid, groups it by label or packs it tight (`zboard-core: packages/core/src/math/pack.ts`); undo restores it
- `canvas.nav`: open a nested board, browser Back goes up
- `canvas.saves`: the board shows what the server last said plus the changes it hasn't answered yet; saves of one card go one after the other (`web/src/sync.js`)
- `canvas.card-types`: what each kind of card does in its own way (width, what a double click does, copied text, label chips) is one entry in `TYPES` in `web/src/Cards.jsx`, on `defineElementTypes` of `zboard-core-react`; a kind this copy doesn't know asks for a reload.
- `canvas.image-title`: a short caption lies over the bottom of its picture as a title, on a fade, with the labels and the site above it; a long one, or one on a low picture, a cut-out or a picture with a drawing, stays under it. While a picture is resized the title stays where it was; it moves, if it has to, on release (`titleOver` in `web/src/cardSizes.js`, also used by `web/src/land.js`)
- `canvas.stacking`: a click, tap or selection never changes a card's layer; the selected card's outline and handles are drawn above every card (`SelectionFrame` in `web/src/Cards.jsx`; on touch screens the resize grip is in `web/src/TouchHandles.jsx`), so a covered card can still be resized and connected. Layers change only with Bring to front, Send to back and drag; equal z stacks newer on top, also far out (`zboard-core: packages/core/src/math/stack.ts`, `web/src/FarSnapshot.jsx`)

## How to get to it (user POV)

- Log in; the Home board opens
- Left toolbar tools; right-click context menu; double-click a board card

## Driving it with Playwright

Preconditions: app started with `zv-app.sh`, logged in, `.canvas` visible.

- Add a note: click the Note tool, click the canvas, type → a `.card` with the text exists; `GET /api/boards/root` lists it
- Nested board: add a Board card, double-click it → URL hash `#/b/<id>`; `page.goBack()` → Home
- Stacking: `cd e2e && PW=$PWD/node_modules/playwright-core ZB_URL=$URL OUT=$RUN_DIR/stacking node --require $H/zv-pw-wsl.cjs $H/drive-stacking.mjs` (needs the zv-pw-wsl preload, unlike the other drives)

## Gotchas

- With a card selected the toolbar shows that card's actions; press Esc to get the tools back (`showTools` in `e2e/lib.mjs`).
- Drags need real mouse steps (`drag` in `e2e/lib.mjs`), not a single move.
- With a mouse the handles live in `.sel-frame[data-handle-for=<id>]`, outside the card. On touch screens the resize grip is in `.touch-handles > [data-handle-for=<id>]`, and an arrow is Arrow in the bottom bar, then a tap on the other card (`e2e/step63-touch-handles.mjs`, `e2e/step65-arrow-tap.mjs`). `page.mouse.click` ignores `modifiers` (hold Shift with `page.keyboard.down`).

## Checks

- `cd e2e && PW=$PWD/node_modules/playwright-core ZB_URL=$URL SHOT_DIR=$RUN_DIR/canvas node --require $H/zv-pw-wsl.cjs step2.mjs`
- same, with `step17.mjs` (arrange) and `step44-pack-tight.mjs` (pack tight); the packing alone is tested in `zboard-core` (`npm test -- pack` there)
- same, with `step56-saves.mjs` (saving over a slow connection: nothing typed is taken back or lost); the rules alone: `node web/test/sync.mjs`
- same, with `step66-image-title.mjs` (titles over pictures)
- which cards a big board draws, the rules alone: `node web/test/culling.mjs`; in the page: `step53-far-out.mjs`
- same, with `step55-card-types.mjs`: width, colour strip, copied text and double click of every kind of card, and a kind nobody knows
- same, with `step51-resize.mjs`: the card, its frame and its arrows follow while a handle is held; one save on release, undo, cancel, columns, cards widened by labels
- same, with `step68-drag.mjs`: dragged cards stay under the pointer and their arrows move in the same frame, through a remote change, a cancel, a quick drop and a column
- same, with `step46-move-to-board.mjs` (Move to board: window, landing, undo, roles, phone)
- same, with `step19.mjs` (Back through the board tree)
- same, with `step35-stacking.mjs` (stacking) and `step28-handles-on-top.mjs` (touch handles)
- same, with `step49-lockdown.mjs` (mouse, wheel and touch input on the canvas: middle/right/Space pans, Ctrl and Cmd clicks on a faked Windows and Mac, wheel in notes and the reader, column drags, pinch then one finger). Run it on any change that touches pointer, wheel or touch handling in `web/src/boardInput.js`, `zboard-core: packages/core/src/{input,gestures}` or `zboard-core: packages/dom/src/events.ts`
- same, with `step3.mjs` (touch: pinch zoom, double tap edits a note) and `step48-read-in-card.mjs` (the wheel scrolls the in-card reader without panning the board): the input step49 leaves to them. step48 and step49 need #66 when the data folder is under a dot folder, as with `zv-app.sh`
