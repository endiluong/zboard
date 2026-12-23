import { expect, test } from 'vitest';
import { createBoard, resizeRects, type BoardElement, type BoardEvents, type BoardPolicy, type Hit, type PointerInput, type Transient } from '@scope/board-core';

const el = (id: string, more: Partial<BoardElement> = {}): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 240, h: null, z: 0, parent: null, order: null, ...more });
const at = (clientX: number, more: Partial<PointerInput> = {}): PointerInput => ({ pointerId: 1, pointerType: 'mouse', clientX, clientY: 0, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, time: 0, ...more });

function setup(policy?: BoardPolicy, hit: Hit = { kind: 'handle', id: 'a', handle: 'resize' }) {
  const board = createBoard({ host: { hitAt: () => hit, canvasRect: () => ({ x: 0, y: 0, w: 1000, h: 800 }) }, policy, elements: [el('a'), el('b', { w: 400 }), el('col', { type: 'column' }), el('kid', { parent: 'col' })] });
  const commits: BoardEvents['commit'][] = [];
  const frames: Transient[] = [];
  board.on('commit', (c) => commits.push(c));
  board.subscribeFrame((t) => frames.push(t));
  const w = (id: string) => board.getState().elements.get(id)!.w;
  const live = () => Object.fromEntries([...(board.getTransient().resize?.sizes ?? [])].map(([id, r]) => [id, r.w]));
  return { board, commits, frames, w, live };
}

test('resizeRects: the same change for all, whole px, none under the least width', () => {
  const from = new Map([['a', { w: 240 }], ['b', { w: 130 }]]);
  expect([...resizeRects(from, -20.4, { minWidth: 120 })]).toEqual([['a', { w: 220 }], ['b', { w: 120 }]]);
  expect(from.get('b')).toEqual({ w: 130 });
});

test('pulling the handle: live widths outside the state, one commit at the end', () => {
  const { board, commits, frames, w, live } = setup();
  board.setView({ x: 0, y: 0, s: 0.5 });
  let told = 0;
  board.pointerDown(at(100));
  expect([...board.getState().resizing]).toEqual(['a']);
  board.subscribe(() => told++);
  board.pointerMove(at(110, { button: -1 }));
  board.pointerMove(at(130, { button: -1 }));
  expect(live()).toEqual({ a: 300 }); // 30 px on screen at 50% is 60 on the board
  expect([w('a'), told, commits.length]).toEqual([240, 0, 0]);

  board.pointerUp(at(130));
  expect(commits).toEqual([{ kind: 'resize', patches: [{ id: 'a', w: 300 }], before: [{ id: 'a', w: 240 }] }]);
  expect([w('a'), told]).toEqual([300, 1]);
  expect(board.getState().resizing.size).toBe(0);
  expect(frames.at(-1)!.resize).toBeNull();
  board.pointerMove(at(500, { button: -1 }));
  expect(live()).toEqual({});
});

test('when the moving is over, the elements already have their new width', () => {
  const { board, w } = setup();
  const seen: number[] = [];
  board.subscribeFrame((t) => t.resize || seen.push(w('a')));
  board.on('commit', () => seen.push(w('a')));
  board.pointerDown(at(0));
  board.pointerMove(at(5, { button: -1 }));
  board.pointerUp(at(10));
  expect(seen).toEqual([250, 250]);
});

test('several selected: all resize together in one commit, but not what sits in a column', () => {
  const { board, commits, live } = setup();
  board.select(['a', 'b', 'kid']);
  board.pointerDown(at(0));
  board.pointerMove(at(-150, { button: -1 }));
  expect(live()).toEqual({ a: 120, b: 250 });
  board.pointerUp(at(-150));
  expect(commits).toHaveLength(1);
  expect(commits[0]!.patches).toEqual([{ id: 'a', w: 120 }, { id: 'b', w: 250 }]);
});

test('the app can keep it to the pulled element, also in a selection', () => {
  const { board, live } = setup({ canResize: (id, pulled) => id === pulled });
  board.select(['a', 'b']);
  board.pointerDown(at(0));
  board.pointerMove(at(10, { button: -1 }));
  expect(live()).toEqual({ a: 250 });
});

test('the handle of an element outside the selection resizes only that one', () => {
  const { board, live } = setup();
  board.select(['b']);
  board.pointerDown(at(0));
  board.pointerMove(at(10, { button: -1 }));
  expect(live()).toEqual({ a: 250 });
});

test('the app decides what may be resized', () => {
  const { board, commits } = setup({ canResize: (id) => id !== 'a' });
  board.pointerDown(at(0));
  board.pointerUp(at(50));
  expect(commits).toEqual([]);
  board.select(['a', 'b']);
  board.pointerDown(at(0));
  board.pointerUp(at(50));
  expect(commits[0]!.patches).toEqual([{ id: 'b', w: 450 }]);
});

test('a click on the handle, or coming back to the start, saves nothing', () => {
  const { board, commits, live } = setup();
  board.pointerDown(at(0));
  board.pointerUp(at(0));
  board.pointerDown(at(0));
  board.pointerMove(at(40, { button: -1 }));
  board.pointerMove(at(0, { button: -1 }));
  expect(live()).toEqual({ a: 240 });
  board.pointerUp(at(0));
  expect(commits).toEqual([]);
});

test('cancel and destroy put everything back', () => {
  for (const stop of ['pointerCancel', 'destroy'] as const) {
    const { board, commits, frames, w } = setup();
    board.pointerDown(at(0));
    board.pointerMove(at(40, { button: -1 }));
    if (stop === 'destroy') board.destroy();
    else board.pointerCancel(at(40));
    expect([w('a'), commits.length, board.getState().resizing.size]).toEqual([240, 0, 0]);
    expect(frames.at(-1)!.resize).toBeNull();
  }
});

test('another finger, another button and other hits do not take part', () => {
  const { board, commits, live } = setup();
  board.pointerDown(at(0));
  board.pointerDown(at(300, { pointerId: 2 }));
  board.pointerMove(at(400, { pointerId: 2, button: -1 }));
  board.pointerUp(at(400, { pointerId: 2 }));
  board.pointerCancel(at(400, { pointerId: 2 }));
  expect(live()).toEqual({});
  board.pointerUp(at(10));
  expect(commits[0]!.patches).toEqual([{ id: 'a', w: 250 }]);

  board.pointerDown(at(0, { button: 2 }));
  expect(board.getState().resizing.size).toBe(0);
  const other = setup(undefined, { kind: 'element', id: 'a' });
  other.board.pointerDown(at(0));
  expect(other.board.getState().resizing.size).toBe(0);
});

test('an element deleted while it is pulled is left out of the commit', () => {
  const { board, commits } = setup();
  board.select(['a', 'b']);
  board.pointerDown(at(0));
  board.removeElements(['a']);
  board.pointerUp(at(50));
  expect(commits[0]!.patches).toEqual([{ id: 'b', w: 450 }]);
});
