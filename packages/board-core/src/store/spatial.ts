import { intersects } from '../math/rects.ts';
import type { Rect } from '../types.ts';

/**
 * World px. About four notes to a bucket at zboard's sizes: much smaller and one element sits in many
 * buckets, much bigger and every look goes through elements that are far away.
 */
const DEFAULT_CELL = 1024;
/** An element over more buckets than this is kept apart and looked at every time: a few are cheaper so. */
const MOST_CELLS = 64;
/** Buckets are numbered row by row. Two far apart may share a number: that costs a look, never a wrong answer. */
const ROW = 2 ** 26;

/** Finds the elements near a place without going through the whole board. */
export interface SpatialIndex {
  /** Adds an element, or moves it. */
  set(id: string, box: Rect): void;
  delete(id: string): void;
  /** The ids whose box shares some area with this one, each once, in no particular order. */
  near(area: Rect): string[];
  size(): number;
}

interface Entry {
  box: Rect;
  /** The buckets it is in; null when it is kept apart. */
  cells: number[] | null;
}

/** A grid of buckets: each knows the elements that reach into it. */
export function createSpatialIndex({ cell = DEFAULT_CELL }: { cell?: number } = {}): SpatialIndex {
  if (!(cell > 0)) throw new RangeError(`index: cell ${cell} must be above 0`);
  const entries = new Map<string, Entry>();
  const buckets = new Map<number, Set<string>>();
  const large = new Set<string>();

  /** The buckets under a box, or null when they are more than `most`. */
  function cellsOf({ x, y, w, h }: Rect, most: number): number[] | null {
    const i0 = Math.floor(x / cell);
    const j0 = Math.floor(y / cell);
    const i1 = Math.floor((x + w) / cell);
    const j1 = Math.floor((y + h) / cell);
    // So far out that adding one to a bucket's number changes nothing: counting through them would never end.
    if (![i0, j0, i1, j1].every(Number.isSafeInteger)) return null;
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > most) return null;
    const cells: number[] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells.push(j * ROW + i);
    return cells;
  }

  function remove(id: string, { cells }: Entry) {
    if (!cells) return void large.delete(id);
    for (const c of cells) {
      const bucket = buckets.get(c);
      bucket?.delete(id);
      if (!bucket?.size) buckets.delete(c);
    }
  }

  return {
    set(id, box) {
      const old = entries.get(id);
      const cells = cellsOf(box, MOST_CELLS);
      entries.set(id, { box, cells });
      // Most moves stay within the same buckets.
      if (old && old.cells?.length === cells?.length && (old.cells ?? []).every((c, i) => c === cells![i])) return;
      if (old) remove(id, old);
      if (!cells) return void large.add(id);
      for (const c of cells) {
        const bucket = buckets.get(c);
        if (bucket) bucket.add(id);
        else buckets.set(c, new Set([id]));
      }
    },
    delete(id) {
      const old = entries.get(id);
      if (!old) return;
      entries.delete(id);
      remove(id, old);
    },
    near(area) {
      // Zoomed far out there are more buckets than elements: then going through the elements is quicker.
      const cells = cellsOf(area, entries.size);
      const maybe = cells ? new Set([...large, ...cells.flatMap((c) => [...(buckets.get(c) ?? [])])]) : entries.keys();
      return [...maybe].filter((id) => intersects(entries.get(id)!.box, area));
    },
    size: () => entries.size,
  };
}
