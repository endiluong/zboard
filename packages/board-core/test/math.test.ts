import { expect, test } from 'vitest';
import { bornOrder, boundsOf, edgePoint, intersects, stackOrder } from '@scope/board-core';

const box = { x: 0, y: 0, w: 100, h: 50 };

test('intersects: shared area counts, touching edges do not', () => {
  expect(intersects(box, { x: 99, y: 49, w: 10, h: 10 })).toBe(true);
  expect(intersects(box, { x: 100, y: 0, w: 10, h: 10 })).toBe(false);
  expect(intersects(box, { x: 0, y: 50, w: 10, h: 10 })).toBe(false);
  expect(intersects(box, { x: 200, y: 0, w: 10, h: 10 })).toBe(false);
  expect(intersects(box, { x: 10, y: 10, w: 1, h: 1 })).toBe(true);
  expect(intersects({ x: 10, y: 10, w: 1, h: 1 }, box)).toBe(true);
  // A marquee that hasn't been pulled open yet.
  expect(intersects(box, { x: 10, y: 10, w: 0, h: 0 })).toBe(true);
  expect(intersects(box, { x: 100, y: 10, w: 0, h: 0 })).toBe(false);
});

test('boundsOf: one box around all, null around nothing', () => {
  expect(boundsOf([])).toBeNull();
  expect(boundsOf([box])).toEqual(box);
  expect(boundsOf([box, { x: -40, y: 20, w: 10, h: 200 }])).toEqual({ x: -40, y: 0, w: 140, h: 220 });
  expect(boundsOf(new Map([['a', box]]).values())).toEqual(box);
});

test('edgePoint: arrows start at the side they leave through', () => {
  expect(edgePoint(box, { x: 500, y: 25 })).toEqual({ x: 100, y: 25 });
  expect(edgePoint(box, { x: 50, y: -300 })).toEqual({ x: 50, y: 0 });
  expect(edgePoint(box, { x: 150, y: 75 })).toEqual({ x: 100, y: 50 }); // through the corner
  expect(edgePoint(box, { x: 60, y: 30 })).toEqual({ x: 60, y: 30 }); // inside: no further than the point
  expect(edgePoint(box, { x: 50, y: 25 })).toEqual({ x: 50, y: 25 });
});

test('stacking: by z, then the newer on top, and one just made here is the newest', () => {
  const list = [
    { id: 'new', z: 1 },
    { id: 'top', z: 2, created_at: 1 },
    { id: 'b', z: 1, created_at: 5 },
    { id: 'a', z: 1, created_at: 5 },
    { id: 'old', z: 1, created_at: 2 },
    { id: 'none', z: null, created_at: 9 },
  ];
  expect([...list].sort(stackOrder).map((c) => c.id)).toEqual(['none', 'old', 'a', 'b', 'new', 'top']);
  expect([...list].sort(bornOrder).map((c) => c.id)).toEqual(['top', 'old', 'a', 'b', 'none', 'new']);
});

test('stacking: two just made here have an order too', () => {
  // Infinity - Infinity is NaN, which must fall through to the ids.
  expect(bornOrder({ id: 'a' }, { id: 'b' })).toBe(-1);
  expect(stackOrder({ id: 'b' }, { id: 'a' })).toBe(1);
  expect(stackOrder({ id: 'a' }, { id: 'a' })).toBe(0);
});
