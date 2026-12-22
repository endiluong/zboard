import { expect, test } from 'vitest';
import { DEFAULT_LIMITS, fit, pinch, toWorld, zoomAt, type Point, type View } from '@scope/board-core';

const view: View = { x: 120, y: -80, s: 0.5 };
const toScreen = (v: View, p: Point): Point => ({ x: p.x * v.s + v.x, y: p.y * v.s + v.y });
const close = (a: Point, b: Point) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

test('toWorld undoes the view', () => {
  expect(toWorld(view, { x: 120, y: -80 })).toEqual({ x: 0, y: 0 });
  close(toScreen(view, toWorld(view, { x: 333, y: 444 })), { x: 333, y: 444 });
});

test('zoomAt keeps the point under the pointer, also when it hits a limit', () => {
  const at = { x: 300, y: 200 };
  for (const [factor, s] of [[1.5, 0.75], [100, DEFAULT_LIMITS.maxScale], [0.001, DEFAULT_LIMITS.minScale]] as const) {
    const next = zoomAt(view, at, factor, DEFAULT_LIMITS);
    expect(next.s).toBe(s);
    close(toWorld(next, at), toWorld(view, at));
  }
  expect(view).toEqual({ x: 120, y: -80, s: 0.5 });
});

test('zooming on at the limit moves nothing', () => {
  const most = { x: 7, y: 9, s: DEFAULT_LIMITS.maxScale };
  expect(zoomAt(most, { x: 300, y: 200 }, 2, DEFAULT_LIMITS)).toEqual(most);
});

test('pinch: what was between the fingers stays between them while they spread and move', () => {
  const fingers = { middle: { x: 200, y: 300 }, apart: 100 };
  const now = { middle: { x: 260, y: 280 }, apart: 250 };
  const next = pinch({ view, fingers }, now, DEFAULT_LIMITS);
  expect(next.s).toBe(1.25);
  close(toWorld(next, now.middle), toWorld(view, fingers.middle));
  const far = pinch({ view, fingers }, { ...now, apart: 1 }, DEFAULT_LIMITS);
  expect(far.s).toBe(DEFAULT_LIMITS.minScale);
  close(toWorld(far, now.middle), toWorld(view, fingers.middle));
});

test('fit: the whole box in the middle, with room around it', () => {
  const options = { pad: 60, minScale: 0.1, maxScale: 1 };
  const size = { w: 1200, h: 800 };
  const wide = { x: -500, y: 100, w: 2160, h: 400 };
  const v = fit(wide, size, options);
  expect(v.s).toBe(0.5);
  expect(toScreen(v, { x: -500, y: 300 })).toEqual({ x: 60, y: 400 });
  expect(toScreen(v, { x: 1660, y: 300 })).toEqual({ x: 1140, y: 400 });
  expect(fit({ x: 0, y: 0, w: 10, h: 10 }, size, options)).toEqual({ s: 1, x: 595, y: 395 }); // not blown up
  expect(fit({ x: 0, y: 0, w: 1e6, h: 10 }, size, options).s).toBe(0.1);
  expect(fit({ x: 5, y: 5, w: 0, h: 0 }, size, options).s).toBe(1);
});
