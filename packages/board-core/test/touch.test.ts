// Fingers, with the steps and numbers of zboard's own touch code (touchDownRef and what follows in web/src/Board.jsx).
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createBoard, type BoardElement, type BoardEvents, type BoardOptions, type Hit, type PointerInput } from '@scope/board-core';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const el = (id: string, more: Partial<BoardElement> = {}): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 200, h: null, z: 0, parent: null, order: null, ...more });
const on = (id: string): Hit => ({ kind: 'element', id });
const EMPTY: Hit = { kind: 'empty' };

function setup(options: BoardOptions = {}) {
  let hit: Hit = EMPTY;
  const board = createBoard({
    host: { hitAt: () => hit, canvasRect: () => ({ x: 100, y: 50, w: 400, h: 700 }) },
    elements: [el('a', { z: 1 }), el('b', { x: 300, z: 2 })],
    ...options,
  });
  const events: [string, unknown][] = [];
  for (const type of ['commit', 'menu', 'tap', 'activate'] as const) board.on(type, (data) => events.push([type, data]));
  const input = (pointerId: number, clientX: number, clientY: number, button: number): PointerInput => ({ pointerId, pointerType: 'touch', clientX, clientY, button, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, time: Date.now(), target: hit.kind });
  const down = (h: Hit, x: number, y = 0, id = 1) => ((hit = h), board.pointerDown(input(id, x, y, 0)));
  const move = (x: number, y = 0, id = 1) => board.pointerMove(input(id, x, y, -1));
  const up = (x: number, y = 0, id = 1) => board.pointerUp(input(id, x, y, 0));
  const cancel = (id = 1) => board.pointerCancel(input(id, 0, 0, 0));
  const tap = (h: Hit) => (down(h, 0), up(0));
  const state = board.getState;
  return { board, events, down, move, up, cancel, tap, state, view: () => board.getTransient().view, selection: () => [...state().selection], names: () => events.map(([type]) => type) };
}

test('a tap selects one element, on empty board nothing', () => {
  const { board, tap, down, selection, events, state } = setup();
  board.select(['a', 'b']);
  down(on('b'), 0);
  expect([state().gesture, board.isBusy(), selection()]).toEqual(['hold', true, ['a', 'b']]); // not before the finger is lifted
  board.pointerUp({ pointerId: 1, pointerType: 'touch', clientX: 7, clientY: 0, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, time: 0 });
  expect([state().gesture, board.isBusy(), selection()]).toEqual([null, false, ['b']]);
  board.selectLink('arrow');
  tap(EMPTY);
  expect([selection(), state().selectedLink]).toEqual([[], null]);
  expect(events).toEqual([['tap', { id: 'b', target: 'element' }], ['tap', { id: null, target: 'empty' }]]);
  vi.runAllTimers(); // no hold comes after it
  expect(events).toHaveLength(2);
});

test('two taps on one element within 350 ms ask to open it', () => {
  const { tap, names, events } = setup();
  tap(on('a'));
  vi.advanceTimersByTime(349);
  tap(on('a'));
  expect(events.at(-1)).toEqual(['activate', { hit: on('a'), how: 'double-tap', clientX: 0, clientY: 0, at: { x: -100, y: -50 }, target: 'element' }]);
  tap(on('a')); // a third one starts again
  vi.advanceTimersByTime(350);
  tap(on('a')); // too late
  tap(on('b')); // another one
  tap(EMPTY);
  tap(on('b')); // something in between
  expect(names()).toEqual(['tap', 'activate', 'tap', 'tap', 'tap', 'tap', 'tap']);
});

test('a finger that moves more than 8 px pans, also from an element, counted from where it came down', () => {
  const { down, move, up, state, view, events } = setup();
  down(on('a'), 100, 100);
  expect(state().hold).toEqual({ id: 'a', picked: false });
  move(108, 100);
  expect([state().gesture, view().x]).toEqual(['hold', 0]);
  move(109, 100);
  expect([state().gesture, state().hold, view()]).toEqual(['pan', null, { x: 9, y: 0, s: 1 }]);
  vi.advanceTimersByTime(1000); // no pick-up any more
  move(150, 70);
  up(150, 70);
  expect([state().view, state().selection.size, events, state().gesture]).toEqual([{ x: 50, y: -30, s: 1 }, 0, [], null]);
});

test('held for 280 ms an element comes along, from where the finger is by then', () => {
  const { board, down, move, up, state, selection, events } = setup();
  board.select(['b']);
  board.selectLink('arrow');
  down(on('a'), 100);
  move(106);
  vi.advanceTimersByTime(279);
  expect(state().hold).toEqual({ id: 'a', picked: false });
  vi.advanceTimersByTime(1);
  expect([state().gesture, state().hold, selection(), state().selectedLink]).toEqual(['drag', { id: 'a', picked: true }, ['a'], null]);
  move(109);
  expect(state().dragging.size).toBe(0); // 3 px
  move(126, 10);
  expect(board.getTransient().drag).toEqual({ ids: ['a'], dx: 20, dy: 10 });
  down(EMPTY, 300, 300, 2); // another finger changes nothing
  move(350, 350, 2);
  up(350, 350, 2);
  up(126, 10);
  expect(events.map(([, e]) => (e as BoardEvents['commit']).patches)).toEqual([[{ id: 'a', x: 20, y: 10, z: 3, parent: null }]]);
  expect([state().hold, state().gesture]).toEqual([null, null]);
});

test('held and let go in place: selected, but neither moved nor tapped', () => {
  const { down, up, selection, events } = setup();
  down(on('a'), 0);
  vi.advanceTimersByTime(300);
  up(0);
  expect([selection(), events]).toEqual([['a'], []]);
});

