import { stackOrder } from '../math/index.ts';
import { selected } from '../store/collections.ts';
import { createSpatialIndex, type SpatialIndex } from '../store/spatial.ts';
import type { BoardState, PointerInput, Rect } from '../types.ts';
import type { Gesture, GestureContext } from './gesture.ts';

interface Marquee {
  press: PointerInput;
  /** Selected at the press; with Shift they stay so. */
  base: readonly string[];
  /** The boxes of what can be selected, and what they were made from. */
  known: { index: SpatialIndex; elements: BoardState['elements']; rects: BoardState['rects'] } | null;
}

// Made once per marquee, so a move looks only at what is near: on a board with thousands that is felt.
function indexOf(s: Marquee, { state: { elements, rects }, boxOf }: GestureContext): SpatialIndex {
  if (s.known?.elements === elements && s.known.rects === rects) return s.known.index;
  const index = createSpatialIndex();
  for (const el of elements.values()) if (!(el.parent && elements.has(el.parent))) index.set(el.id, boxOf(el));
  s.known = { index, elements, rects };
  return index;
}

/** Pulling a box over empty board: what it touches is selected, but nothing that sits inside another element. */
export const marquee: Gesture<Marquee> = {
  name: 'marquee',
  start: (e, { hit, button }, { state }) => (button === 'main' && hit.kind === 'empty' ? { press: e, base: [...state.selection], known: null } : null),
  move(e, s, ctx) {
    const { elements, selection } = ctx.state;
    const [x, y] = [Math.min(s.press.clientX, e.clientX), Math.min(s.press.clientY, e.clientY)];
    const box: Rect = { x, y, w: Math.abs(e.clientX - s.press.clientX), h: Math.abs(e.clientY - s.press.clientY) };
    const area: Rect = { ...ctx.toWorld(x, y), w: box.w / ctx.view.s, h: box.h / ctx.view.s };
    const inside = indexOf(s, ctx).near(area).map((id) => elements.get(id)!).sort(stackOrder);
    return { state: { marquee: box, selection: selected(selection, [...s.base, ...inside.map((el) => el.id)], 'replace', elements) } };
  },
  end: () => null, // what it touched is selected already
};
