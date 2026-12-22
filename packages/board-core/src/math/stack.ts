// How top-level elements stack. A host keeps them in the DOM oldest first and never moves them there when z
// changes: moving a node reloads any iframe in it (a playing video would restart on a click). CSS zIndex = z
// does the stacking, and equal z falls back to that DOM order, so the newer one is on top, always the same way.

/** What the orders look at. An app passes its own objects. */
export interface Stackable {
  id: string;
  z?: number | null;
  /** ms. Without one it is the newest: it was just made here and the server hasn't answered yet. */
  created_at?: number | null;
}

/** Oldest first: the order to keep in the DOM. */
export function bornOrder(a: Stackable, b: Stackable): number {
  return (a.created_at ?? Infinity) - (b.created_at ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The order the screen shows, bottom first. Everything that compares, hands out or paints by z uses it. */
export function stackOrder(a: Stackable, b: Stackable): number {
  return (a.z ?? 0) - (b.z ?? 0) || bornOrder(a, b);
}
