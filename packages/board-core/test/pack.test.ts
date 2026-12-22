// Pack tight without a browser: made-up cards, real maths.
import { expect, test } from 'vitest';
import { packTight, unitsOf, type Rect } from '@scope/board-core';

const check = (ok: boolean, name: string, extra?: unknown) => expect(ok, extra === undefined ? name : `${name} (${JSON.stringify(extra)})`).toBe(true);
const GAP = 24;

// Made-up cards, the same ones every run.
let s = 11;
const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
const between = (a: number, b: number) => Math.round(a + rand() * (b - a));
// Apart from each other, far too loosely.
const loose = (n: number, size: (i: number) => { w: number; h: number }): Rect[] => Array.from({ length: n }, (_, i) => ({ x: 300 + (i % 20) * 900 + between(0, 60), y: -200 + Math.floor(i / 20) * 1500 + between(0, 60), ...size(i) }));
const mixed = () => ({ w: between(140, 600), h: between(80, 700) });

const bounds = (rs: Rect[]): Rect => {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};
// Space between two cards: under the gap in both directions means too close (or overlapping).
const apart = (a: Rect, b: Rect) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
const closest = (rs: Rect[]) => {
  let min = Infinity;
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) min = Math.min(min, apart(rs[i]!, rs[j]!));
  return min;
};
// How much of the block is cards, counting the gaps as part of them.
const filled = (rs: Rect[]) => {
  const b = bounds(rs);
  return rs.reduce((t, r) => t + (r.w + GAP) * (r.h + GAP), 0) / ((b.w + GAP) * (b.h + GAP));
};
const pack = (items: Rect[]): Rect[] => packTight(items, GAP).map((p, i) => ({ ...items[i]!, ...p }));

test.each([2, 3, 7, 20, 60])('%i cards: a tight block with even gaps', (n) => {
  const items = loose(n, mixed);
  const out = pack(items);
  const b = bounds(out);
  const was = bounds(items);
  check(closest(out) === GAP, `${n} cards: none closer than the gap, and the closest are exactly the gap apart`, closest(out));
  check(b.x === was.x && b.y === was.y, `${n} cards: the block starts at the top-left corner of the selection`, b);
  if (n >= 7) check(filled(out) > 0.8 && b.w / b.h > 0.7 && b.w / b.h < 2.2, `${n} cards: a tight block, roughly landscape or square`, { filled: filled(out), shape: b.w / b.h });
});

test('packing is repeatable and resizes nothing', () => {
  const items = loose(40, mixed);
  const kept = JSON.stringify(items);
  const a = packTight(items, GAP);
  check(JSON.stringify(a) === JSON.stringify(packTight(items, GAP)), 'the same cards give the same result twice');
  check(JSON.stringify(items) === kept && a.every((p) => Object.keys(p).join() === 'x,y'), 'only places come back: no card is resized');
  const out = pack(items);
  check(JSON.stringify(pack(out)) === JSON.stringify(out), 'packing a packed block again moves nothing');
});

test('equal cards make a full grid in reading order', () => {
  // 12 equal cards: a full grid, in the order they were read.
  const out = pack(Array.from({ length: 12 }, (_, i) => ({ x: i * 900, y: 0, w: 240, h: 180 })));
  const read = [...out.keys()].sort((a, b) => out[a]!.y - out[b]!.y || out[a]!.x - out[b]!.x);
  check(filled(out) === 1, 'equal cards leave no empty space', filled(out));
  check(read.join() === [...out.keys()].join(), 'equal cards keep their reading order', read);
});

test('a picture on its PDF stays there', () => {
  // A picture laid on its PDF, between other cards.
  const items = [...loose(10, mixed), { x: 9000, y: 9000, w: 400, h: 560 }, { x: 9250, y: 9400, w: 300, h: 200 }];
  const out = pack(items);
  const [pdf, pic] = out.slice(10) as [Rect, Rect];
  check(pic.x - pdf.x === 250 && pic.y - pdf.y === 400, 'a picture on its PDF keeps its place on it', [pdf, pic]);
  check(closest([...out.slice(0, 10), bounds([pdf, pic])]) === GAP, 'the two are packed as one card, gap included');
});

test('what moves as one, in long chains and piles', () => {
  // A pile: 30 cards dropped on one spot, one chain of overlaps.
  const pile = Array.from({ length: 30 }, (_, i) => ({ x: i * 24, y: i * 24, w: 240, h: 200 }));
  check(closest(pack(pile)) === GAP, 'a pile of 30 equal cards is spread out and packed', closest(pack(pile)));
  // A row of PDFs touching each other, each with its picture: one long chain, but still pairs.
  const row = Array.from({ length: 8 }, (_, i) => [{ x: i * 380, y: 0, w: 400, h: 560 }, { x: i * 380 + 100, y: 300, w: 200, h: 150 }]).flat();
  const units = unitsOf(row);
  check(units.length === 8 && units.every(([a, b]) => b === a! + 1), 'in a long chain each picture stays with the PDF it lies on', units);
  const out = pack(row);
  check(closest(out.filter((_, i) => i % 2 === 0)) === GAP && out.every((c, i) => i % 2 === 0 || (c.x - out[i - 1]!.x === 100 && c.y - out[i - 1]!.y === 300)), 'and those pairs are packed without overlapping each other');
  // A PDF with many notes on it, side by side.
  const notes = [{ x: 0, y: 0, w: 800, h: 1100 }, ...Array.from({ length: 9 }, (_, i) => ({ x: 20 + (i % 3) * 260, y: 20 + Math.floor(i / 3) * 300, w: 200, h: 150 }))];
  check(unitsOf(notes).length === 1, 'a PDF with nine notes laid on it stays whole', unitsOf(notes));
  // A small card hidden under a bigger one in a pile comes out.
  const hidden = [{ x: 50, y: 50, w: 100, h: 80 }, ...pile];
  check(unitsOf(hidden).some((u) => u.join() === '0'), 'a card buried in a pile comes out');
});

test('one very wide card', () => {
  // One card far wider than the rest.
  const items = [...loose(12, () => ({ w: 240, h: between(100, 300) })), { x: 0, y: 4000, w: 5000, h: 120 }];
  const out = pack(items);
  check(closest(out) === GAP && bounds(out).w === 5000, 'one very wide card fits, and sets the width', bounds(out));
});

test('300 cards are tight and quick', () => {
  const items = loose(300, mixed);
  const t = performance.now();
  const out = pack(items);
  const ms = Math.round(performance.now() - t);
  check(closest(out) === GAP && filled(out) > 0.93, '300 cards: no overlaps, gap kept, tight');
  check(ms < 1000, '300 cards are quick', ms);
});

test('nothing and one card', () => {
  expect(packTight([], GAP)).toEqual([]);
  expect(packTight([{ x: -30, y: 12, w: 240, h: 100 }], GAP)).toEqual([{ x: -30, y: 12 }]);
});
