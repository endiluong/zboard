// Mouse and pen, with the steps and numbers of the code zboard had before this package.
import { expect, test, vi } from 'vitest';
import { createBoard, dragSet, type BoardElement, type BoardEvents, type BoardOptions, type Carried, type DropTarget, type Hit, type PointerInput } from '@scope/board-core';

const el = (id: string, more: Partial<BoardElement> = {}): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 200, h: null, z: 0, parent: null, order: null, ...more });
const at = (clientX: number, clientY = 0, more: Partial<PointerInput> = {}): PointerInput => ({ pointerId: 1, pointerType: 'mouse', clientX, clientY, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, time: 0, ...more });
const on = (id: string): Hit => ({ kind: 'element', id });
const EMPTY: Hit = { kind: 'empty' };

function setup(options: BoardOptions = {}) {
  let hit: Hit = EMPTY;
  const drop = { target: null as DropTarget | null, asked: [] as Carried[] };
  const board = createBoard({
    host: {
      hitAt: () => hit,
      canvasRect: () => ({ x: 100, y: 50, w: 1000, h: 800 }),
      estimateSize: ({ w }) => ({ w, h: 100 }),
      findDropTarget(_e, carried) {
        drop.asked.push(carried);
        return drop.target && { ...drop.target };
      },
    },
    elements: [el('a', { z: 1 }), el('b', { x: 300, z: 2 }), el('col', { x: 600, z: 3 }), el('kid', { parent: 'col', order: 5, w: 400 })],
    ...options,
  });
  const events: [string, unknown][] = [];
  for (const type of ['commit', 'connect', 'create', 'menu'] as const) board.on(type, (data) => events.push([type, data]));
  const down = (h: Hit, e: PointerInput) => ((hit = h), board.pointerDown(e));
  const move = (x: number, y = 0, more: Partial<PointerInput> = {}) => board.pointerMove(at(x, y, { button: -1, ...more }));
  const up = (x: number, y = 0, more: Partial<PointerInput> = {}) => board.pointerUp(at(x, y, more));
  const state = board.getState;
  return { board, drop, events, down, move, up, state, selection: () => [...state().selection], commit: () => events.at(-1)![1] as BoardEvents['commit'] };
}

// ---------- selecting ----------
test('a click selects one, Shift, Ctrl or Cmd adds it or takes it out, empty board clears', () => {
  const { down, up, selection, events } = setup();
  const click = (h: Hit, more = {}) => (down(h, at(0, 0, more)), up(0));
  click(on('a'));
  expect(selection()).toEqual(['a']);
  click(on('b'), { shiftKey: true });
  expect(selection()).toEqual(['a', 'b']);
  click(on('a')); // one of several stays with them
  expect(selection()).toEqual(['a', 'b']);
  click(on('a'), { ctrlKey: true });
  click(on('kid'), { metaKey: true });
  expect(selection()).toEqual(['b', 'kid']);
  click({ kind: 'ui', id: 'a' });
  click({ kind: 'handle', id: 'a', handle: 'move' });
  expect(selection()).toEqual(['b', 'kid']);
  click(EMPTY, { shiftKey: true });
  expect(selection()).toEqual(['b', 'kid']);
  click(EMPTY);
  expect(selection()).toEqual([]);
  expect(events).toEqual([]);
});

test('a link is selected instead of elements, and any other press lets it go', () => {
  const { board, down, up, state, selection } = setup();
  board.select(['a']);
  down({ kind: 'link', id: 'arrow' }, at(0));
  expect([state().selectedLink, selection(), state().gesture]).toEqual(['arrow', [], null]);
  up(0);
  down(on('a'), at(0));
  up(0);
  expect(state().selectedLink).toBeNull();
  board.selectLink('arrow');
  board.clearSelection();
  expect([state().selectedLink, selection()]).toEqual([null, []]);
});

