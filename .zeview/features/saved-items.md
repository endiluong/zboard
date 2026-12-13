# Saved items

Each board has a Saved items panel: pictures, links and text clipped from the web (by the Clipper extension or quick save) wait there until dragged onto the board. The panel opens by itself once per visit on a board that has saved items.

## Sub-features

- `saved.panel`: panel opens, shows items as tiles
- `saved.autoopen`: opens by itself once per visit when the board has items
- `saved.badge`: the top-bar badge counts this board's items; on Home (root) it counts every saved item and the panel starts on All boards (PR #40). Deleting a board removes its items from the count live; undo brings them back.
- `saved.drag`: drag (or, on a phone, hold and drag) an item onto the board

## How to get to it (user POV)

- The Saved items button in the top bar of a board
- Automatically, on a board with saved items

## Driving it with Playwright

Preconditions: app started with `zv-app.sh`; items seeded through the API the extension uses (see `e2e/step16.mjs` for the calls).

- Open the board → the panel shows the seeded items
- Drag an item onto `.canvas` → a card appears and the item leaves the panel

## Gotchas

- PR #28 (merged 2026-12-09) shows the panel as square tiles, virtualized (`useTileLayout` in `SavedPanel.jsx`); re-check selectors if a script can't find an item.
- Clipper flows (step6, step15) load the extension into Edge; they are not covered from WSL or CI.

## Checks

- `cd e2e && PW=$PWD/node_modules/playwright-core ZB_URL=$URL SHOT_DIR=$RUN_DIR/saved node --require $H/zv-pw-wsl.cjs step16.mjs`
- same, with `step23.mjs` (phone drag)
