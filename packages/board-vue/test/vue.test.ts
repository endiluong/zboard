// @vitest-environment happy-dom
import { createApp, defineComponent, h, nextTick, shallowRef, type Component } from 'vue';
import { expect, test } from 'vitest';
import { createBoard, type BoardElement } from '@scope/board-core';
import { pageHost } from '@scope/board-dom';
import { BoardCanvas, BoardHost, BoardSlot, provideBoard, useBoard, useBoardApi, useBoardEvent } from '@scope/board-vue';

const el = (id: string): BoardElement => ({ id, type: 'note', x: 0, y: 0, w: 240, h: null, z: 0, parent: null, order: null });
const make = () => createBoard({ elements: [el('a'), el('b')] });
type Board = ReturnType<typeof make>;
function show(root: Component) {
  const box = document.body.appendChild(document.createElement('div'));
  const app = createApp(root);
  const errors: string[] = [];
  app.config.errorHandler = (e) => void errors.push((e as Error).message);
  app.config.warnHandler = () => {};
  app.mount(box);
  return { box, app, errors };
}
const inside = (board: Board, child: Component) => defineComponent({ setup: () => (provideBoard(board), () => h(child)) });

test('a component updates only when its part of the board changes', async () => {
  const board = make();
  let renders = 0;
  const Count = defineComponent(() => {
    const size = useBoard((s) => s.selection.size);
    return () => (renders++, size.value);
  });
  const { box, app } = show(inside(board, Count));
  board.applyPatches([{ id: 'a', x: 50 }]);
  await nextTick();
  expect([box.textContent, renders]).toEqual(['0', 1]);
  board.select(['a', 'b']);
  await nextTick();
  expect([box.textContent, renders]).toEqual(['2', 2]);
  app.unmount();
  board.clearSelection();
  await nextTick();
  expect(renders).toBe(2);
});

test('events stop with the component, and without a board it says so', () => {
  const board = make();
  const heard: string[] = [];
  const { app } = show(defineComponent(() => (useBoardEvent('selectionChange', ({ ids }) => heard.push([...ids].join()), { board }), () => null)));
  board.select(['a']);
  app.unmount();
  board.select(['b']);
  expect(heard).toEqual(['a']);
  expect(show(defineComponent(() => (useBoardApi(), () => null))).errors[0]).toContain('provideBoard');
});

test('BoardCanvas draws the view and every element, drags one, and stops with the component', async () => {
  const canvas = shallowRef<{ canvas: HTMLElement } | null>(null);
  const board = createBoard({ host: pageHost(() => canvas.value?.canvas ?? null), elements: [el('a'), el('b'), { ...el('in'), parent: 'a' }] });
  const drawn: string[] = [];
  const classNames = { canvas: 'c', dots: 'd', world: 'w', element: 'e' };
  const Screen = () =>
    h(BoardCanvas, { board, ref: canvas, classNames }, {
      element: ({ element, selected }: { element: BoardElement; selected: boolean }) => (drawn.push(element.id), `${element.id}${selected ? ' *' : ''}`),
      layers: () => h('i'),
      default: () => h('b'),
    });
  const { box, app } = show(defineComponent(() => Screen));
  const q = (css: string) => box.querySelector<HTMLElement>(css)!;
  const text = () => [...box.querySelectorAll('.e')].map((e) => e.textContent);
  expect([text(), !!q('.w > i'), !!q('.c > b'), q('.w').style.transform]).toEqual([['a', 'b'], true, true, 'translate(0px, 0px) scale(1)']);
  board.setView({ x: 30, y: 40, s: 2 });
  await nextTick();
  expect([q('.w').style.transform, q('.d').style.transform.includes('scale(2)')]).toEqual(['translate(30px, 40px) scale(2)', true]);

  drawn.length = 0;
  const node = q('[data-element-id="a"]');
  const on = (type: string, clientX: number) => node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', clientX, clientY: 0, button: type === 'pointermove' ? -1 : 0 }));
  on('pointerdown', 0);
  on('pointermove', 30);
  on('pointerup', 30);
  await nextTick();
  expect([node.style.left, text(), drawn.includes('b')]).toEqual(['15px', ['a *', 'b'], false]);
  board.removeElements(['a', 'in']);
  await nextTick();
  expect(text()).toEqual(['b']);

  const root = q('.c');
  app.unmount();
  root.dispatchEvent(new WheelEvent('wheel', { deltaY: 10 }));
  expect(board.getTransient().view.y).toBe(40);
  board.destroy();
});

test('a layout puts the slots in their places, in order, and can move one', async () => {
  const layout = shallowRef<Record<string, string[]>>({ side: ['tools'], bottom: ['zoom'] });
  const screen = () =>
    h(BoardHost, { layout: layout.value, parts: ['tools', 'zoom', 'saved'] }, {
      tools: () => h('i', 'tools'),
      zoom: () => h('i', 'zoom'),
      default: () => [h('nav', h(BoardSlot, { name: 'side' })), h('footer', h(BoardSlot, { name: 'bottom' }))],
    });
  const { box, errors } = show(defineComponent(() => screen));
  const text = () => [...box.querySelectorAll('nav, footer')].map((e) => [...e.children].map((c) => c.textContent).join());
  expect(text()).toEqual(['tools', 'zoom']);
  layout.value = { side: ['zoom', 'tools'] };
  await nextTick();
  expect(text()).toEqual(['zoom,tools', '']);
  layout.value = { side: ['saved', 'tools'] }; // saved has no slot now, as with a v-if that is false
  await nextTick();
  expect([text(), errors]).toEqual([['tools', ''], []]);
  layout.value = { side: ['clock'] };
  await nextTick();
  expect(errors[0]).toContain('"clock" in "side"');
  expect(show(defineComponent(() => () => h(BoardSlot, { name: 'side' }))).errors[0]).toContain('inside a <BoardHost>');
});
