import type { BoardHost, Hit } from '@scope/board-core';

/** What takes its own presses, inside an element or not. */
export const CONTROLS = 'input, textarea, select, button, a, video, [contenteditable="true"]';
const HANDLES = ['resize', 'move', 'connect'] as const;

/**
 * Answers the board's questions from the page, for elements marked with attributes: `data-element-id` on an
 * element (Canvas does that when it draws them), `data-handle="resize"` (or `move`, `connect`) on a handle
 * inside one, and `data-link-id` on a line. canvas: the node the board is in, once there is one.
 */
export function pageHost(canvas: () => HTMLElement | null, { controls = CONTROLS }: { controls?: string } = {}): BoardHost {
  return {
    hitAt({ target }): Hit {
      if (!(target instanceof Element)) return { kind: 'empty' };
      const id = target.closest<HTMLElement>('[data-element-id]')?.dataset.elementId;
      const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle;
      const known = HANDLES.find((h) => h === handle);
      if (known && id !== undefined) return { kind: 'handle', id, handle: known };
      if (target.closest(controls)) return { kind: 'ui', id };
      const link = target.closest<HTMLElement | SVGElement>('[data-link-id]')?.dataset.linkId;
      if (link !== undefined) return { kind: 'link', id: link };
      return id === undefined ? { kind: 'empty' } : { kind: 'element', id };
    },
    canvasRect() {
      const { left = 0, top = 0, width = 0, height = 0 } = canvas()?.getBoundingClientRect() ?? {};
      return { x: left, y: top, w: width, h: height };
    },
  };
}
