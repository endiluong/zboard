// Saving a board: what is on the screen is what the server last said, plus every change that it hasn't
// answered yet. So an older answer, another tab's change or a reload never takes back what was just done here.
// Saves that touch the same card or arrow go one after the other: sent side by side, the older one can reach
// the server last. Others don't wait for each other. Cards and arrows are both "items" here.

/** An item with a change on it: fields are replaced, `data` and `child` (the board a board card opens) are merged. */
export const patched = (item, p) => ({ ...item, ...p, data: p.data ? { ...item.data, ...p.data } : item.data, ...(p.child && { child: { ...item.child, ...p.child } }) });

export function createSync() {
  let saves = []; // oldest first: { ids, patches, made, gone, start, ended }
  let reads = 0; // whole-board loads on their way

  // The item with the saves on it that it can't have from the server yet. undefined: it is gone.
  function on(item, id, list) {
    for (const s of list) {
      if (s.gone?.has(id)) item = undefined;
      if (s.made?.has(id)) item = s.made.get(id);
      if (item) for (const p of s.patches || []) if (p.id === id) item = patched(item, p);
    }
    return item;
  }
  const open = () => saves.filter((s) => !s.ended);

  return {
    /**
     * Saves a change that is already on the screen. send() makes the request; it is called once the earlier saves of
     * the same items have ended, whether they worked or not.
     * ids: what it touches. patches: [{ id, ...fields }]. made: new items (Map by id). gone: ids of deleted ones.
     */
    async save({ ids, patches, made, gone }, send) {
      const mine = { ids: new Set(ids), patches, made, gone: gone && new Set(gone) };
      const earlier = open().filter((s) => [...mine.ids].some((id) => s.ids.has(id)));
      let worked = false;
      let request;
      let started;
      const early = new Promise((resolve) => (started = resolve));
      mine.start = () => {
        request ??= send();
        started();
      };
      saves.push(mine);
      mine.answer = (async () => {
        if (earlier.length) await Promise.race([Promise.allSettled(earlier.map((s) => s.answer)), early]);
        try {
          mine.start();
          const answer = await request;
          if (made) for (const item of [answer?.cards, answer?.arrows, answer?.arrow].flat()) if (item) made.set(item.id, item);
          worked = true;
          return answer;
        } finally {
          mine.ended = true;
          // A load that began before this ended may not have it: kept until that is in.
          if (!worked || !reads) saves = saves.filter((s) => s !== mine);
        }
      })();
      return mine.answer;
    },
    /** An item from the server as it should show now. undefined: it was deleted here. */
    shown: (item) => on(item, item.id, open()),
    /** The answer to the save that makes this item, while it is on its way. */
    making: (id) => open().find((s) => s.made?.has(id))?.answer,
    /**
     * Loads the whole board. fetch() answers { cards, arrows, ... }; the same comes back with the saves on it that were
     * made meanwhile, including new items.
     */
    async load(fetch) {
      reads++;
      try {
        const board = await fetch();
        const all = (items, key) => {
          const ids = new Set(items.map((i) => i.id));
          const news = saves.flatMap((s) => (s.made ? [...s.made.values()] : [])).filter((i) => 'from_card' in i === (key === 'arrows') && !ids.has(i.id));
          for (const i of news) ids.add(i.id);
          const from = new Map(items.map((i) => [i.id, i]));
          return saves.length ? [...ids].map((id) => on(from.get(id), id, saves)).filter(Boolean) : items;
        };
        return { ...board, cards: all(board.cards, 'cards'), arrows: all(board.arrows, 'arrows') };
      } finally {
        if (!--reads) saves = open();
      }
    },
    /** The page is going away: what still waits for its turn is sent now, before this returns. */
    flush() {
      for (const s of open()) s.start();
    },
  };
}
