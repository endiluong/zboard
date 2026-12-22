import type { Gesture } from './gesture.ts';

/** Pulling a line out of an element's handle to another element. */
export const connect: Gesture<{ from: string }> = {
  name: 'connect',
  start: (_e, { hit, button }, { state }) => (button === 'main' && hit.kind === 'handle' && hit.handle === 'connect' && state.elements.has(hit.id) ? { from: hit.id } : null),
  move: (e, { from }, { toWorld }) => ({ state: { linkPreview: { from, ...toWorld(e.clientX, e.clientY) } } }),
  end(e, { from }, { dropTargetAt }) {
    const to = dropTargetAt(e, { kind: 'link', from })?.id;
    return to !== undefined && to !== from ? { event: { type: 'connect', data: { from, to } } } : null;
  },
};