// ---------- dragging ----------
test('a drag starts at 4 px; the elements move only at the drop, in one commit', () => {
  const { board, down, move, up, state, commit, events } = setup();
  board.setView({ x: 0, y: 0, s: 0.5 });
  down(on('a'), at(0));
  move(3, 2); // 3.6 px
  expect([state().gesture, state().dragging.size, board.getTransient().drag]).toEqual(['drag', 0, null]);
  move(4);
  const told = vi.fn();
  board.subscribe(told);
  move(10, 5);
  move(21, 7);
  expect(board.getTransient().drag).toEqual({ ids: ['a'], dx: 42, dy: 14 });
  expect(state().dragging.get('a')).toMatchObject({ x: 0, z: 4 }); // on top
  expect(state().elements.get('a')).toMatchObject({ x: 0, z: 1 });
  expect(told).not.toHaveBeenCalled(); // nothing renders per move

  up(21, 7);
  expect(commit()).toEqual({ kind: 'move', dropTarget: null, patches: [{ id: 'a', x: 42, y: 14, z: 4, parent: null }], before: [{ id: 'a', x: 0, y: 0, z: 1, parent: null, order: null }] });
  expect(state().elements.get('a')).toMatchObject({ x: 42, y: 14, z: 4 });
  expect([state().gesture, state().dragging.size, board.getTransient().drag, events.length, told.mock.calls.length]).toEqual([null, 0, null, 1, 1]);
});

test('a click moves nothing, also when the hand shook', () => {
  const { down, move, up, events } = setup();
  down(on('a'), at(0));
  move(3);
  up(3);
  expect(events).toEqual([]);
});

test('the whole selection moves, a Ctrl-click that takes one out holds nothing, a move handle takes its own', () => {
  const { board, down, move, up, commit, events, state } = setup();
  board.select(['b', 'a']);
  down(on('a'), at(0));
  move(10);
  up(10);
  expect(commit().patches.map((p) => [p.id, p.x, p.z])).toEqual([['a', 10, 4], ['b', 310, 5]]);
  down(on('a'), at(0, 0, { ctrlKey: true }));
  expect(state().gesture).toBeNull();
  move(50);
  up(50);
  expect(events).toHaveLength(1);
  down({ kind: 'handle', id: 'a', handle: 'move' }, at(0));
  move(10);
  up(10);
  expect(commit().patches.map((p) => p.id)).toEqual(['a']);
  expect([...state().selection]).toEqual(['b']);
});

test('dragSet: a child moves inside its parent, or comes out of it where it was drawn', () => {
  const elements = new Map([el('col', { z: 3 }), el('kid', { parent: 'col', order: 5, w: 400 }), el('low', { z: 1 }), el('top', { z: 9 })].map((e) => [e.id, e]));
  const rects = new Map([['kid', { x: 610, y: 40, w: 180, h: 90 }]]);
  const set = (...ids: string[]) => [...dragSet(ids, elements, rects).values()].map(({ id, x, w, z, parent }) => [id, x, w, z, parent]);
  expect(set('kid', 'col')).toEqual([['col', 0, 200, 10, null]]);
  expect(set('kid')).toEqual([['kid', 610, 180, 10, null]]);
  expect(set('col', 'low', 'gone')).toEqual([['low', 0, 200, 10, null], ['col', 0, 200, 11, null]]);
  expect(dragSet(['top'], elements, rects).get('top')).toBe(elements.get('top')); // on top already: z stays

  const same = new Map([el('old'), el('new')].map((e) => [e.id, e])); // equal z: 'old' was made earlier, or sorts earlier by id
  const [first, second] = [...same.keys()].sort();
  expect(dragSet([first!], same, new Map()).get(first!)!.z).toBe(1);
  expect(dragSet([second!], same, new Map()).get(second!)!.z).toBe(0);
});

test('a child dropped on the board keeps its own width, and undo knows its place in the parent', () => {
  const { board, down, move, up, commit, state } = setup();
  board.setRects(new Map([['kid', { x: 610, y: 40, w: 180, h: 90 }]]));
  down(on('kid'), at(0));
  move(-10, 20);
  expect(state().dragging.get('kid')).toMatchObject({ x: 610, y: 40, w: 180, parent: null });
  expect(state().elements.get('kid')!.parent).toBe('col');
  up(-10, 20);
  expect(state().elements.get('kid')).toMatchObject({ x: 600, y: 60, w: 400, parent: null });
  board.applyPatches(commit().before);
  expect(state().elements.get('kid')).toEqual(el('kid', { parent: 'col', order: 5, w: 400 }));
});

