import { resizeRects } from '../math/index.ts';
import type { Rect } from '../types.ts';
import type { Gesture } from './gesture.ts';

interface Resize {
  clientX: number;
  /** The widths at the press: every move counts from there, so rounding never adds up. */
  from: ReadonlyMap<string, Pick<Rect, 'w'>>;
}

/**
 * Pulling a resize handle. On a selected element it resizes the whole selection by the same amount; an
 * element inside another one takes its width from that one, so it is left out.
 */
export const resize: Gesture<Resize> = {
  name: 'resize',
  start(e, { hit, button }, { state: { elements, selection }, policy }) {
    if (hit.kind !== 'handle' || hit.handle !== 'resize' || button !== 'main') return null;
    const ids = selection.has(hit.id) ? [...selection] : [hit.id];
    const from = new Map<string, Pick<Rect, 'w'>>();
    for (const id of ids) {
      const el = elements.get(id);
      if (el && !(el.parent && elements.has(el.parent)) && (policy.canResize?.(id, hit.id) ?? true)) from.set(id, { w: el.w });
    }
    return from.size ? { clientX: e.clientX, from } : null;
  },
  begin: (s) => ({ resizing: new Set(s.from.keys()) }),
  move: (e, s, { state, limits }) => ({ transient: { resize: { sizes: resizeRects(s.from, (e.clientX - s.clientX) / state.view.s, limits) } } }),
  end(e, s, { state, limits }) {
    // A press without a move changes nothing, also when the element is narrower than minWidth.
    if (e.clientX === s.clientX) return null;
    const sizes = resizeRects(s.from, (e.clientX - s.clientX) / state.view.s, limits);
    const changed = [...sizes].filter(([id, { w }]) => state.elements.has(id) && w !== s.from.get(id)!.w);
    if (!changed.length) return null;
    const patches = changed.map(([id, { w }]) => ({ id, w }));
    const before = changed.map(([id]) => ({ id, w: s.from.get(id)!.w }));
    return { event: { type: 'commit', data: { kind: 'resize', patches, before } } };
  },
};
