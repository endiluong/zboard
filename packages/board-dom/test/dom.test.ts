// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createBoard, type BoardElement } from '@scope/board-core';
import { boxIn, connectPage, dotsAt, dotsLayer, drawDrag, drawResize, drawView, elementNodes, elementStyle, followPointers, listenWheel, pageHost, pointerInput, redrawSharp, shownElements } from '@scope/board-dom';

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
const make = () => createBoard({ host: { hitAt: () => ({ kind: 'handle', id: 'a', handle: 'resize' }), canvasRect: () => ({ x: 0, y: 0, w: 1000, h: 800 }) }, elements: [el('a'), el('b')] });

// A press on the handle of a, with the board listening to the page.
let stops: (() => void)[] = [];
afterEach(() => stops.splice(0).forEach((stop) => stop()));
const press = (board: ReturnType<typeof make>) => {
  stops.push(followPointers(board));
  board.pointerDown(pointerInput(event('pointerdown', 0)));
};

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
  press(board);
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

test('every pointer on the page reaches the board, the presses only when the host gives them', () => {
  const board = make();
  const seen: string[] = [];
  const stop = followPointers(board, (e) => seen.push(e.type));
  window.dispatchEvent(event('pointermove', 50));
  board.pointerDown(pointerInput(event('pointerdown', 0)));
  window.dispatchEvent(event('pointermove', 20));
  window.dispatchEvent(event('pointerup', 30));
  expect(board.getState().elements.get('a')!.w).toBe(270);
  board.pointerDown(pointerInput(event('pointerdown', 0)));
  window.dispatchEvent(event('pointercancel', 30));
  expect([board.getState().elements.get('a')!.w, board.isBusy()]).toEqual([270, false]);
  stop();
  window.dispatchEvent(event('pointermove', 50));
  expect(seen).toEqual(['pointermove', 'pointermove', 'pointerup', 'pointercancel']);
});

test('a cancel, by the browser or because the board goes, puts the width back', () => {
  for (const how of ['browser', 'app']) {
    const board = make();
    drawResize(board, { nodeOf });
    press(board);
    window.dispatchEvent(event('pointermove', 80));
    nextFrame();
    expect(width('a')).toBe('320px');
    if (how === 'app') board.pointerCancel(pointerInput(event('pointercancel', 80)));
    else window.dispatchEvent(event('pointercancel', 80));
    expect(width('a')).toBe('240px');
  }
});