test('moved by somebody else during the drag: undo goes back to where it was picked up', () => {
  const { board, down, move, up, commit } = setup();
  down(on('a'), at(0));
  move(10);
  board.applyPatches([{ id: 'a', x: 500 }]);
  up(10);
  expect([commit().patches[0]!.x, commit().before[0]!.x]).toEqual([10, 0]);
});

test('dropped on a target: the board changes nothing and says which target', () => {
  const { drop, down, move, up, commit, state } = setup();
  const target = { kind: 'column', id: 'col', index: 1, data: { before: 5 } };
  down(on('a'), at(0));
  move(5);
  expect(drop.asked).toEqual([{ kind: 'elements', ids: new Set(['a']) }]);
  drop.target = target;
  move(10);
  const shown = state().dropTarget;
  expect(shown).toEqual(target);
  move(12);
  expect(state().dropTarget).toBe(shown); // the same place is the same object, so nothing renders
  up(12);
  expect(commit()).toEqual({ kind: 'move', dropTarget: target, patches: [], before: [{ id: 'a', x: 0, y: 0, z: 1, parent: null, order: null }] });
  expect([state().dropTarget, state().elements.get('a')!.x]).toEqual([null, 0]);
});

test('elements that may not be moved: pulling them moves the board, and they are selected', () => {
  const canMove = vi.fn(() => false);
  const { down, move, up, state, selection, events } = setup({ policy: { canMove } });
  down(on('a'), at(0));
  expect([canMove.mock.calls, state().gesture]).toEqual([[[['a']]], 'pan']);
  move(30, 40);
  up(30, 40);
  expect([state().view, selection(), events]).toEqual([{ x: 30, y: 40, s: 1 }, ['a'], []]);
});

test('cancelled, deleted meanwhile, or another pointer: nothing is moved', () => {
  const { board, down, move, up, state, events } = setup();
  down(on('a'), at(0));
  move(50);
  move(90, 0, { pointerId: 2 });
  up(90, 0, { pointerId: 2 });
  down(EMPTY, at(0, 0, { pointerId: 2 }));
  expect([board.getTransient().drag!.dx, [...state().selection]]).toEqual([50, ['a']]);
  board.pointerCancel(at(50));
  expect([state().elements.get('a')!.x, state().gesture, board.getTransient().drag]).toEqual([0, null, null]);
  board.select(['a', 'b']);
  down(on('b'), at(0));
  move(10);
  board.removeElements(['a']);
  expect([...state().dragging.keys()]).toEqual(['b']);
  up(10);
  expect(events.map(([, data]) => (data as BoardEvents['commit']).patches.map((p) => p.id))).toEqual([['b']]);
  down(on('b'), at(0));
  move(10);
  board.removeElements(['b']);
  move(20);
  up(20);
  expect(events).toHaveLength(1);
});

// ---------- the selection box ----------
test('a box selects what it touches, not what sits in another element; Shift adds', () => {
  const { board, down, move, up, state, selection } = setup();
  board.setView({ x: 0, y: 0, s: 0.5 }); // a 0-200, b 300-500, col 600-800, all 0-100 high
  board.setRects(new Map([['kid', { x: 610, y: 20, w: 180, h: 50 }]]));
  down(EMPTY, at(260, 90)); // the canvas starts at 100, 50: this is 320, 80 on the board
  expect(state().marquee).toBeNull();
  move(410, 60); // 620, 20
  expect(state().marquee).toEqual({ x: 260, y: 60, w: 150, h: 30 });
  expect(selection()).toEqual(['b', 'col']); // bottom first
  move(200, 60); // the other way, to 200, 20: only touching the edge of a
  expect(selection()).toEqual(['b']);
  board.removeElements(['b']); // by somebody else, meanwhile
  move(199, 60);
  expect(selection()).toEqual(['a']);
  up(199, 60);
  expect([state().marquee, state().gesture, selection()]).toEqual([null, null, ['a']]);

  down(EMPTY, at(410, 60, { shiftKey: true }));
  move(411, 61);
  expect(selection()).toEqual(['a', 'col']);
  board.pointerCancel(at(411));
  expect([state().marquee, selection()]).toEqual([null, ['a', 'col']]);
  down(EMPTY, at(0));
  expect(selection()).toEqual([]);
});

