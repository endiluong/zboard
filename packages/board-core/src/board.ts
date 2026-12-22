import { DEFAULT_UNDO_LIMIT, limitsFrom } from './config/index.ts';
import { keptIds, keptRects, mergedRects, patched, replaced, selected, withoutIds } from './store/collections.ts';
import { createRouter, NOTHING } from './input/router.ts';
import { createFrames } from './store/frames.ts';
import { createStore } from './store/store.ts';
import { createUndo } from './store/undo.ts';
import type { Board, BoardElement, BoardOptions, View } from './types.ts';
import { clampScale } from './viewport/index.ts';

const START: View = { x: 0, y: 0, s: 1 };
const EMPTY: ReadonlySet<string> = new Set();

/** One board. Make a new one per board id, so undo and selection never carry over to another board. */
export function createBoard(options: BoardOptions = {}): Board {
  const limits = limitsFrom(options.limits);
  const undo = createUndo(options.undoLimit ?? DEFAULT_UNDO_LIMIT);
  // A view that isn't made of numbers would lose the board for good: the old one stays.
  const within = ({ x, y, s }: View, old: View): View => ([x, y, s].every(Number.isFinite) ? { x, y, s: clampScale(s, limits) } : old);

  const store = createStore({
    elements: replaced(new Map(), options.elements ?? []),
    rects: new Map(),
    view: within(options.view ?? START, START),
    selection: EMPTY,
    resizing: EMPTY,
  });
  const frames = createFrames(NOTHING);
  const input = createRouter({ store, limits, policy: options.policy ?? {}, host: options.host, show: frames.set });

  // Rects and selection only ever name elements the board has.
  const setElements = (elements: ReadonlyMap<string, BoardElement>) => {
    const { rects, selection } = store.get();
    store.update({ elements, rects: keptRects(rects, elements), selection: keptIds(selection, elements) });
  };

  return {
    getState: store.get,
    subscribe: store.subscribe,
    on: store.on,
    getTransient: frames.get,
    subscribeFrame: frames.subscribe,

    pointerDown: input.down,
    pointerMove: input.move,
    pointerUp: input.up,
    pointerCancel: (e) => input.cancel(e.pointerId),

    setElements: (list) => setElements(replaced(store.get().elements, list)),
    applyPatches: (patches) => store.update({ elements: patched(store.get().elements, patches) }),
    removeElements: (ids) => setElements(withoutIds(store.get().elements, ids)),
    setRects(found, { replace = false } = {}) {
      const { rects, elements } = store.get();
      store.update({ rects: mergedRects(rects, found, elements, replace) });
    },
    setView(view) {
      const old = store.get().view;
      const next = within(view, old);
      if (next.x !== old.x || next.y !== old.y || next.s !== old.s) store.update({ view: next });
    },

    select(ids, mode = 'replace') {
      const { selection, elements } = store.get();
      store.update({ selection: selected(selection, ids, mode, elements) });
    },
    selectAll() {
      const { selection, elements } = store.get();
      const top = [...elements.values()].filter((el) => !(el.parent && elements.has(el.parent)));
      store.update({ selection: selected(selection, top.map((el) => el.id), 'replace', elements) });
    },
    clearSelection: () => store.get().selection.size && store.update({ selection: EMPTY }),

    undo,
    destroy() {
      input.cancel();
      store.clear();
      frames.clear();
      undo.clear();
    },
  };
}
