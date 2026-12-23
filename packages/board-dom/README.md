# board-dom

The browser side of [`board-core`](../board-core/README.md), without a framework: it hands mouse, pen, touch and wheel events to the board, and moves elements on the page once per frame.

> Not on npm yet, and the names are placeholders: `@scope` becomes the real scope at the first release.

```sh
npm install @scope/board-core @scope/board-dom
```

`board-react` and `board-vue` do all of this for you. Without them:

```ts
import { createBoard } from '@scope/board-core';
import { connectPage, drawView, elementNodes, elementStyle, listenWheel, pageHost, shownElements } from '@scope/board-dom';

const canvas = document.querySelector<HTMLElement>('.canvas')!;
const world = canvas.querySelector<HTMLElement>('.world')!;

const board = createBoard({
  host: pageHost(() => canvas),
  elements: [{ id: 'a', type: 'note', x: 40, y: 40, w: 240, h: null, z: 0, parent: null, order: null }],
});
const nodes = elementNodes(board, () => world);

function render() {
  for (const el of shownElements(board.getState())) {
    let node = nodes.get(el.id);
    if (!node) {
      node = world.appendChild(document.createElement('div'));
      node.dataset.elementId = el.id; // how pageHost knows it
      node.textContent = el.type;
      nodes.set(el.id, node);
    }
    Object.assign(node.style, elementStyle(el));
  }
}
render();
board.subscribe(render);
connectPage(board, canvas, nodes);
listenWheel(board, canvas);
drawView(board, { world: () => world }).paint();
```

The canvas must be positioned, clip what is outside it and have `touch-action: none`. The world is absolute at its top left, with `transform-origin: 0 0`.

## What the page says

`pageHost` reads what a press is on from attributes:

| Attribute | On |
| --- | --- |
| `data-element-id="…"` | An element. |
| `data-handle="resize"`, `"move"` or `"connect"` | Something inside an element that resizes it, moves it, or pulls a line out of it. |
| `data-link-id="…"` | A line between elements. |

Buttons, links and text fields keep their own presses. For anything else, write your own `host`: it is an object with `hitAt` and `canvasRect`.

## The packages

| Package | For |
| --- | --- |
| `@scope/board-core` | The engine: state, gestures, selection, undo. No DOM, no dependencies. |
| `@scope/board-dom` | The browser side: events in, smooth movement out. No framework. |
| `@scope/board-react` | React components and hooks. |
| `@scope/board-vue` | Vue components and composables. |
