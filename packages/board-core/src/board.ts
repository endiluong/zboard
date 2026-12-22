import { DEFAULT_UNDO_LIMIT, limitsFrom } from './config/index.ts';
import { keptIds, keptRects, mergedRects, patched, replaced, selected, withoutIds } from './store/collections.ts';
import { createRouter } from './input/router.ts';
import { createFrames } from './store/frames.ts';
import { createStore } from './store/store.ts';
import { createUndo } from './store/undo.ts';
import type { Board, BoardElement, BoardOptions, BoardState, View } from './types.ts';
import { createViewport, validView } from './viewport/index.ts';

const START: View = { x: 0, y: 0, s: 1 };
const EMPTY: ReadonlySet<string> = new Set();

/** The elements that aren't inside another one. */
const topLevel = (elements: BoardState['elements']) => [...elements.values()].filter((el) => !(el.parent && elements.has(el.parent)));

/** One board. Make a new one per board id, so undo and selection never carry over to another board. */
export function createBoard(options: BoardOptions = {}): Board {
  const limits = limitsFrom(options.limits);
  const undo = createUndo(options.undoLimit ?? DEFAULT_UNDO_LIMIT);

  const store = createStore({
    elements: replaced(new Map(), options.elements ?? []),
    rects: new Map(),
    view: validView(options.view ?? START, START, limits),
    selection: EMPTY,
    resizing: EMPTY,
  });
  const frames = createFrames({ view: store.get().view, resize: null });
  const viewport = createViewport({ store, frames, limits, host: options.host });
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
    setView: viewport.set,
    panTo: viewport.panTo,
    endPan: viewport.endPan,
    zoomAt: viewport.zoomAt,
    zoomBy: viewport.zoomBy,
    fit(ids, pad) {
      const { elements } = store.get();
      viewport.fit(ids ? ids.flatMap((id) => elements.get(id) ?? []) : topLevel(elements), pad);
    },
    toWorld: viewport.toWorld,
    wheel: viewport.wheel,
    isBusy: () => store.get().resizing.size > 0 || viewport.isPanning(),

    select(ids, mode = 'replace') {
      const { selection, elements } = store.get();
      store.update({ selection: selected(selection, ids, mode, elements) });
    },
    selectAll() {
      const { selection, elements } = store.get();
      store.update({ selection: selected(selection, topLevel(elements).map((el) => el.id), 'replace', elements) });
    },
    clearSelection: () => store.get().selection.size && store.update({ selection: EMPTY }),

    undo,
    destroy() {
      input.cancel();
      viewport.stop();
      store.clear();
      frames.clear();
      undo.clear();
    },
  };
}
