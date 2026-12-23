import { computed, defineComponent, h, onBeforeUnmount, onMounted, onUpdated, ref, shallowRef, watch, type PropType, type SlotsType, type VNodeChild } from 'vue';
import type { Board, BoardElement } from '@scope/board-core';
import { connectPage, dotsLayer, drawView, elementNodes, elementStyle, listenWheel, redrawSharp, shownElements, type ElementNodes } from '@scope/board-dom';
import { useBoard } from './composables.ts';
import { useBoardApi } from './context.ts';

type DrawElement = (props: { element: BoardElement; selected: boolean }) => VNodeChild;

const DOT_PX = 1.2;

/** One element in its place. It updates only when the element, or whether it is selected, changed. */
const Element = defineComponent({
  name: 'BoardElement',
  props: {
    element: { type: Object as PropType<BoardElement>, required: true },
    selected: Boolean,
    nodes: { type: Object as PropType<ElementNodes>, required: true },
    draw: { type: Function as PropType<DrawElement>, required: true },
  },
  setup(props) {
    const node = shallowRef<HTMLElement | null>(null);
    const { id } = props.element; // keyed by it, so it stays the same
    onMounted(() => props.nodes.set(id, node.value));
    onBeforeUnmount(() => props.nodes.set(id, null));
    return () => h('div', { ref: node, style: elementStyle(props.element), 'data-element-id': id, 'data-selected': props.selected || undefined }, [props.draw({ element: props.element, selected: props.selected })]);
  },
});

/**
 * The board on the page: it shows the view, listens to the wheel and the pointers, and puts every element in its
 * place. Slots: `element` draws what is in one ({ element, selected }), `layers` moves and zooms with the board above
 * the elements, and the default one stays where it is on the screen. An element inside another one is drawn by that one.
 */
export const BoardCanvas = defineComponent({
  name: 'BoardCanvas',
  props: {
    /** For the component that made the board, which can't inject it. */
    board: { type: Object as PropType<Board> },
    /** The looks are the app's. The canvas must be positioned and clip; the dots and the world must be positioned at its top left with `transform-origin: 0 0`. */
    classNames: { type: Object as PropType<{ canvas?: string; dots?: string; world?: string; element?: string }>, default: () => ({}) },
    /** World px between two dots. 0: no dots. The dots' CSS draws one per tile, `--dot-r` big. */
    grid: { type: Number, default: 24 },
  },
  slots: Object as SlotsType<{ element: { element: BoardElement; selected: boolean }; layers: void; default: void }>,
  setup(props, { slots, expose }) {
    const board = useBoardApi(props.board);
    const canvas = shallowRef<HTMLElement | null>(null);
    const world = shallowRef<HTMLElement | null>(null);
    const dots = shallowRef<HTMLElement | null>(null);
    expose({ canvas, world });
    const size = ref({ w: 1200, h: 800 }); // until it is measured
    const nodes = elementNodes(board, () => world.value);
    const options = { board };
    const view = useBoard((s) => s.view, options);
    const elements = useBoard((s) => s.elements, options);
    const dragging = useBoard((s) => s.dragging, options);
    const selection = useBoard((s) => s.selection, options);
    const shown = computed(() => shownElements({ elements: elements.value, dragging: dragging.value }));

    const startPainter = () => drawView(board, { world: () => world.value, dots: () => dots.value, grid: props.grid || undefined });
    let painter = startPainter();
    watch(() => props.grid, () => {
      painter.stop();
      painter = startPainter();
    });
    onUpdated(() => painter.paint()); // the size of the dots and where they are reach the screen together
    const stops: (() => void)[] = [() => painter.stop()];
    onMounted(() => {
      const el = canvas.value!;
      painter.paint();
      const seen = new ResizeObserver(() => (size.value = { w: el.clientWidth, h: el.clientHeight }));
      seen.observe(el);
      stops.push(listenWheel(board, el), redrawSharp(board, () => world.value), connectPage(board, el, nodes), () => seen.disconnect());
    });
    onBeforeUnmount(() => stops.forEach((stop) => stop()));

    const draw: DrawElement = (el) => slots.element?.(el);
    const dotsStyle = computed(() => {
      const layer = dotsLayer(view.value, size.value, props.grid || 1);
      return { width: `${layer.width}px`, height: `${layer.height}px`, backgroundSize: `${props.grid}px ${props.grid}px`, '--dot-r': `${DOT_PX * layer.dot}px` };
    });
    return () => {
      const { classNames, grid } = props;
      return h('div', { ref: canvas, class: classNames.canvas }, [
        grid ? h('div', { ref: dots, class: classNames.dots, style: dotsStyle.value }) : null,
        h('div', { ref: world, class: classNames.world }, [shown.value.map((element) => h(Element, { key: element.id, class: classNames.element, element, selected: selection.value.has(element.id), nodes, draw })), slots.layers?.()]),
        slots.default?.(),
      ]);
    };
  },
});
