// The core driven by plain objects in Node: no adapter, no DOM, no framework. It keeps the API from
// becoming React-shaped. If something can only be tested through React, the API is wrong.
// The other gestures join resize here as they move into the core (steps 8 and 9 of docs/engine-extract-plan.md).
import { expect, test } from 'vitest';
import * as core from '@scope/board-core';
import { createBoard, type BoardElement } from '@scope/board-core';

const el = (id: string, more: Partial<BoardElement> = {}): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 240, h: null, z: 0, parent: null, order: null, ...more });
const three = () => createBoard({ elements: [el('a'), el('b', { x: 300 }), el('c', { x: 600 })] });

test('the public API is exactly this', () => {
  expect(Object.keys(core).sort()).toEqual([
    ...['DEFAULT_LIMITS', 'DEFAULT_TIMINGS', 'createBoard'],
    ...['bornOrder', 'boundsOf', 'createSpatialIndex', 'edgePoint', 'fit', 'intersects', 'packTight', 'pinch', 'resizeRects', 'stackOrder', 'toWorld', 'unitsOf', 'zoomAt'],
  ].sort());
});

test('a session: load, select, move, measure, look elsewhere, undo', async () => {
  const board = three();
  const seen: string[][] = [];
  board.on('selectionChange', ({ ids }) => seen.push([...ids]));

  board.select(['b']);
  const before = board.getState().elements.get('b')!;
  board.applyPatches([{ id: 'b', x: 350, y: 40 }]);
  board.undo.push(() => board.applyPatches([{ id: 'b', x: before.x, y: before.y }]));
  board.setRects(new Map([['b', { x: 350, y: 40, w: 240, h: 90 }]]));
  board.setView({ x: -100, y: 20, s: 0.5 });

  expect(board.getState().elements.get('b')).toMatchObject({ x: 350, y: 40, w: 240 });
  expect(board.getState().rects.get('b')?.h).toBe(90);
  expect(board.getState().view).toEqual({ x: -100, y: 20, s: 0.5 });
  expect(await board.undo.undo()).toBe(true);
  expect(board.getState().elements.get('b')).toMatchObject({ x: 300, y: 0 });
  expect(await board.undo.undo()).toBe(false);
  expect(seen).toEqual([['b']]);
});

test('two boards share nothing', () => {
  const [one, two] = [three(), three()];
  one.select(['a']);
  one.undo.push(() => {});
  expect(two.getState().selection.size).toBe(0);
  expect(two.undo.size()).toBe(0);
});
