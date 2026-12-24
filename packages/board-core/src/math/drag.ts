import type { BoardElement, Rect } from '../types.ts';
import { stackOrder } from './stack.ts';

/**
 * The elements that move when these are dragged, as to draw them meanwhile, bottom first:
 * - one whose parent is dragged too is left out: it moves along inside it;
 * - one dragged without its parent comes out of it, where and as wide as it was drawn there;
 * - all come on top of the board, in the order they had among themselves. What is on top already keeps its z,
 *   so moving the top element about doesn't count z up for ever.
 */
export function dragSet(ids: Iterable<string>, elements: ReadonlyMap<string, BoardElement>, rects: ReadonlyMap<string, Rect>): Map<string, BoardElement> {
  const held = new Set(ids);
  const moving = [...held]
    .flatMap((id) => elements.get(id) ?? [])
    .filter((el) => !(el.parent && held.has(el.parent)))
    .sort(stackOrder);
  let top = 0;
  for (const el of elements.values()) top = Math.max(top, el.z);
  const lowest = moving[0];
  const above = (el: BoardElement) => stackOrder(el, lowest!) > 0 && !held.has(el.id); // also one with the same z, but newer
  const onTop = moving.every((el, i) => el.z === top - moving.length + 1 + i) && ![...elements.values()].some(above);
  return new Map(
    moving.map((el, i) => {
      const z = onTop ? el.z : top + 1 + i;
      if (!el.parent || !elements.has(el.parent)) return [el.id, z === el.z ? el : { ...el, z }];
      const { x, y, w } = rects.get(el.id) ?? el;
      return [el.id, { ...el, x, y, w, z, parent: null }];
    })
  );
}
