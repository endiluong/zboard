import { expect, test, vi } from 'vitest';
import { createBoard, type BoardElement } from '@scope/board-core';

const el = (id: string, more: Partial<BoardElement> = {}): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 240, h: null, z: 0, parent: null, order: null, ...more });
const make = (...ids: string[]) => createBoard({ elements: ids.map((id) => el(id)) });
const rect = (x = 0) => ({ x, y: 0, w: 240, h: 90 });

test('a change makes a new Map and keeps the elements it did not touch', () => {
  const board = make('a', 'b');
  const old = board.getState();
  board.applyPatches([{ id: 'a', x: 5 }]);
  const now = board.getState();
  expect(now.elements).not.toBe(old.elements);
  expect(now.elements.get('b')).toBe(old.elements.get('b'));
  expect(now.rects).toBe(old.rects);
  expect(old.elements.get('a')!.x).toBe(0); // the old snapshot stays as it was
});

test('a change that changes nothing tells nobody', () => {
  const board = make('a', 'b');
  board.setRects(new Map([['a', rect()]]));
  board.select(['a']);
  const state = board.getState();
  const heard = vi.fn();
  board.subscribe(heard);
  board.applyPatches([{ id: 'a', x: 0 }, { id: 'a', y: undefined }, { id: 'gone', x: 9 }]);
  board.setElements([el('a'), el('b')]);
  board.setRects(new Map([['a', rect()]]));
  board.select(['a']);
  board.setView({ x: 0, y: 0, s: 1 });
  board.removeElements(['gone']);
  expect(heard).not.toHaveBeenCalled();
  expect(board.getState()).toBe(state);
});

test('later patches for the same element add up', () => {
  const board = make('a');
  board.applyPatches([{ id: 'a', x: 5 }, { id: 'a', y: 6 }, { id: 'a', x: 7 }]);
  expect(board.getState().elements.get('a')).toMatchObject({ x: 7, y: 6 });
});

test('loading the board again keeps unchanged elements and forgets what is gone', () => {
  const board = make('a', 'b', 'c');
  board.setRects(new Map([['a', rect()], ['b', rect(1)]]));
  board.select(['a', 'b']);
  const a = board.getState().elements.get('a');
  board.setElements([el('a'), el('c', { x: 9 })]);
  const s = board.getState();
  expect([...s.elements.keys()]).toEqual(['a', 'c']);
  expect(s.elements.get('a')).toBe(a);
  expect([...s.rects.keys()]).toEqual(['a']);
  expect([...s.selection]).toEqual(['a']);
});

test("a reload with a change in a field of the app's own is a change", () => {
  const board = createBoard({ elements: [{ ...el('a'), data: 'old' } as BoardElement] });
  const heard = vi.fn();
  board.subscribe(heard);
  board.setElements([{ ...el('a'), data: 'new' } as BoardElement]);
  expect(board.getState().elements.get('a')).toHaveProperty('data', 'new');
  board.setElements([el('a')]);
  expect(board.getState().elements.get('a')).not.toHaveProperty('data');
  expect(heard).toHaveBeenCalledTimes(2);
});

test('removing an element takes its rect and selection, not what was inside it', () => {
  const board = createBoard({ elements: [el('col', { type: 'column' }), el('in', { parent: 'col', order: 1 })] });
  board.setRects(new Map([['col', rect()]]));
  board.select(['col']);
  board.removeElements(['col']);
  const s = board.getState();
  expect([...s.elements.keys()]).toEqual(['in']);
  expect(s.rects.size + s.selection.size).toBe(0);
});

test('setRects adds to the known rects, or replaces them, and skips unknown ids', () => {
  const board = make('a', 'b');
  board.setRects(new Map([['a', rect()], ['gone', rect()]]));
  board.setRects(new Map([['b', rect(3)]]));
  expect([...board.getState().rects.keys()]).toEqual(['a', 'b']);
  const kept = board.getState().rects.get('b');
  board.setRects(new Map([['b', rect(3)]]), { replace: true });
  expect([...board.getState().rects.keys()]).toEqual(['b']);
  expect(board.getState().rects.get('b')).toBe(kept);
});

test('select replaces, adds or toggles, and skips unknown ids', () => {
  const board = make('a', 'b', 'c');
  const now = () => [...board.getState().selection].sort().join('');
  board.select(['a', 'gone']);
  expect(now()).toBe('a');
  board.select(['b', 'c'], 'add');
  expect(now()).toBe('abc');
  board.select(['a', 'b', 'b'], 'toggle');
  expect(now()).toBe('c');
  board.select(['b']);
  expect(now()).toBe('b');
  board.clearSelection();
  expect(now()).toBe('');
});

