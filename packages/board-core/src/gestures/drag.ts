import { dragSet } from '../math/index.ts';
import type { BoardElement, BoardState, DropTarget, Patch, PointerInput } from '../types.ts';
import type { Change, Gesture, GestureContext } from './gesture.ts';

interface Drag {
  press: PointerInput;
  held: readonly string[];
  /** Null until the pointer has moved far enough to be a drag and not a click. */
  moving: { dx: number; dy: number; target: DropTarget | null; before: ReadonlyMap<string, Patch> } | null;
}

/** Back as it was, in every field a drop may change. */
const placeOf = ({ id, x, y, z, parent, order }: BoardElement): Patch => ({ id, x, y, z, parent, order });

function drop({ dx, dy, target, before }: NonNullable<Drag['moving']>, { dragging, elements }: BoardState): Change | null {
  const ids = [...dragging.keys()].filter((id) => elements.has(id)); // one may have been deleted meanwhile
  if (!ids.length) return null;
  const patches = target
    ? []
    : ids.map((id): Patch => {
        const { x, y, z } = dragging.get(id)!;
        return { id, x: Math.round(x + dx), y: Math.round(y + dy), z, parent: null };
      });
  return { event: { type: 'commit', data: { kind: 'move', patches, before: ids.map((id) => before.get(id)!), dropTarget: target } } };
}

/**
 * Moving elements. The state's elements stay as they are until the drop; meanwhile `state.dragging` has them
 * as they should be drawn, and `transient.drag` how far they are.
 */
export const drag: Gesture<Drag> = {
  name: 'drag',
  start: (e, { button, held }, { policy }) => (button === 'main' && held.length && (policy.canMove?.(held) ?? true) ? { press: e, held, moving: null } : null),
  move(e, s, { state, view, timings, dropTargetAt }: GestureContext) {
    const [mx, my] = [e.clientX - s.press.clientX, e.clientY - s.press.clientY];
    if (!s.moving && Math.hypot(mx, my) < timings.dragStart) return null;
    const dragging = s.moving ? state.dragging : dragSet(s.held, state.elements, state.rects);
    const ids = [...dragging.keys()];
    const [dx, dy] = [Math.round(mx / view.s), Math.round(my / view.s)];
    const target = dropTargetAt(e, { kind: 'elements', ids: new Set(ids) });
    // Where they were picked up: undo goes back there, also when another device moved one meanwhile.
    const before = s.moving?.before ?? new Map(ids.map((id) => [id, placeOf(state.elements.get(id)!)]));
    s.moving = { dx, dy, target, before };
    return { state: { dragging, dropTarget: target }, transient: { drag: { ids, dx, dy } } };
  },
  // It lands where it was last drawn, on the target that was last shown.
  end: (_e, { moving }, { state }) => moving && drop(moving, state),
};
