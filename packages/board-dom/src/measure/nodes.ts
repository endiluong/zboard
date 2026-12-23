import type { Board, Rect } from '@scope/board-core';
import { boxIn } from './box.ts';

export interface ElementNodes {
  /** The node an element is drawn in, or null when it went. */
  set(id: string, node: HTMLElement | null): void;
  get(id: string): HTMLElement | null;
}

/**
 * Keeps the nodes the elements are drawn in, and tells the board how big they are: when they come, and each
 * time their size changes. world: the node they are in, once there is one.
 */
export function elementNodes(board: Board, world: () => HTMLElement | null): ElementNodes {
  const nodes = new Map<string, HTMLElement>();
  const ids = new WeakMap<Element, string>();
  // One for all: what changed in a frame reaches the board as one change. It needs no stop: it ends with the nodes.
  let sizes: ResizeObserver | null = null;
  function measure(changed: readonly ResizeObserverEntry[]) {
    const root = world();
    if (!root) return;
    const rects = new Map<string, Rect>();
    for (const { target } of changed) {
      const id = ids.get(target);
      if (id !== undefined && nodes.get(id) === target) rects.set(id, boxIn(root, target as HTMLElement));
    }
    if (rects.size) board.setRects(rects);
  }
  return {
    set(id, node) {
      const old = nodes.get(id);
      if (old === (node ?? undefined)) return;
      sizes ??= new ResizeObserver(measure);
      if (old) sizes.unobserve(old);
      nodes.delete(id);
      if (!node) return;
      nodes.set(id, node);
      ids.set(node, id);
      sizes.observe(node);
    },
    get: (id) => nodes.get(id) ?? null,
  };
}
