// Board contents fetched ahead (a board card was selected, so it's probably about to be opened)
// or seen earlier in this visit. Opening such a board draws it at once instead of showing an
// empty canvas while the request crosses the network; Board still fetches it fresh right after.
import { api, save } from './api.js';
import { sync } from './saves.js';

const MAX = 30;
const boards = new Map(); // id -> { data, at } | { pending: Promise }

const url = (id) => `/api/boards/${encodeURIComponent(id)}?files=1`;

export function remember(id, data) {
  boards.delete(id); // re-insert so the newest stays last
  boards.set(id, { data, at: Date.now() });
  while (boards.size > MAX) boards.delete(boards.keys().next().value);
}

// Its name and the names of the boards above it, with a new one for board `id`.
const withName = (d, id, title) => {
  const named = (b) => (b?.id === id ? { ...b, title } : b);
  return { ...d, board: named(d.board), breadcrumbs: d.breadcrumbs?.map(named) };
};
let openInfo = null; // a ref: the open board's name and path, kept here when it is left

export function setOpenInfo(ref) {
  openInfo = ref;
}

// Everything kept here gets a board's new name too, so opening one of them never flashes the old one.
function renamed(id, title) {
  if (openInfo?.current) openInfo.current = withName(openInfo.current, id, title);
  for (const hit of boards.values()) {
    if (hit.data) hit.data = { ...withName(hit.data, id, title), cards: hit.data.cards.map((c) => (c.child?.id === id ? { ...c, child: { ...c.child, title } } : c)) };
  }
}

/** Saves a board's new name. Every rename goes through here. */
export async function saveBoardName(id, title) {
  const answer = await save('PATCH', `/api/boards/${id}`, { title });
  renamed(id, title);
  return answer;
}

export const cachedBoard = (id) => boards.get(id)?.data || null;

// Fresh contents; shares a prefetch that is still on its way.
export function fetchBoard(id) {
  const hit = boards.get(id);
  if (hit?.pending) return hit.pending;
  return api('GET', url(id)).then((d) => {
    remember(id, d);
    return d;
  });
}

export function prefetchBoard(id) {
  const hit = boards.get(id);
  if (hit && (hit.pending || Date.now() - hit.at < 5000)) return;
  // Through sync: a save that ends before the board is opened may not be in this answer.
  const pending = sync.load(id, () =>
    api('GET', url(id)).then((d) => {
      remember(id, d);
      return d;
    })
  );
  boards.set(id, { ...hit, pending });
  // A failed prefetch leaves whatever was there before (opening the board reports the error).
  pending.catch(() => {
    const now = boards.get(id);
    if (now?.pending !== pending) return;
    if (now.data) boards.set(id, { data: now.data, at: now.at });
    else boards.delete(id);
  });
}
