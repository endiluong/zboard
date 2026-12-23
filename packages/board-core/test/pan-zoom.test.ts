import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createBoard, type BoardElement, type BoardHost, type WheelInput } from '@scope/board-core';

const el = (id: string, more: Partial<BoardElement> = {}): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 240, h: null, z: 0, parent: null, order: null, ...more });
const wheel = (more: Partial<WheelInput>): WheelInput => ({ clientX: 0, clientY: 0, deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false, ctrlKey: false, metaKey: false, ...more });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

// The canvas starts 100 px from the left and 50 from the top of the page.
function setup(host: Partial<BoardHost> = {}, elements: BoardElement[] = []) {
  const board = createBoard({ elements, host: { hitAt: () => ({ kind: 'empty' }), canvasRect: () => ({ x: 100, y: 50, w: 1200, h: 800 }), ...host } });
  let told = 0;
  board.subscribe(() => told++);
  return { board, told: () => told, now: () => board.getTransient().view, state: () => board.getState().view };
}

test('a pan moves the board at once, and the state once it stands still', () => {
  const { board, told, now, state } = setup();
  board.panTo(10, 0);
  vi.advanceTimersByTime(100);
  board.panTo(20, 5);
  vi.advanceTimersByTime(100);
  expect([now(), state(), told(), board.isBusy()]).toEqual([{ x: 20, y: 5, s: 1 }, { x: 0, y: 0, s: 1 }, 0, true]);
  vi.advanceTimersByTime(20);
  expect([state(), told(), board.isBusy()]).toEqual([{ x: 20, y: 5, s: 1 }, 1, false]);
  expect(state()).toBe(now());
});

test('letting go ends a pan at once, and only once', () => {
  const { board, told, state } = setup();
  board.endPan();
  board.panTo(10, 0);
  board.endPan();
  board.endPan();
  vi.runAllTimers();
  expect([state().x, told()]).toEqual([10, 1]);
});

test('a step the host has to render reaches the state at once', () => {
  const { board, told, state } = setup({ panNeedsState: (v) => v.x >= 50 });
  board.panTo(40, 0);
  expect(told()).toBe(0);
  board.panTo(50, 0);
  expect([state().x, told(), board.isBusy()]).toEqual([50, 1, false]);
});

test('a zoom in the middle of a pan starts from where the board is', () => {
  const { board, now, state } = setup();
  board.panTo(300, 0);
  const under = board.toWorld(400, 250);
  board.zoomAt(400, 250, 2);
  expect(state()).toBe(now());
  expect([now().s, board.toWorld(400, 250)]).toEqual([2, under]);
  board.zoomBy(0.5); // around the middle of the canvas: 700, 450 on the page
  const middle = board.toWorld(700, 450);
  board.zoomBy(1.5);
  expect(board.toWorld(700, 450).x).toBeCloseTo(middle.x, 6);
  vi.runAllTimers();
  expect(now().s).toBe(1.5);
});

test('a view that changes nothing, or is no view, tells nobody', () => {
  const { board, told, now } = setup();
  const before = now();
  board.setView({ x: 0, y: 0, s: 1 });
  board.panTo(NaN, 0);
  board.setView({ x: 0, y: 0, s: NaN });
  expect([told(), now() === before, board.isBusy()]).toEqual([0, true, false]);
});

test('wheel: pans, sideways with Shift, zooms with Ctrl or Cmd, and counts lines too', () => {
  const { board, now } = setup({ wheelScrollsContent: (e) => e.target === 'text' });
  expect(board.wheel(wheel({ deltaX: 5, deltaY: 30 }))).toBe(true);
  expect(now()).toEqual({ x: -5, y: -30, s: 1 });
  board.wheel(wheel({ deltaY: 30, shiftKey: true }));
  expect(now()).toEqual({ x: -35, y: -30, s: 1 });
  board.wheel(wheel({ deltaY: 3, deltaMode: 1 }));
  expect(now().y).toBe(-78);

  expect(board.wheel(wheel({ deltaY: 30, target: 'text' }))).toBe(false);
  expect(now().y).toBe(-78);
  expect(board.wheel(wheel({ deltaY: -100, ctrlKey: true, target: 'text' }))).toBe(true);
  expect(now().s).toBeCloseTo(Math.exp(0.25), 10);
  board.setView({ x: 0, y: 0, s: 1 });
  board.wheel(wheel({ deltaY: 3, deltaMode: 1, metaKey: true }));
  expect(now().s).toBeCloseTo(Math.exp(-0.15), 10);
});

test('fit: measured boxes first, a guess for the rest, without what sits inside another', () => {
  const { board, state } = setup({ estimateSize: () => ({ w: 400, h: 400 }) }, [el('a'), el('b', { x: 1760, y: 200 }), el('kid', { x: 99999, parent: 'a' })]);
  board.setRects(new Map([['a', { x: 0, y: 0, w: 240, h: 100 }]]));
  board.fit();
  expect(state()).toEqual({ s: 0.5, x: 60, y: 250 }); // 2160 wide in 1080
  board.fit(['a']);
  expect(state()).toEqual({ s: 1, x: 480, y: 350 });
  board.fit(['a'], 375); // 50 of the canvas' 800 px are left for its 100
  expect(state().s).toBe(0.5);
  const before = state();
  board.fit(['gone']);
  expect(state()).toBe(before);
});

test('fit: an element that moved since it was measured counts where it is now', () => {
  const { board, state } = setup({}, [el('a', { x: 1000, y: 500 })]);
  board.setRects(new Map([['a', { x: 0, y: 0, w: 240, h: 100 }]]));
  board.fit(['a']);
  expect(state()).toEqual({ s: 1, x: -520, y: -150 }); // the measured one would give 480, 350
});

test('settle comes once after the last change, and waits for a gesture to end', () => {
  const { board } = setup();
  const settled: number[] = [];
  board.on('settle', ({ view }) => settled.push(view.s));
  board.setView({ x: 0, y: 0, s: 1 }); // where it is already
  vi.runAllTimers();
  expect(settled).toEqual([]);
  board.zoomBy(0.5);
  vi.advanceTimersByTime(300);
  board.panTo(5, 5);
  vi.advanceTimersByTime(349);
  expect(settled).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(settled).toEqual([0.5]);

  const press = { pointerId: 1, pointerType: 'mouse' as const, clientX: 300, clientY: 300, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, time: 0, target: null };
  board.zoomBy(2);
  board.pointerDown(press);
  board.pointerMove({ ...press, clientX: 400 });
  vi.advanceTimersByTime(1000);
  expect([board.isBusy(), settled]).toEqual([true, [0.5]]);
  board.pointerUp({ ...press, clientX: 400 });
  vi.advanceTimersByTime(200);
  expect(settled).toEqual([0.5, 1]);
});

test('destroy stops a pan', () => {
  const { board } = setup();
  board.panTo(10, 0);
  board.destroy();
  expect(vi.getTimerCount()).toBe(0);
});
