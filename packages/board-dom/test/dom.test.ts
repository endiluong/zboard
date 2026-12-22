// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from 'vitest';
import { createBoard, type BoardElement } from '@scope/board-core';
import { boxIn, drawResize, pointerInput, sendPointer } from '@scope/board-dom';

const el = (id: string): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 240, h: null, z: 0, parent: null, order: null });
const event = (type: string, clientX: number, more: PointerEventInit = {}) => new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', clientX, clientY: 5, button: type === 'pointermove' ? -1 : 0, ...more });
const nodeOf = (id: string) => document.getElementById(id);
const width = (id: string) => nodeOf(id)!.style.width;

// Frames come when the test says so.
let frames: (() => void)[] = [];
const nextFrame = () => frames.splice(0).forEach((fn) => fn());
beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn));
  vi.stubGlobal('cancelAnimationFrame', (n: number) => n && (frames[n - 1] = () => {}));
  document.body.innerHTML = '<div id="a" style="width: 240px"></div><div id="b" style="width: 240px"></div>';
});
const make = () => createBoard({ host: { hitAt: () => ({ kind: 'handle', id: 'a', handle: 'resize' }) }, elements: [el('a'), el('b')] });

test('a browser event becomes a plain object', () => {
  expect(pointerInput(event('pointerdown', 12, { shiftKey: true, pointerType: 'touch' }))).toMatchObject({ pointerId: 1, pointerType: 'touch', clientX: 12, clientY: 5, button: 0, shiftKey: true, ctrlKey: false });
  expect(pointerInput(event('pointerdown', 0, { pointerType: '' })).pointerType).toBe('mouse');
});

test('a pull from press to release: drawn once per frame, measured once, committed once', () => {
  const board = make();
  const measured: string[] = [];
  const commits: unknown[] = [];
  board.on('commit', (c) => commits.push(c.patches));
  drawResize(board, { nodeOf, onDraw: (ids) => measured.push([...ids].join()) });
  sendPointer(board, event('pointerdown', 0));
  for (const x of [10, 20, 30]) window.dispatchEvent(event('pointermove', x));
  expect([width('a'), frames.length]).toEqual(['240px', 1]);
  nextFrame();
  expect([width('a'), width('b'), measured]).toEqual(['270px', '240px', ['a']]);

  // Let go before the next frame: the last width is there at once.
  window.dispatchEvent(event('pointermove', 50));
  window.dispatchEvent(event('pointerup', 60));
  expect(width('a')).toBe('300px');
  nextFrame();
  expect([width('a'), measured, commits]).toEqual(['300px', ['a', 'a'], [[{ id: 'a', w: 300 }]]]);

  window.dispatchEvent(event('pointermove', 500));
  nextFrame();
  expect(width('a')).toBe('300px');
});

test('a cancel, by the browser or because the board goes, puts the width back', () => {
  for (const how of ['browser', 'app']) {
    const board = make();
    drawResize(board, { nodeOf });
    const stop = sendPointer(board, event('pointerdown', 0));
    window.dispatchEvent(event('pointermove', 80));
    nextFrame();
    expect(width('a')).toBe('320px');
    if (how === 'app') stop();
    else window.dispatchEvent(event('pointercancel', 80));
    expect(width('a')).toBe('240px');
  }
});

test('another pointer is not listened to, and elements that are not drawn are skipped', () => {
  const board = make();
  drawResize(board, { nodeOf: () => null });
  sendPointer(board, event('pointerdown', 0));
  window.dispatchEvent(event('pointermove', 90, { pointerId: 2 }));
  expect(board.getTransient().resize).toBeNull();
  window.dispatchEvent(event('pointermove', 90));
  nextFrame();
  window.dispatchEvent(event('pointerup', 90));
  expect(board.getState().elements.get('a')!.w).toBe(330);
});

test('an app may show another width, and a stopped drawer draws no more', () => {
  const board = make();
  const stop = drawResize(board, { nodeOf, shownWidth: (_, w) => Math.max(w, 300) });
  sendPointer(board, event('pointerdown', 0));
  window.dispatchEvent(event('pointermove', 10));
  nextFrame();
  expect(width('a')).toBe('300px');
  window.dispatchEvent(event('pointermove', 200));
  stop();
  nextFrame();
  expect(width('a')).toBe('300px');
});

test('boxIn adds up the offsets of every parent up to the world', () => {
  const node = (more: object) => Object.defineProperties(document.createElement('div'), Object.fromEntries(Object.entries(more).map(([k, value]) => [k, { value }])));
  const world = node({ offsetLeft: 999, offsetTop: 999 }) as HTMLElement;
  const column = node({ offsetLeft: 100, offsetTop: 50, offsetParent: world });
  const card = node({ offsetLeft: 11, offsetTop: 40, offsetWidth: 258, offsetHeight: 90, offsetParent: column }) as HTMLElement;
  expect(boxIn(world, card)).toEqual({ x: 111, y: 90, w: 258, h: 90 });
});
