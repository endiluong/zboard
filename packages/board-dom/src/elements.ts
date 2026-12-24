import { bornOrder, type BoardElement, type BoardState } from '@scope/board-core';

/** What a canvas draws itself: the elements that aren't inside another one, as they look now, oldest first (see bornOrder). */
export function shownElements({ elements, dragging }: Pick<BoardState, 'elements' | 'dragging'>): BoardElement[] {
  return [...elements.values()]
    .map((el) => dragging.get(el.id) ?? el)
    .filter((el) => !(el.parent && elements.has(el.parent)))
    .sort(bornOrder);
}

/** Where an element's node goes in the world. Without a height its content decides. */
export const elementStyle = ({ x, y, w, h, z }: BoardElement) => ({
  position: 'absolute' as const,
  left: `${x}px`,
  top: `${y}px`,
  width: `${w}px`,
  height: h === null ? undefined : `${h}px`,
  zIndex: z,
});