// ---------- panning and the menu ----------
test('the middle button, Space and the right button pan from anywhere and select nothing', () => {
  const { board, down, move, up, state, selection, events } = setup();
  const pull = (h: Hit, more = {}) => (down(h, at(0, 0, more)), move(-40, 25), up(-40, 25));
  pull(on('a'), { button: 1 });
  expect(state().view).toEqual({ x: -40, y: 25, s: 1 });
  pull({ kind: 'ui', id: 'a' }, { button: 2 });
  board.setSpacePan(true);
  pull({ kind: 'handle', id: 'a', handle: 'resize' });
  board.setSpacePan(false);
  expect(state().view).toEqual({ x: -120, y: 75, s: 1 });
  expect([selection(), state().elements.get('a')!.x, events]).toEqual([[], 0, []]);
  down(on('a'), at(0, 0, { button: 3 }));
  expect(state().gesture).toBeNull();
});

test('a pan renders nothing until it is over', () => {
  const { board, down, move, up, state } = setup();
  down(EMPTY, at(0, 0, { button: 1 }));
  const told = vi.fn();
  board.subscribe(told);
  move(10);
  move(20);
  expect([board.getTransient().view.x, state().view.x, told.mock.calls.length, board.isBusy()]).toEqual([20, 0, 0, true]);
  up(20);
  expect([state().view.x, board.isBusy()]).toEqual([20, false]);
});

test('a right press let go within 4 px opens the menu, for the selection when it is on it', () => {
  const { board, down, move, up, events, selection } = setup();
  const seen = vi.fn();
  board.on('selectionChange', seen);
  const click = (h: Hit, x = 150) => (down(h, at(150, 60, { button: 2, target: 'what was pressed' })), move(x, 60), up(x, 60, { button: 2 }));
  click(EMPTY);
  expect(events.at(-1)).toEqual(['menu', { clientX: 150, clientY: 60, at: { x: 50, y: 10 }, ids: null, how: 'press', target: 'what was pressed' }]);
  click(on('a'), 153);
  expect([(events.at(-1)![1] as BoardEvents['menu']).ids, selection()]).toEqual([['a'], ['a']]);
  board.select(['a', 'b']);
  seen.mockClear();
  click({ kind: 'ui', id: 'b' });
  expect((events.at(-1)![1] as BoardEvents['menu']).ids).toEqual(['a', 'b']);
  expect(seen).not.toHaveBeenCalled();
  click({ kind: 'link', id: 'a' }); // a link's id is no element's
  expect((events.at(-1)![1] as BoardEvents['menu']).ids).toBeNull();
  click(on('a'), 154);
  expect(events).toHaveLength(4);
  down(EMPTY, at(0, 0, { button: 2 }));
  board.pointerCancel(at(0));
  expect(events).toHaveLength(4);
});

test('Ctrl+click is the menu on a Mac and a selecting click elsewhere', () => {
  for (const [platform, menus, chosen] of [['mac', 1, ['a']], ['other', 0, ['b', 'a']]] as const) {
    const { board, down, up, events, selection } = setup({ platform });
    board.select(['b']);
    down(on('a'), at(0, 0, { ctrlKey: true }));
    up(0, 0, { ctrlKey: true });
    expect([events.length, selection()]).toEqual([menus, chosen]);
  }
});

