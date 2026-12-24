# board-core

A headless infinite canvas engine for whiteboards and moodboards. It pans, zooms, drags, resizes, selects and undoes, with mouse, pen and touch, and draws nothing: how an element looks is up to you.

> Not on npm yet, and the names are placeholders: `@scope` becomes the real scope at the first release.

```sh
npm install @scope/board-core @scope/board-dom
```

For a page, start with `board-react` or `board-vue`. On its own the core also runs in Node, for tests or on a server:

```ts
import { createBoard } from '@scope/board-core';

const board = createBoard({
  elements: [{ id: 'a', type: 'note', x: 0, y: 0, w: 240, h: 100, z: 0, parent: null, order: null }],
});
const stop = board.subscribe(() => console.log(board.getState().selection));
board.selectAll();
board.applyPatches([{ id: 'a', x: 50 }]);
stop();
```

## What it does

- **Gestures:** pan, pinch, zoom to the pointer, drag one or many, resize one or many, a selection box, pulling a line from one element to another, and dragging a new element out of a toolbar. On touch, a quick pull pans, a held finger picks up, two taps open.
- **Your data stays yours:** the board holds ids, places, sizes and order. Text, pictures and saving are the app's.
- **One event per gesture:** `commit` has the changes and how things were before, so saving and undo are a line each.
- **Policy:** `canMove` and `canResize` say what this user may do.
- **Tuned numbers in one place:** `limits` and `timings`, each default with its reason.

## Speed

What moves with every pointer event stays out of your framework. `getState()` changes when a gesture starts, ends or selects something; `getTransient()` has what changes in between, and `board-dom` writes that to the page once per frame.

In ZBoard, the app this engine comes from, panning a board of 10,000 cards takes the page about 2.5 ms of work per frame (95% of frames, Windows PC). ZBoard draws only the cards near the screen. The engine doesn't do that for you: the canvas of `board-react` and `board-vue` draws every element. With thousands of them, still give the board all, but draw only the ones in view yourself.

## The packages

| Package | For |
| --- | --- |
| `@scope/board-core` | The engine: state, gestures, selection, undo. No DOM, no dependencies. |
| `@scope/board-dom` | The browser side: events in, smooth movement out. No framework. |
| `@scope/board-react` | React components and hooks. |
| `@scope/board-vue` | Vue components and composables. |
