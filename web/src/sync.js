// Saving a board: what is on the screen is what the server last said, plus every change that it hasn't
// answered yet. So an older answer, another tab's change or a reload never takes back what was just done here.
// Saves that touch the same card or arrow go one after the other: sent side by side, the older one can reach
// the server last. Others don't wait for each other. One of these serves every board (saves.js): a save goes on
// when its board is left, and coming back must show it. Cards and arrows are both "items" here.

/** An item with a change on it: fields are replaced, `data` and `child` (the board a board card opens) are merged. */
export const patched = (item, p) => ({ ...item, ...p, data: p.data ? { ...item.data, ...p.data } : item.data, ...(p.child && { child: { ...item.child, ...p.child } }) });

export function createSync() {
  let saves = []; // oldest first: { ids, patches, made, gone, earlier, start, ended: its number }
  let ends = 0; // how many saves have ended
  const reads = new Set(); // whole-board loads on their way: { from: ends when it began }

  // The item with the saves on it that it can't have from the server yet. undefined: it is gone.
  function on(item, id, list) {
    for (const s of list) {
      if (s.gone?.has(id)) item = undefined;
      if (s.made?.has(id)) item = s.made.get(id);
      if (item) for (const p of s.patches || []) if (p.id === id) item = patched(item, p);
    }
    const inside = item?.child?.id && on(item.child, item.child.id, list); // the board that a card opens can get a new name too
    return inside && inside !== item.child ? { ...item, child: inside } : item;
  }
  const open = () => saves.filter((s) => !s.ended);
  // Also one that has ended before an earlier save of the same items, which flush can bring about: that one is still
  // laid over what the server says, and would hide it.
  const shows = (s) => !s.ended || s.earlier.some((e) => !e.ended);
  const showing = () => saves.filter(shows);

  // What the answer to this load may not have.
  const missing = (read) => (s) => shows(s) || s.ended > read.from;
  const tidy = () => {
    const needed = [shows, ...[...reads].map(missing)];
    saves = saves.filter((s) => needed.some((is) => is(s)));
  };

  /** A board from the server, { cards, arrows, board, breadcrumbs }, with these saves on it. New items are only added to their own board. */
  function over(board, boardId, list) {
    if (!list.length) return board;
    const made = list.flatMap((s) => (s.made ? [...s.made.values()] : [])).filter((i) => i.board_id === boardId);
    const all = (items, mine) => {
      const known = new Map([...items, ...mine].map((i) => [i.id, i]));
      return [...known.values()].map((i) => on(i, i.id, list)).filter((i) => i && i.board_id === boardId); // gone, or moved away
    };
    const named = (b) => b && on(b, b.id, list); // a new name from the top bar
    return { ...board, board: named(board.board), breadcrumbs: board.breadcrumbs?.map(named), cards: all(board.cards, made.filter((i) => !('from_card' in i))), arrows: all(board.arrows, made.filter((i) => 'from_card' in i)) };
  }

  return {
    /**
     * Saves a change that is already on the screen. send() makes the request; it is called once the earlier saves of
     * the same items have ended, whether they worked or not. When the page closes that is earlier (flush): a send() that
     * can't make its request yet answers null then, and is called again in its turn. A request must end some time
     * (save in api.js), or what comes after it never goes.
     * ids: what it touches: cards, arrows, or a board by its own id. patches: [{ id, ...fields }]. made: new items (Map by id). gone: ids of deleted ones.
     */
    async save({ ids, patches, made, gone }, send) {
      const mine = { ids: new Set(ids), patches, made, gone: gone && new Set(gone) };
      const earlier = (mine.earlier = open().filter((s) => [...mine.ids].some((id) => s.ids.has(id))));
      let worked = false;
      let request;
      let started;
      const early = new Promise((resolve) => (started = resolve));
      mine.start = () => {
        request ??= send();
        if (request) started();
      };
      saves.push(mine);
      mine.answer = (async () => {
        if (earlier.length) await Promise.race([Promise.allSettled(earlier.map((s) => s.answer)), early]);
        try {
          mine.start();
          const answer = await request;
          if (made) for (const item of [answer?.cards, answer?.arrows, answer?.arrow].flat()) if (item) made.set(item.id, item);
          worked = true;
          // Sent side by side, a later one can have been answered first: it is not known below once this has ended.
          const later = saves.slice(saves.indexOf(mine) + 1).filter((s) => s.earlier.includes(mine));
          const now = (items) => items.map((i) => on(i, i.id, later)).filter(Boolean);
          return later.length && answer?.cards ? { ...answer, cards: now(answer.cards), ...(answer.arrows && { arrows: now(answer.arrows) }) } : answer;
        } finally {
          mine.ended = ++ends;
          mine.earlier = earlier.filter((s) => !s.ended);
          // A load that began before this ended may not have it: kept until that is in.
          if (!worked) saves = saves.filter((s) => s !== mine);
          tidy();
        }
      })();
      return mine.answer;
    },
    /** An item from the server as it should show now. undefined: it was deleted here. */
    shown: (item) => on(item, item.id, showing()),
    /** The answer to the save that makes this item, while it is on its way. */
    making: (id) => open().find((s) => s.made?.has(id))?.answer,
    /**
     * Loads a whole board. fetch() answers { cards, arrows, ... }; the same comes back with the saves on it that were
     * made meanwhile, including new items.
     */
    async load(boardId, fetch) {
      const read = { from: ends };
      reads.add(read);
      try {
        return over(await fetch(), boardId, saves.filter(missing(read)));
      } finally {
        reads.delete(read);
        tidy();
      }
    },
    /** The same for a board that was read before, from what is known now. */
    over: (board, boardId) => over(board, boardId, showing()),
    /** Resolves when every save that is on its way now has ended. null: there is none. */
    ended() {
      const now = open();
      return now.length ? Promise.allSettled(now.map((s) => s.answer)) : null;
    },
    /** The page is going away: what still waits for its turn is sent now, before this returns. */
    flush() {
      for (const s of open()) s.start();
    },
  };
}