test('an element that may not be moved stays put when held; tap and swipe work', () => {
  const { down, move, up, tap, state, names, view } = setup({ policy: { canMove: () => false } });
  down(on('a'), 0);
  expect(state().hold).toBeNull();
  vi.advanceTimersByTime(1000);
  expect(state().gesture).toBe('hold');
  move(20);
  expect(view().x).toBe(20);
  up(20);
  tap(on('a'));
  expect(names()).toEqual(['tap']);
});

test('an element deleted under the finger is not picked up', () => {
  const { board, down, up, state, events } = setup();
  down(on('a'), 0);
  board.removeElements(['a']);
  vi.advanceTimersByTime(280);
  expect([state().gesture, state().hold]).toEqual([null, null]);
  up(0);
  expect(events).toEqual([]);
});

test('held for 550 ms on empty board: the menu, and then the finger does nothing', () => {
  const { board, down, move, up, events, view, selection } = setup();
  board.select(['a']);
  down(EMPTY, 200, 100);
  vi.advanceTimersByTime(549);
  expect(events).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(events).toEqual([['menu', { clientX: 200, clientY: 100, at: { x: 100, y: 50 }, ids: null, how: 'hold', target: 'empty' }]]);
  move(250, 100);
  up(250, 100);
  expect([events.length, view().x, selection()]).toEqual([1, 0, ['a']]);
});

test('two fingers move and zoom at once; the point between them stays between them', () => {
  const { board, down, move, up, state, view, events } = setup();
  down(on('a'), 200, 150);
  down(on('b'), 300, 150, 2); // middle 250, 150: 150, 100 on the board
  expect([state().gesture, state().hold]).toEqual(['pinch', null]);
  vi.advanceTimersByTime(1000);
  move(150, 150);
  move(350, 150, 2);
  expect(view()).toEqual({ x: -150, y: -100, s: 2 });
  expect(board.toWorld(250, 150)).toEqual({ x: 150, y: 100 });
  move(170, 190);
  move(370, 190, 2);
  expect(view()).toEqual({ x: -130, y: -60, s: 2 });
  down(EMPTY, 0, 0, 3); // a third finger changes nothing
  move(50, 50, 3);
  up(50, 50, 3);
  expect(view().s).toBe(2);

  up(170, 190); // the other one goes on moving the board
  expect(state().gesture).toBe('pan');
  move(380, 180, 2);
  expect(view()).toEqual({ x: -120, y: -70, s: 2 });
  down(EMPTY, 280, 180); // and is a pinch again with a new one
  move(330, 180);
  expect(view().s).toBe(1);
  up(330, 180);
  up(380, 180, 2);
  expect([state().gesture, state().view, state().selection.size, events]).toEqual([null, view(), 0, []]);
});

test('a pinch from a pan starts from the view on the screen, and keeps the limits', () => {
  const { down, move, view } = setup();
  down(EMPTY, 100, 50);
  move(140, 50);
  down(EMPTY, 240, 50, 2);
  expect(view()).toEqual({ x: 40, y: 0, s: 1 });
  move(5000, 50, 2);
  expect(view().s).toBe(4);
  move(140, 50, 2); // both on the same spot
  expect(view().s).toBe(0.1);
});

test('a finger on a control or a link does not pan, but makes a pinch with another one', () => {
  const { down, move, up, state, view, events } = setup();
  down({ kind: 'ui' }, 200);
  move(250);
  expect([state().gesture, view().x]).toEqual([null, 0]);
  up(250);
  down({ kind: 'link', id: 'arrow' }, 200);
  expect(state().selectedLink).toBe('arrow');
  move(250);
  expect(view().x).toBe(0);
  down(EMPTY, 350, 0, 2);
  expect(state().gesture).toBe('pinch');
  up(350, 0, 2);
  up(250);
  expect(events).toEqual([]);
});

test('taken away by the browser: no tap, no menu, no move, and the next finger starts afresh', () => {
  const { board, down, move, cancel, state, names } = setup();
  down(on('a'), 0);
  cancel();
  expect([state().gesture, state().hold]).toEqual([null, null]);
  down(on('a'), 0);
  vi.advanceTimersByTime(280);
  move(50);
  cancel();
  expect([state().elements.get('a')!.x, state().hold, state().dragging.size]).toEqual([0, null, 0]);
  down(EMPTY, 0);
  board.destroy();
  vi.runAllTimers();
  expect(names()).toEqual([]);
  const next = setup();
  next.down(EMPTY, 0);
  next.cancel();
  next.tap(on('a'));
  expect(next.names()).toEqual(['tap']);
});

test('a mouse does not get in between while a finger is down', () => {
  const { board, down, up, selection } = setup();
  down(EMPTY, 0);
  board.pointerDown({ pointerId: 9, pointerType: 'mouse', clientX: 0, clientY: 0, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, time: 0 });
  board.startTool('note', { pointerId: 9, pointerType: 'mouse', clientX: 0, clientY: 0, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, time: 0 });
  expect(board.getState().gesture).toBe('hold');
  up(0);
  expect(selection()).toEqual([]);
});

test('a finger never stays down: not when a listener throws, not when its lifting was never told', () => {
  const { board, down, move, up, state } = setup();
  const stop = board.on('commit', () => {
    throw new Error('from the app');
  });
  down(on('a'), 0);
  vi.advanceTimersByTime(280);
  move(20);
  expect(() => up(20)).toThrow('from the app');
  stop();
  down(EMPTY, 0, 0, 2);
  expect(state().gesture).toBe('hold');
  down(EMPTY, 0, 0, 2); // the same finger again
  expect(state().gesture).toBe('hold');
  up(0, 0, 2);
  expect([state().gesture, board.isBusy()]).toEqual([null, false]);
});
