# Board engine packages

`packages/`: the board engine that ZBoard runs on, as packages another app could install. `board-core` (state and gestures, no DOM), `board-dom` (events in, smooth movement out), `board-react`, `board-vue`. Not published; `@scope` is a placeholder. ZBoard reads their TypeScript source, so what it uses is covered by [boards-and-cards.md](boards-and-cards.md). This file is for what only another app sees: the example app, the Vue package, `Canvas` with `renderElement`, `pageHost`, `connectPage`, `elementNodes`, the npm build and the READMEs.

## Sub-features

- `engine.example`: the same small board in React and in Vue (`packages/example`): drag, resize, selection box, pan, zoom, fit, undo, touch
- `engine.npm`: `npm run pack` makes one `.tgz` per package; nothing of this repo (the `zb-source` condition, tests, TypeScript source) is in it
- `engine.readme`: the code in the READMEs is the example's, and compiles

## How to get to it (user POV)

- `npm run dev -w packages/example`, then `/react.html` or `/vue.html`. No ZBoard server.

## Driving it with Playwright

- `npm run build -w packages/example`, serve `packages/example/dist` as plain files, open `react.html` and `vue.html`
- Elements: `[data-element-id="a"]` (also `b`, `c`); selected ones have `data-selected`; the resize handle is `[data-handle="resize"]` at the right side of a selected note

## Gotchas

- During a drag or resize only `style.translate` or `style.width` changes; `left` and `top` change on release.
- A finger that pulls at once moves the board; hold it about 300 ms on a note to move the note.

## Checks

- `cd e2e && PW=$PWD/node_modules/playwright-core SHOT_DIR=$RUN_DIR/engine node --require $H/zv-pw-wsl.cjs step57-examples.mjs` (36 checks, needs the build above, no ZBoard server)
- `npm run test:pack` at the root
- Metrics: none
