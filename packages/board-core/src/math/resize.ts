import type { Rect } from '../types.ts';

type Width = Pick<Rect, 'w'>;

/** Every width changed by the same number of world px, in whole px and never under minWidth. Heights follow the content. */
export function resizeRects(from: ReadonlyMap<string, Width>, delta: number, { minWidth }: { minWidth: number }): Map<string, Width> {
  return new Map([...from].map(([id, { w }]) => [id, { w: Math.max(minWidth, Math.round(w + delta)) }]));
}
