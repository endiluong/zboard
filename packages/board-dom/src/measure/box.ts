import type { Rect } from '@scope/board-core';

/**
 * An element's box in world px, counted from `world` through every positioned parent. Offsets and not
 * getBoundingClientRect: they don't change with pan, zoom or a card's own animation.
 */
export function boxIn(world: HTMLElement, el: HTMLElement): Rect {
  let x = 0;
  let y = 0;
  for (let e: HTMLElement | null = el; e && e !== world; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
