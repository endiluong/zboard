# board-vue

Vue components and composables for an infinite canvas: whiteboards and moodboards with pan, zoom, drag, resize, selection and undo, drawn with your own components.

> Not on npm yet, and the names are placeholders: `@scope` becomes the real scope at the first release.

```sh
npm install @scope/board-core @scope/board-dom @scope/board-vue
```

## A whole board

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { createBoard } from '@scope/board-core';
import { pageHost } from '@scope/board-dom';
import { BoardCanvas, useBoard, useBoardEvent } from '@scope/board-vue';
import './board.css';

// The board knows where things are. What is in them stays yours, by id.
const texts: Record<string, string> = { a: 'Drag me', b: 'Pull my right side', c: 'Drag over the empty board to select' };
const notes = Object.keys(texts).map((id, i) => ({ id, type: 'note', x: 40 + 280 * i, y: 60, w: 240, h: null, z: i, parent: null, order: null }));

const view = ref<InstanceType<typeof BoardCanvas>>();
const board = createBoard({ host: pageHost(() => view.value?.canvas ?? null), elements: notes });
const zoom = useBoard((s) => s.view.s, { board });
const marquee = useBoard((s) => s.marquee, { board });
// A finished drag or resize. Save `patches` to your server here.
useBoardEvent('commit', ({ before }) => board.undo.push(() => board.applyPatches(before)), { board });
</script>

<template>
  <BoardCanvas ref="view" :board="board" :class-names="{ canvas: 'canvas', dots: 'dots', world: 'world', element: 'note' }">
    <template #element="{ element, selected }">
      {{ texts[element.id] }}
      <i v-if="selected" data-handle="resize" />
    </template>
    <div v-if="marquee" class="marquee" :style="{ left: marquee.x + 'px', top: marquee.y + 'px', width: marquee.w + 'px', height: marquee.h + 'px' }" />
    <div class="bar">
      <button @click="board.zoomBy(1 / zoom)">{{ Math.round(zoom * 100) }}%</button>
      <button @click="board.fit()">Fit</button>
      <button @click="board.undo.undo()">Undo</button>
    </div>
  </BoardCanvas>
</template>
```

`board.css`:

```css
/* What the canvas needs. The rest is up to you. */
.canvas { position: relative; height: 100vh; overflow: hidden; touch-action: none; user-select: none; }
.dots, .world { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
.dots { pointer-events: none; background-image: radial-gradient(circle, #ccc var(--dot-r), transparent calc(var(--dot-r) * 1.1)); }

.note { box-sizing: border-box; padding: 16px; border-radius: 8px; background: #fff3bf; font: 15px/1.4 system-ui, sans-serif; cursor: grab; }
.note[data-selected] { outline: 2px solid #1971c2; }
.note i { position: absolute; top: 0; right: -6px; width: 12px; height: 100%; cursor: ew-resize; }
.bar { position: absolute; left: 12px; bottom: 12px; display: flex; gap: 8px; }
.marquee { position: fixed; border: 1px solid #1971c2; background: #1971c222; pointer-events: none; }
```

Put `data-handle="resize"` on what should resize an element, and `data-handle="connect"` on what should pull a line out of it.

## What is in it

- `<BoardCanvas>`: the board on the page. Its `element` slot draws one element; the canvas puts it in its place and moves it while it is dragged, without an update per move.
- `useBoard(selector)`: a part of the state, as a ref.
- `useBoardEvent(type, fn)`: `commit`, `activate` (a double click or double tap), `menu`, `connect`, `create` and more.
- `provideBoard(board)` and `useBoardApi()`: give the board to the components inside, and get it there.
- `<BoardHost layout>` and `<BoardSlot name>`: which part of your screen goes where, as a list you can change. Give `parts`, the names of all of them, and a wrong name in the list is an error.

## The packages

| Package | For |
| --- | --- |
| `@scope/board-core` | The engine: state, gestures, selection, undo. No DOM, no dependencies. |
| `@scope/board-dom` | The browser side: events in, smooth movement out. No framework. |
| `@scope/board-react` | React components and hooks. |
| `@scope/board-vue` | Vue components and composables. |
