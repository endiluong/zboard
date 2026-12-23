// @vitest-environment happy-dom
import { act, createElement as h, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';
import { createBoard, type BoardElement } from '@scope/board-core';
import { pageHost } from '@scope/board-dom';
import { BoardProvider, Canvas, defineElementTypes, Host, Slot, useBoard, useBoardApi, useBoardEvent } from '@scope/board-react';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const el = (id: string): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 240, h: null, z: 0, parent: null, order: null });
const make = () => createBoard({ elements: [el('a'), el('b')] });
function show(node: ReactNode) {
  const box = document.createElement('div');
  const root = createRoot(box);
  act(() => root.render(node));
  return { box, root };
}

test('a component renders again only when its part of the board changes', () => {
  const board = make();
  let renders = 0;
  const Count = () => {
    renders++;
    return useBoard((s) => s.selection.size);
  };
  const { box } = show(h(BoardProvider, { board }, h(Count)));
  expect([box.textContent, renders]).toEqual(['0', 1]);
  act(() => board.applyPatches([{ id: 'a', x: 50 }]));
  expect(renders).toBe(1);
  act(() => board.select(['a', 'b']));
  expect([box.textContent, renders]).toEqual(['2', 2]);
});

test('a selector that makes a new object works with isEqual', () => {
  const board = make();
  let renders = 0;
  const Ids = () => {
    renders++;
    return useBoard((s) => [...s.selection], { isEqual: (a, b) => a.join() === b.join() }).join();
  };
  const { box } = show(h(BoardProvider, { board }, h(Ids)));
  act(() => board.setView({ x: 9, y: 9, s: 1 }));
  expect(renders).toBe(1);
  act(() => board.select(['b']));
  expect([box.textContent, renders]).toEqual(['b', 2]);
});

test('events reach the newest function, and stop with the component', () => {
  const board = make();
  const heard: string[] = [];
  const Listen = ({ name }: { name: string }) => {
    useBoardEvent('selectionChange', ({ ids }) => heard.push(`${name}:${[...ids]}`), { board });
    return null;
  };
  const { root } = show(h(Listen, { name: 'one' }));
  act(() => root.render(h(Listen, { name: 'two' })));
  act(() => board.select(['a']));
  act(() => root.unmount());
  board.select(['b']);
  expect(heard).toEqual(['two:a']);
});

test('outside a provider it says so, unless the board is given', () => {
  const board = make();
  const Api = ({ own }: { own?: typeof board }) => String(useBoardApi(own) === board);
  expect(show(h(Api, { own: board })).box.textContent).toBe('true');
  expect(() => show(h(Api))).toThrow('BoardProvider');
});

test('Canvas shows the view, keeps what is above the board out of the world, and stops with the component', () => {
  const board = make();
  const canvas = { current: null as HTMLDivElement | null };
  const world = { current: null as HTMLDivElement | null };
  const presses: string[] = [];
  const props = { ref: canvas, worldRef: world, classNames: { canvas: 'c', dots: 'd', world: 'w' }, onPointerDown: () => presses.push('down') };
  const { box, root } = show(h(BoardProvider, { board }, h(Canvas, { ...props, layers: h('i') }, h('b'))));
  document.body.append(box);
  expect([canvas.current!.className, world.current!.className, box.querySelector('.w i') !== null, box.querySelector('.c > b') !== null]).toEqual(['c', 'w', true, true]);
  expect(world.current!.style.transform).toBe('translate(0px, 0px) scale(1)');
  act(() => board.setView({ x: 30, y: 40, s: 2 })); // rendered, so drawn at once
  expect(world.current!.style.transform).toBe('translate(30px, 40px) scale(2)');
  expect(box.querySelector<HTMLElement>('.d')!.style.transform).toContain('scale(2)');
  act(() => void canvas.current!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  expect(presses).toEqual(['down']);

  const el = canvas.current!;
  const wheel = () => el.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, cancelable: true }));
  act(() => void wheel());
  expect(board.getTransient().view.y).toBe(30);
  act(() => root.unmount());
  wheel();
  expect([board.getTransient().view.y, canvas.current, world.current]).toEqual([30, null, null]);
  board.destroy();
});

