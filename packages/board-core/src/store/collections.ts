// Pure changes to the state's Maps and Sets. Each answers the same object when nothing changed, so the
// store can skip telling anyone, and a new one otherwise. What didn't change is reused, not copied.
import type { BoardElement, Patch, Rect, SelectMode } from '../types.ts';

// The same content, also in objects and lists inside: a reload from the server makes new ones of everything.
export function sameContent(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  // Plain data only. Anything else (a Date, a Map) counts as changed: its content isn't in its keys.
  const kind = Object.getPrototypeOf(a);
  if (kind !== Object.getPrototypeOf(b) || (kind !== Object.prototype && kind !== Array.prototype && kind !== null)) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => Object.hasOwn(a, k) && sameContent(a[k as never], b[k as never]));
}

/** The board after loading it again: elements that come back as they were keep their object. */
export function replaced(elements: ReadonlyMap<string, BoardElement>, list: readonly BoardElement[]): ReadonlyMap<string, BoardElement> {
  const next = new Map<string, BoardElement>();
  for (const el of list) {
    const old = elements.get(el.id);
    next.set(el.id, old && sameContent(old, el) ? old : el); // every field counts, also the app's own
  }
  const ids = [...elements.keys()];
  const same = next.size === ids.length && [...next.values()].every((el, i) => el === elements.get(ids[i]!));
  return same ? elements : next;
}

export function patched(elements: ReadonlyMap<string, BoardElement>, patches: readonly Patch[]): ReadonlyMap<string, BoardElement> {
  let next: Map<string, BoardElement> | null = null;
  for (const patch of patches) {
    const el = (next ?? elements).get(patch.id);
    if (!el) continue;
    // A field given as undefined means "not in this patch", as it does after a trip through JSON.
    const changes = Object.entries(patch).filter(([k, v]) => v !== undefined && el[k as keyof BoardElement] !== v);
    if (!changes.length) continue;
    next ??= new Map(elements);
    next.set(patch.id, { ...el, ...Object.fromEntries(changes) });
  }
  return next ?? elements;
}

export function withoutIds<V>(map: ReadonlyMap<string, V>, ids: Iterable<string>): ReadonlyMap<string, V> {
  let next: Map<string, V> | null = null;
  for (const id of ids) {
    if (!(next ?? map).has(id)) continue;
    next ??= new Map(map);
    next.delete(id);
  }
  return next ?? map;
}

/** Only the ids the board (still) has. */
export function keptIds(set: ReadonlySet<string>, elements: ReadonlyMap<string, unknown>): ReadonlySet<string> {
  const kept = [...set].filter((id) => elements.has(id));
  return kept.length === set.size ? set : new Set(kept);
}

export function keptEntries<V>(map: ReadonlyMap<string, V>, elements: ReadonlyMap<string, unknown>): ReadonlyMap<string, V> {
  return withoutIds(
    map,
    [...map.keys()].filter((id) => !elements.has(id))
  );
}

const sameRect = (a: Rect | undefined, b: Rect) => !!a && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

export function mergedRects(rects: ReadonlyMap<string, Rect>, found: ReadonlyMap<string, Rect>, elements: ReadonlyMap<string, unknown>, replace: boolean): ReadonlyMap<string, Rect> {
  const next = new Map(replace ? [] : rects);
  let changed = false;
  for (const [id, rect] of found) {
    if (!elements.has(id)) continue; // measured just before the element was removed
    const old = rects.get(id);
    const same = sameRect(old, rect);
    next.set(id, same ? old! : rect);
    if (!same) changed = true;
  }
  return changed || next.size !== rects.size ? next : rects;
}

export function selected(selection: ReadonlySet<string>, ids: Iterable<string>, mode: SelectMode, elements: ReadonlyMap<string, unknown>): ReadonlySet<string> {
  const next = new Set(mode === 'replace' ? [] : selection);
  for (const id of new Set(ids)) {
    if (!elements.has(id)) continue;
    if (mode === 'toggle' && next.has(id)) next.delete(id);
    else next.add(id);
  }
  const same = next.size === selection.size && [...next].every((id) => selection.has(id));
  return same ? selection : next;
}
