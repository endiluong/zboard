import type { Hit, Point, PointerInput } from '../types.ts';
import type { Gesture } from './gesture.ts';

interface Pan {
  press: PointerInput;
  /** The view's place at the press. */
  from: Point;
  /** For the menu, when this may still become one. */
  menu: Hit | null;
}

const far = (a: PointerInput, b: PointerInput) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

/**
 * Moving the board: with the middle button, Space or the right button from anywhere, and with the left one on
 * elements that may not be moved. A right press let go in place opens the menu instead.
 */
export const pan: Gesture<Pan> = {
  name: 'pan',
  start(e, { hit, button, held }, { view, policy }) {
    if (button === 'main' && !(held.length && policy.canMove?.(held) === false)) return null;
    return { press: e, from: { x: view.x, y: view.y }, menu: button === 'menu' ? hit : null };
  },
  move: (e, { press, from }) => ({ pan: { x: from.x + e.clientX - press.clientX, y: from.y + e.clientY - press.clientY } }),
  end(e, { press, menu }, { state: { selection, elements }, timings, toWorld }) {
    if (!menu || far(e, press) >= timings.menuSlop) return null;
    const id = 'id' in menu && menu.kind !== 'link' ? menu.id : undefined;
    const on = id !== undefined && elements.has(id) ? id : null;
    const selects = on !== null && !selection.has(on);
    const ids = on === null ? null : selects ? [on] : [...selection];
    const data = { clientX: e.clientX, clientY: e.clientY, at: toWorld(e.clientX, e.clientY), ids, how: 'press' as const, target: press.target };
    return { state: selects ? { selection: new Set([on]) } : {}, event: { type: 'menu', data } };
  },
};
