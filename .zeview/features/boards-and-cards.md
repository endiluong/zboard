# Boards and cards on the canvas

The main surface: an infinite canvas per board holding notes, to-dos, images, links, files, columns and nested boards. Cards are added from the left toolbar, moved, resized, grouped and arranged; nested boards open by double-click and Back walks up the tree.

## Sub-features

- `canvas.add`: add a note, to-do, column or board from the toolbar
- `canvas.move`: drag, resize, multi-select
- `canvas.arrange`: Arrange menu tidies a selection into a grid; undo restores it
- `canvas.nav`: open a nested board, browser Back goes up
- `canvas.stacking`: a click or tap on a covered card brings it to the front for good (`web/src/stack.js`)

## How to get to it (user POV)

- Log in; the Home board opens
- Left toolbar tools; right-click context menu; double-click a board card

## Driving it with Playwright

Preconditions: app started with `zv-app.sh`, logged in, `.canvas` visible.

- Add a note: click the Note tool, click the canvas, type → a `.card` with the text exists; `GET /api/boards/root` lists it
- Nested board: add a Board card, double-click it → URL hash `#/b/<id>`; `page.goBack()` → Home
- Stacking: `$H/drive-stacking.mjs` (see verify.md Drive)

## Gotchas

- With a card selected the toolbar shows that card's actions; press Esc to get the tools back (`showTools` in `e2e/lib.mjs`).
- Drags need real mouse steps (`drag` in `e2e/lib.mjs`), not a single move.

## Checks

- `cd e2e && PW=$PWD/node_modules/playwright-core ZB_URL=$URL SHOT_DIR=$RUN_DIR/canvas node --require $H/zv-pw-wsl.cjs step2.mjs`
- same, with `step17.mjs` (arrange)
- same, with `step19.mjs` (Back through the board tree)
- same, with `step35-click-to-front.mjs` (stacking)
