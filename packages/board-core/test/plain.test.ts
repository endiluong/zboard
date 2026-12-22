// The core driven by plain objects in Node: no adapter, no DOM, no framework. It keeps the API from
// becoming React-shaped. If something can only be tested through React, the API is wrong.
// Touch joins as it moves into the core (step 9 of docs/engine-extract-plan.md).
import { expect, test } from 'vitest';
import * as core from '@scope/board-core';
import { createBoard, type BoardElement, type Hit, type PointerInput } from '@scope/board-core';

const el = (id: string, more: Partial<BoardElement> = {}): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 240, h: null, z: 0, parent: null, order: null, ...more });
const three = () => createBoard({ elements: [el('a'), el('b', { x: 300 }), el('c', { x: 600 })] });

test('the public API is exactly this', () => {
  expect(Object.keys(core).sort()).toEqual([
    ...['DEFAULT_LIMITS', 'DEFAULT_TIMINGS', 'createBoard'],
    ...['bornOrder', 'boundsOf', 'createSpatialIndex', 'dragSet', 'edgePoint', 'fit', 'intersects', 'packTight', 'pinch', 'resizeRects', 'stackOrder', 'toWorld', 'unitsOf', 'zoomAt'],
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

test('a mouse session: select, drag, box, pan, zoom, connect', () => {
  // What is where on this "screen", for a host without a page.
  let under: Hit = { kind: 'empty' };
  const board = createBoard({
    elements: [el('a'), el('b', { x: 300 }), el('c', { x: 600 })],
    host: {
      hitAt: () => under,
      canvasRect: () => ({ x: 0, y: 0, w: 1000, h: 800 }),
      estimateSize: ({ w }) => ({ w, h: 100 }),
      findDropTarget: (_e, carried) => (carried.kind === 'link' ? { kind: 'element', id: 'c' } : null),
    },
  });
  const heard: string[] = [];
  board.on('commit', ({ kind, patches }) => heard.push(`${kind} ${patches.map((p) => `${p.id}:${p.x},${p.y}`).join(' ')}`));
  board.on('connect', ({ from, to }) => heard.push(`${from} to ${to}`));
  const input = (clientX: number, clientY: number, button: number): PointerInput => ({ pointerId: 1, pointerType: 'mouse', clientX, clientY, button, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, time: 0 });
  const pull = (hit: Hit, from: [number, number], to: [number, number], button = 0) => {
    under = hit;
    board.pointerDown(input(...from, button));
    board.pointerMove(input(...to, -1));
    board.pointerUp(input(...to, button));
  };

  pull({ kind: 'element', id: 'a' }, [10, 10], [30, 60]);
  expect([...board.getState().selection]).toEqual(['a']);
  pull({ kind: 'empty' }, [290, 40], [620, 20]);
  expect([...board.getState().selection]).toEqual(['b', 'c']);
  pull({ kind: 'empty' }, [0, 0], [-50, 40], 1);
  expect(board.getState().view).toEqual({ x: -50, y: 40, s: 1 });
  board.zoomAt(-50, 40, 0.5);
  pull({ kind: 'element', id: 'c' }, [0, 0], [10, 0]);
  pull({ kind: 'handle', id: 'a', handle: 'connect' }, [0, 0], [400, 0]);
  expect(heard).toEqual(['move a:20,50', 'move b:320,0 c:620,0', 'a to c']);
  expect(board.isBusy()).toBe(false);
});
