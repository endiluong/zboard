import { expect, test } from 'vitest';
import { createSpatialIndex, intersects, type Rect } from '@scope/board-core';

const box = (x: number, y: number, w = 240, h = 180): Rect => ({ x, y, w, h });
const found = (ids: string[]) => ids.sort().join();

// Made-up numbers, the same ones every run.
let s = 7;
const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;

test('finds what is there, once, and follows it when it moves or goes', () => {
  const index = createSpatialIndex({ cell: 100 });
  index.set('a', box(0, 0)); // over several buckets
  index.set('b', box(1000, 0));
  expect(index.near(box(0, 0, 250, 250))).toEqual(['a']);
  index.set('a', box(1010, 10));
  expect(index.near(box(0, 0, 250, 250))).toEqual([]);
  expect(found(index.near(box(1000, 0, 50, 50)))).toBe('a,b');
  index.delete('b');
  index.delete('b');
  index.delete('never there');
  expect(index.near(box(1000, 0, 50, 50))).toEqual(['a']);
  expect(index.size()).toBe(1);
});

test('a bucket holds more than what was asked for: only real neighbours come back', () => {
  const index = createSpatialIndex({ cell: 1000 });
  index.set('a', box(0, 0, 100, 100));
  index.set('b', box(500, 500, 100, 100));
  index.set('c', box(5000, 5000, 100, 100));
  expect(index.near(box(0, 0, 100, 100))).toEqual(['a']);
  expect(index.near(box(100, 0, 100, 100))).toEqual([]); // touching edges
  expect(index.near(box(50, 50, 0, 0))).toEqual(['a']);
});

test('left of and above zero, and exactly on a bucket edge', () => {
  const index = createSpatialIndex({ cell: 100 });
  index.set('a', box(-300, -300, 100, 100));
  index.set('b', box(-100, -100, 100, 100));
  expect(index.near(box(-250, -250, 10, 10))).toEqual(['a']);
  expect(index.near(box(-1, -1, 1, 1))).toEqual(['b']);
});

test('one huge element is found everywhere it reaches, and shrinks back', () => {
  const index = createSpatialIndex({ cell: 100 });
  index.set('huge', box(-1e7, -1e7, 2e7, 2e7));
  index.set('a', box(0, 0));
  expect(found(index.near(box(9e6, 9e6, 10, 10)))).toBe('huge');
  expect(found(index.near(box(0, 0, 10, 10)))).toBe('a,huge');
  index.set('huge', box(5000, 0));
  expect(index.near(box(9e6, 9e6, 10, 10))).toEqual([]);
  expect(index.near(box(5000, 0, 10, 10))).toEqual(['huge']);
});

test('gives the same answer as looking at every element, after many random changes', () => {
  const index = createSpatialIndex();
  const all = new Map<string, Rect>();
  for (let round = 0; round < 60; round++) {
    for (let k = 0; k < 40; k++) {
      const id = `c${Math.floor(rand() * 500)}`;
      if (rand() < 0.2) {
        all.delete(id);
        index.delete(id);
      } else {
        const b = box(rand() * 40000 - 20000, rand() * 40000 - 20000, 40 + rand() * (rand() < 0.05 ? 20000 : 600), 40 + rand() * 900);
        all.set(id, b);
        index.set(id, b);
      }
    }
    const size = 10 ** (rand() * 5);
    const area = box(rand() * 40000 - 20000, rand() * 40000 - 20000, size, size);
    expect(found(index.near(area))).toBe(found([...all].filter(([, b]) => intersects(b, area)).map(([id]) => id)));
  }
  expect(index.size()).toBe(all.size);
});

test('a cell size that cannot work is refused', () => {
  expect(() => createSpatialIndex({ cell: 0 })).toThrow('cell 0');
  expect(() => createSpatialIndex({ cell: NaN })).toThrow(RangeError);
});

test('absurdly far out it still answers', () => {
  const index = createSpatialIndex();
  index.set('far', box(1e20, 0));
  index.set('a', box(0, 0));
  expect(index.near(box(0, 0, 10, 10))).toEqual(['a']);
  expect(index.near(box(1e20 - 1e18, 0, 2e18, 10))).toEqual(['far']);
});
