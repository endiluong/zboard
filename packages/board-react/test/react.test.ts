// @vitest-environment happy-dom
import { act, createElement as h, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';
import { createBoard, type BoardElement } from '@scope/board-core';
import { BoardProvider, useBoard, useBoardApi, useBoardEvent } from '@scope/board-react';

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
