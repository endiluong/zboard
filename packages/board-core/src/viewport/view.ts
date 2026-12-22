// The maths of the view: screen = world * s + (x, y). Points are in screen px from the canvas' top-left
// corner, so whoever has a pointer event takes the canvas' place off first. Every function answers a new
// view and changes nothing.
import type { Limits } from '../config/limits.ts';
import type { Point, Rect, View } from '../types.ts';

type ScaleLimits = Pick<Limits, 'minScale' | 'maxScale'>;

export const clampScale = (s: number, { minScale, maxScale }: ScaleLimits): number => Math.min(maxScale, Math.max(minScale, s));

/** The world point under a screen point. */
export const toWorld = (view: View, at: Point): Point => ({ x: (at.x - view.x) / view.s, y: (at.y - view.y) / view.s });

/** Zoomed by a factor; the world point under `at` stays there. */
export function zoomAt(view: View, at: Point, factor: number, limits: ScaleLimits): View {
  const s = clampScale(view.s * factor, limits);
  const k = s / view.s;
  return { s, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k };
}

/** Two fingers: where their middle is, and how far apart they are. */
export interface Fingers {
  middle: Point;
  apart: number;
}

/** The view while pinching, from where it all began: the world point that was between the fingers stays there. */
export function pinch(from: { view: View; fingers: Fingers }, now: Fingers, limits: ScaleLimits): View {
  const { view, fingers } = from;
  const s = clampScale((view.s * now.apart) / fingers.apart, limits);
  const held = toWorld(view, fingers.middle);
  return { s, x: now.middle.x - held.x * s, y: now.middle.y - held.y * s };
}

export interface FitOptions {
  /** Screen px kept free on every side. */
  pad: number;
  minScale: number;
  maxScale: number;
}

/** The view that shows all of `box` in the middle of a canvas of this size. */
export function fit(box: Rect, size: { w: number; h: number }, { pad, ...limits }: FitOptions): View {
  const s = clampScale(Math.min((size.w - pad * 2) / (box.w || 1), (size.h - pad * 2) / (box.h || 1)), limits);
  return { s, x: (size.w - box.w * s) / 2 - box.x * s, y: (size.h - box.h * s) / 2 - box.y * s };
}
