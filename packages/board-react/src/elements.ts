import { createElement as h, memo, useCallback, useMemo, type ReactNode } from 'react';
import type { Board, BoardElement } from '@scope/board-core';
import { elementStyle, shownElements, type ElementNodes } from '@scope/board-dom';
import { useBoard } from './hooks.ts';

export type RenderElement = (element: BoardElement, state: { selected: boolean }) => ReactNode;
type Shared = { nodes: ElementNodes; renderElement: RenderElement; className?: string };

const Element = memo(function Element({ element, selected, nodes, renderElement, className }: Shared & { element: BoardElement; selected: boolean }) {
  const { id } = element;
  const ref = useCallback((node: HTMLDivElement | null) => nodes.set(id, node), [nodes, id]);
  return h('div', { ref, className, style: elementStyle(element), 'data-element-id': id, 'data-selected': selected || undefined }, renderElement(element, { selected }));
});

/** Every element in its place. Only the ones that changed render again. */
export const Elements = memo(function Elements({ board, ...shared }: Shared & { board: Board }) {
  const elements = useBoard((s) => s.elements, { board });
  const dragging = useBoard((s) => s.dragging, { board });
  const selection = useBoard((s) => s.selection, { board });
  const shown = useMemo(() => shownElements({ elements, dragging }), [elements, dragging]);
  return shown.map((element) => h(Element, { key: element.id, element, selected: selection.has(element.id), ...shared }));
});