test('select all takes top-level elements only', () => {
  const board = createBoard({ elements: [el('col'), el('in', { parent: 'col' }), el('orphan', { parent: 'gone' }), el('a')] });
  board.selectAll();
  expect([...board.getState().selection]).toEqual(['col', 'orphan', 'a']);
});

test('the scale stays within the limits', () => {
  const board = createBoard({ view: { x: 0, y: 0, s: 99 }, limits: { maxScale: 2 } });
  expect(board.getState().view.s).toBe(2);
  board.setView({ x: 1, y: 2, s: 0 });
  expect(board.getState().view).toEqual({ x: 1, y: 2, s: 0.1 });
  expect(() => createBoard({ limits: { minScale: 5 } })).toThrow(RangeError);
  expect(createBoard({ view: { x: 0, y: 0, s: 99 }, limits: { maxScale: undefined } }).getState().view.s).toBe(4);
});

test('events come in order when a listener changes the board again', () => {
  const board = make('a', 'b');
  const log: string[] = [];
  board.on('selectionChange', ({ ids }) => {
    if (ids.has('a')) board.select(['b']);
  });
  board.on('selectionChange', ({ ids }) => log.push([...ids].join()));
  board.select(['a']);
  expect(log).toEqual(['a', 'b']);
});

test('a listener that throws does not keep the others from hearing, and the error is not lost', () => {
  const board = make('a');
  const heard = vi.fn();
  board.subscribe(() => {
    throw new Error('bad listener');
  });
  board.subscribe(heard);
  expect(() => board.select(['a'])).toThrow('bad listener');
  expect(heard).toHaveBeenCalledTimes(1);
  expect(() => board.clearSelection()).toThrow('bad listener'); // and the board still works
  expect(board.getState().selection.size).toBe(0);
});

test('unsubscribing stops that subscription only, and destroy stops all', () => {
  const board = make('a', 'b');
  const heard = vi.fn();
  const stop = board.subscribe(heard);
  board.subscribe(heard);
  stop();
  board.select(['a']);
  expect(heard).toHaveBeenCalledTimes(1);
  board.undo.push(() => {});
  board.destroy();
  board.select(['b']);
  expect(heard).toHaveBeenCalledTimes(1);
  expect(board.undo.size()).toBe(0);
});

test('an undo step with nothing left to put back is passed over', async () => {
  const board = createBoard();
  const ran: string[] = [];
  board.undo.push(() => void ran.push('first'));
  board.undo.push(() => false);
  board.undo.push(async () => false as const);
  expect(await board.undo.undo()).toBe(true);
  expect(ran).toEqual(['first']);
  board.undo.push(() => false);
  expect(await board.undo.undo()).toBe(false);
});

test('undo runs the newest step first, keeps only the last steps, and drops one that fails', async () => {
  const board = createBoard({ undoLimit: 2 });
  const ran: number[] = [];
  for (const n of [1, 2, 3]) board.undo.push(() => void ran.push(n));
  expect(board.undo.size()).toBe(2);
  await board.undo.undo();
  await board.undo.undo();
  expect(ran).toEqual([3, 2]);
  board.undo.push(async () => {
    throw new Error('server said no');
  });
  await expect(board.undo.undo()).rejects.toThrow('server said no');
  expect(await board.undo.undo()).toBe(false);
});

test('a reload with the same content in objects of the app is no change', () => {
  const load = (html: string) => [{ ...el('a'), data: { html, labels: ['x', { deep: 1 }] } } as BoardElement];
  const board = createBoard({ elements: load('one') });
  const before = board.getState().elements;
  let told = 0;
  board.subscribe(() => told++);
  board.setElements(load('one'));
  expect(told).toBe(0);
  expect(board.getState().elements).toBe(before);
  board.setElements(load('two'));
  expect(told).toBe(1);
});

test("a view that isn't made of numbers is ignored", () => {
  const board = createBoard({ view: { x: NaN, y: 0, s: 1 } });
  expect(board.getState().view).toEqual({ x: 0, y: 0, s: 1 });
  board.setView({ x: 5, y: 6, s: 2 });
  board.setView({ x: 5, y: Infinity, s: 2 });
  board.setView({ x: 5, y: 6, s: NaN });
  expect(board.getState().view).toEqual({ x: 5, y: 6, s: 2 });
});