test('Canvas without a grid has no dots', () => {
  const { box } = show(h(Canvas, { board: make(), grid: 0, classNames: { dots: 'd' } }));
  expect(box.querySelector('.d')).toBeNull();
});

test('element types: an app adds its own, and a kind nobody knows still gets drawn', () => {
  const kind = (text: string, width = 200) => ({ Body: () => text, width, bare: false });
  const theirs = { note: kind('note'), link: kind('link', 260) };
  const types = defineElementTypes({ ...theirs, note: { ...theirs.note, bare: true }, map: kind('map', 400) }, kind('?'));
  const drawn = (type: string) => show(h(types.get(type).Body)).box.textContent;
  expect(['note', 'link', 'map', 'from-the-future', 'constructor'].map(drawn)).toEqual(['note', 'link', 'map', '?', '?']);
  expect([types.get('map').width, types.get(undefined).width, types.get('note').bare]).toEqual([400, 200, true]);
});

test('element types: one without a Body or a width is refused by name', () => {
  const ok = { Body: () => null, width: 1 };
  expect(() => defineElementTypes({ note: { ...ok, width: NaN } }, ok)).toThrow('"note" needs a width');
  expect(() => defineElementTypes({ note: { width: 1 } as typeof ok }, ok)).toThrow('"note" has no Body');
  expect(() => defineElementTypes({}, { ...ok, width: 0 })).toThrow('"unknown"');
});

test('a layout puts the parts in their places, in order, and can move or drop one', () => {
  const parts = { zoom: h('i', null, 'zoom'), tools: h('i', null, 'tools'), toast: null };
  const screen = (layout: Record<string, string[]>) => h(Host, { layout, parts }, h('nav', null, h(Slot, { name: 'side' })), h('footer', null, h(Slot, { name: 'bottom' })));
  const { box, root } = show(screen({ side: ['tools'], bottom: ['toast', 'zoom'] }));
  expect(box.innerHTML).toBe('<nav><i>tools</i></nav><footer><i>zoom</i></footer>');
  act(() => root.render(screen({ side: ['zoom', 'tools'] })));
  expect(box.innerHTML).toBe('<nav><i>zoom</i><i>tools</i></nav><footer></footer>');
  expect(() => show(screen({ side: ['clock'] }))).toThrow('"clock" in "side"');
  expect(() => show(h(Slot, { name: 'side' }))).toThrow('inside a <Host>');
});

test('Canvas with renderElement draws every element, drags it, and renders only what changed', () => {
  const canvas = { current: null as HTMLDivElement | null };
  const board = createBoard({ host: pageHost(() => canvas.current), elements: [el('a'), el('b'), { ...el('in'), parent: 'a' }] });
  const drawn: string[] = [];
  const renderElement = ({ id, type }: BoardElement, { selected }: { selected: boolean }) => {
    drawn.push(id);
    return `${type} ${id}${selected ? ' *' : ''}`;
  };
  const { box, root } = show(h(BoardProvider, { board }, h(Canvas, { ref: canvas, classNames: { element: 'e' }, renderElement })));
  document.body.append(box);
  const text = () => [...box.querySelectorAll('.e')].map((e) => e.textContent);
  expect([text(), drawn]).toEqual([['note a', 'note b'], ['a', 'b']]);

  const node = box.querySelector<HTMLElement>('[data-element-id="a"]')!;
  const on = (type: string, clientX: number) => act(() => void node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', clientX, clientY: 0, button: type === 'pointermove' ? -1 : 0 })));
  on('pointerdown', 0);
  on('pointermove', 30);
  on('pointerup', 30);
  expect([node.style.left, node.dataset.selected, text()]).toEqual(['30px', 'true', ['note a *', 'note b']]);
  expect(drawn.filter((id) => id === 'b')).toHaveLength(1);
  act(() => board.removeElements(['a', 'in']));
  expect(text()).toEqual(['note b']);
  act(() => root.unmount());
  board.destroy();
});
