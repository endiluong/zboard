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