test('another pointer is not listened to, and elements that are not drawn are skipped', () => {
  const board = make();
  drawResize(board, { nodeOf: () => null });
  press(board);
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
  press(board);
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

test('the view is drawn once per frame, or at once when asked, and never twice', () => {
  const world = nodeOf('a')!;
  const dots = nodeOf('b')!;
  const board = make();
  const view = drawView(board, { world: () => world, dots: () => dots, grid: 24 });
  view.paint();
  expect(world.style.transform).toBe('translate(0px, 0px) scale(1)');
  board.panTo(10, 0);
  board.panTo(30, 50);
  expect([world.style.transform, frames.length]).toEqual(['translate(0px, 0px) scale(1)', 1]);
  nextFrame();
  expect(world.style.transform).toBe('translate(30px, 50px) scale(1)');
  expect(dots.style.transform).toBe('translate(-18px, -22px) scale(1)');

  board.setView({ x: 1, y: 2, s: 2 });
  view.paint(); // the host rendered
  world.style.transform = 'none';
  nextFrame();
  expect(world.style.transform).toBe('none');
  board.panTo(5, 5);
  view.stop();
  nextFrame();
  expect(world.style.transform).toBe('none');
  board.destroy();
});

test('the dots slide by less than one gap and keep their distance on screen', () => {
  for (const s of [0.1, 0.17, 0.4, 1, 3]) {
    const { scale, transform } = dotsAt({ x: -12345, y: 678, s }, 24);
    const [x, y] = transform.match(/-?[\d.]+(?=px)/g)!.map(Number);
    for (const v of [x!, y!]) expect(v <= 0 && v >= -24 * scale).toBe(true);
    if (s < 1) expect(24 * scale >= 16.9 && 24 * scale <= 34).toBe(true);
  }
});

test('the dots cover the canvas at every zoom, and their layer changes only in steps', () => {
  const seen = new Set<string>();
  for (let s = 0.1; s < 4; s *= 1.01) {
    const view = { x: -5, y: 9, s };
    const layer = dotsLayer(view, { w: 1000, h: 700 }, 24);
    const { scale } = dotsAt(view, 24);
    expect((layer.width - 24) * scale >= 1000 && (layer.height - 24) * scale >= 700).toBe(true); // it starts up to one gap outside
    expect(layer.dot * scale > 0.69 && layer.dot * scale < 1.42).toBe(true); // about as big on screen
    seen.add(JSON.stringify(layer));
  }
  expect(seen.size).toBeLessThan(8);
});

test('after a zoom the world is drawn again at the new scale, but not after a pan', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const world = nodeOf('a')!;
  const board = make();
  const stop = redrawSharp(board, () => world);
  board.panTo(50, 0);
  vi.runAllTimers();
  board.setView({ x: 0, y: 0, s: 1.02 });
  vi.runAllTimers();
  expect([world.style.willChange, frames.length]).toEqual(['', 0]);
  board.setView({ x: 0, y: 0, s: 2 });
  vi.runAllTimers();
  expect(world.style.willChange).toBe('auto');
  nextFrame();
  expect(world.style.willChange).toBe('auto');
  nextFrame();
  expect(world.style.willChange).toBe('');

  board.setView({ x: 0, y: 0, s: 1 });
  vi.runAllTimers();
  stop();
  expect(world.style.willChange).toBe('');
  board.destroy();
  vi.useRealTimers();
});

test('the wheel moves the board, and the page only when the board leaves it alone', () => {
  const box = nodeOf('a')!;
  const text = box.appendChild(document.createElement('p'));
  const board = createBoard({ host: { hitAt: () => ({ kind: 'empty' }), canvasRect: () => ({ x: 0, y: 0, w: 100, h: 100 }), wheelScrollsContent: (e) => e.target === text } });
  const stop = listenWheel(board, box);
  const wheel = (on: HTMLElement) => {
    const e = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
    on.dispatchEvent(e);
    return e.defaultPrevented;
  };
  expect([wheel(box), board.getTransient().view.y]).toEqual([true, -40]);
  expect([wheel(text), board.getTransient().view.y]).toEqual([false, -40]);
  stop();
  expect([wheel(box), board.getTransient().view.y]).toEqual([false, -40]);
  board.destroy();
});

test('pageHost reads what a press is on from the attributes on the page', () => {
  document.body.innerHTML = `<div id="c"><div data-element-id="a"><p id="text">x</p><button id="b"></button><i id="h" data-handle="resize"></i><i id="odd" data-handle="fly"></i></div>
    <svg><g data-link-id="l"><path id="line"/></g></svg><i id="lost" data-handle="resize"></i><button id="out"></button></div>`;
  const host = pageHost(() => nodeOf('c'));
  const at = (id: string) => host.hitAt({ ...pointerInput(event('pointerdown', 0)), target: document.getElementById(id) });
  expect(at('text')).toEqual({ kind: 'element', id: 'a' });
  expect(at('b')).toEqual({ kind: 'ui', id: 'a' });
  expect(at('h')).toEqual({ kind: 'handle', id: 'a', handle: 'resize' });
  expect(at('odd')).toEqual({ kind: 'element', id: 'a' });
  expect(at('line')).toEqual({ kind: 'link', id: 'l' });
  expect([at('c'), at('lost')]).toEqual([{ kind: 'empty' }, { kind: 'empty' }]);
  expect(at('out')).toEqual({ kind: 'ui', id: undefined });
  expect(host.hitAt({ ...pointerInput(event('pointerdown', 0)), target: null })).toEqual({ kind: 'empty' });
  expect(pageHost(() => null).canvasRect()).toEqual({ x: 0, y: 0, w: 0, h: 0 });
});

test('a whole drag on a page: drawn once per frame, one commit, and nothing left behind', () => {
  const canvas = document.body;
  canvas.innerHTML = '<div id="a" data-element-id="a"></div><div id="b" data-element-id="b"></div>';
  const board = createBoard({ host: pageHost(() => canvas), elements: [el('a'), el('b')] });
  const nodes = elementNodes(board, () => canvas);
  for (const id of ['a', 'b']) nodes.set(id, nodeOf(id));
  const commits: unknown[] = [];
  board.on('commit', ({ kind, patches }) => commits.push(kind, patches));
  const stop = connectPage(board, canvas, nodes);
  const on = (type: string, x: number, more = {}) => nodeOf('a')!.dispatchEvent(event(type, x, { bubbles: true, cancelable: true, ...more }));
  on('pointerdown', 0);
  on('pointermove', 20);
  on('pointermove', 40);
  expect([nodeOf('a')!.style.translate ?? '', frames.length]).toEqual(['', 1]);
  nextFrame();
  expect([nodeOf('a')!.style.translate, nodeOf('b')!.style.translate ?? '']).toEqual(['40px 0px', '']);
  on('pointerup', 40);
  expect([nodeOf('a')!.style.translate, commits]).toEqual(['', ['move', [{ id: 'a', x: 40, y: 0, z: 1, parent: null }]]]);

  // The right button and the middle one are the board's, not the browser's.
  expect([on('pointerdown', 0, { button: 1 }), on('contextmenu', 0)]).toEqual([false, false]);
  on('pointerup', 0, { button: 1 });
  const field = nodeOf('a')!.appendChild(document.createElement('input'));
  expect(field.dispatchEvent(event('contextmenu', 0, { bubbles: true, cancelable: true }))).toBe(true); // paste, spelling
  stop();
  on('pointerdown', 0);
  expect(board.isBusy()).toBe(false);
});

test('a drag that is stopped half way puts the elements back on the page', () => {
  const board = createBoard({ host: { hitAt: () => ({ kind: 'element', id: 'a' }), canvasRect: () => ({ x: 0, y: 0, w: 100, h: 100 }) }, elements: [el('a')] });
  const stop = drawDrag(board, nodeOf);
  press(board);
  window.dispatchEvent(event('pointermove', 30));
  nextFrame();
  expect(nodeOf('a')!.style.translate).toBe('30px 0px');
  stop();
  expect(nodeOf('a')!.style.translate).toBe('');
});

test('elementNodes tells the board the size of what is drawn, and forgets what went', () => {
  let tell: (entries: { target: Element }[]) => void = () => {};
  const watched = new Set<Element>();
  vi.stubGlobal('ResizeObserver', class {
    constructor(fn: typeof tell) {
      tell = fn;
    }
    observe = (node: Element) => watched.add(node);
    unobserve = (node: Element) => watched.delete(node);
  });
  const board = make();
  const node = Object.defineProperties(document.createElement('div'), { offsetWidth: { value: 240 }, offsetHeight: { value: 70 } });
  const nodes = elementNodes(board, () => document.body);
  nodes.set('a', node);
  nodes.set('a', node);
  tell([{ target: node }]);
  expect(board.getState().rects.get('a')).toEqual({ x: 0, y: 0, w: 240, h: 70 });
  board.setRects(new Map(), { replace: true });
  nodes.set('a', null);
  tell([{ target: node }]); // it was already on its way
  expect([board.getState().rects.size, watched.size, nodes.get('a')]).toEqual([0, 0, null]);
  vi.unstubAllGlobals();
});

test('what a canvas draws: no elements inside another, the dragged ones as they look, oldest first', () => {
  const list = [{ ...el('new'), created_at: 2 }, { ...el('old'), created_at: 1 }, { ...el('in'), parent: 'old' }, { ...el('lost'), parent: 'gone' }];
  const elements = new Map(list.map((e) => [e.id, e]));
  const shown = shownElements({ elements, dragging: new Map([['in', { ...el('in'), z: 9 }]]) });
  expect(shown.map((e) => e.id)).toEqual(['old', 'new', 'in', 'lost']);
  expect(elementStyle({ ...el('a'), x: 5, h: 30, z: 2 })).toEqual({ position: 'absolute', left: '5px', top: '0px', width: '240px', height: '30px', zIndex: 2 });
  expect(elementStyle(el('a')).height).toBeUndefined();
});