// ---------- links and new elements ----------
test('a line pulled from a handle to another element connects them', () => {
  const { drop, down, move, up, state, events, selection } = setup();
  const pull = (to: string | null) => {
    drop.target = to ? { kind: 'element', id: to } : null;
    down({ kind: 'handle', id: 'a', handle: 'connect' }, at(100, 50));
    move(400, 80);
    const line = state().linkPreview;
    up(400, 80);
    return line;
  };
  expect(pull('b')).toEqual({ from: 'a', x: 300, y: 30 });
  expect(drop.asked).toEqual([{ kind: 'link', from: 'a' }]);
  pull('a');
  pull(null);
  expect([events, state().linkPreview, selection()]).toEqual([[['connect', { from: 'a', to: 'b' }]], null, []]);
});

test('a toolbar button: a click makes one in the middle, a drag of 5 px where it is let go', () => {
  const { board, drop, move, up, state, events } = setup();
  const made = () => events.at(-1)![1];
  board.startTool('note', at(20, 300));
  move(24, 300);
  expect(state().tool).toBeNull();
  up(24, 300);
  expect(made()).toEqual({ type: 'note', how: 'click', at: { x: 500, y: 400 }, dropTarget: null });

  board.startTool('note', at(20, 300));
  move(25, 300);
  drop.target = { kind: 'column', id: 'col', index: 0 };
  move(200, 150);
  expect(state()).toMatchObject({ gesture: 'tool', tool: { type: 'note', clientX: 200, clientY: 150 }, dropTarget: { id: 'col' } });
  expect(drop.asked.at(-1)).toEqual({ kind: 'tool', type: 'note' });
  up(200, 150);
  expect(made()).toEqual({ type: 'note', how: 'drop', at: { x: 100, y: 100 }, dropTarget: drop.target });
  expect(state()).toMatchObject({ gesture: null, tool: null, dropTarget: null });

  board.startTool('note', at(20, 300));
  move(60, 300);
  up(60, 300); // beside the canvas
  board.startTool('note', at(20, 300));
  move(200, 300);
  board.pointerCancel(at(200, 300));
  board.startTool('note', at(20, 300, { button: 2 }));
  up(20, 300, { button: 2 });
  expect(events).toHaveLength(2);
});

// ---------- who may start ----------
test('a pen works as a mouse, and a finger on a handle pulls it at once', () => {
  const { down, move, up, state } = setup();
  const pen = { pointerType: 'pen' as const };
  down(on('a'), at(0, 0, pen));
  move(10, 0, pen);
  up(10, 0, pen);
  expect(state().elements.get('a')!.x).toBe(10);
  const touch = { pointerType: 'touch' as const };
  down({ kind: 'handle', id: 'b', handle: 'move' }, at(0, 0, touch));
  move(10, 0, touch);
  up(10, 0, touch);
  expect(state().elements.get('b')!.x).toBe(310);
});

test('a double click asks to open or edit; on a control it does nothing', () => {
  const { board, down, up, events } = setup();
  const twice = (h: Hit, more = {}) => (down(h, at(150, 60, more)), up(150, 60, more), board.doubleClick(at(150, 60, { target: 'title' })));
  const heard: BoardEvents['activate'][] = [];
  board.on('activate', (e) => heard.push(e));
  twice(on('a'));
  twice({ kind: 'link', id: 'arrow' });
  twice({ kind: 'ui', id: 'a' });
  twice(on('a'), { pointerType: 'touch' }); // the browser's dblclick after a double tap
  expect(heard).toEqual([on('a'), { kind: 'link', id: 'arrow' }].map((hit) => ({ hit, how: 'double-click', clientX: 150, clientY: 60, at: { x: 50, y: 10 }, target: 'title' })));
  expect(events).toEqual([]);
});

test('the app can set its own timings', () => {
  const { down, move, state } = setup({ timings: { dragStart: 20, swipe: undefined } });
  down(on('a'), at(0));
  move(19);
  expect(state().dragging.size).toBe(0);
  move(20);
  expect(state().dragging.size).toBe(1);
  expect(() => createBoard({ timings: { hold: NaN } })).toThrow(RangeError);
});
