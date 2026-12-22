import type { DropTarget, PointerInput, Rect } from '../types.ts';
import type { Gesture } from './gesture.ts';

interface Tool {
  type: string;
  press: PointerInput;
  /** Null until the pointer has moved far enough to be a drag and not a click. */
  moving: { target: DropTarget | null } | null;
}

const inside = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** Making an element from a toolbar button: a click puts it in the middle of the screen, a drag where it is let go. */
export const tool = (type: string): Gesture<Tool> => ({
  name: 'tool',
  start: (e) => ({ type, press: e, moving: null }),
  move(e, s, { timings, dropTargetAt }) {
    if (!s.moving && Math.hypot(e.clientX - s.press.clientX, e.clientY - s.press.clientY) < timings.toolStart) return null;
    const target = dropTargetAt(e, { kind: 'tool', type });
    s.moving = { target };
    return { state: { tool: { type, clientX: e.clientX, clientY: e.clientY }, dropTarget: target } };
  },
  end(e, { moving }, { canvasRect, toWorld }) {
    const canvas = canvasRect();
    if (!moving) return { event: { type: 'create', data: { type, how: 'click', at: toWorld(canvas.x + canvas.w / 2, canvas.y + canvas.h / 2), dropTarget: null } } };
    if (!inside(canvas, e.clientX, e.clientY)) return null; // let go beside the board: changed their mind
    return { event: { type: 'create', data: { type, how: 'drop', at: toWorld(e.clientX, e.clientY), dropTarget: moving.target } } };
  },
});
