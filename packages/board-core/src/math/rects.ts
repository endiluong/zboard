import type { Point, Rect } from '../types.ts';

/** Whether they share some area. Touching edges don't count; a box without a size counts inside another. */
export const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** The smallest box around all of them, or null when there are none. */
export function boundsOf(rects: Iterable<Rect>): Rect | null {
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  let any = false;
  for (const r of rects) {
    any = true;
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  }
  return any ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
}

/** Where a line from the middle of r to a point leaves r; the point itself when it is inside. Arrows end there. */
export function edgePoint(r: Rect, to: Point): Point {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = to.x - cx;
  const dy = to.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  // How far along the line each pair of sides is. A straight line never meets one pair: 1e-9 puts it far away.
  const k = Math.min(Math.abs(r.w / 2 / (dx || 1e-9)), Math.abs(r.h / 2 / (dy || 1e-9)));
  return { x: cx + dx * Math.min(k, 1), y: cy + dy * Math.min(k, 1) };
}
