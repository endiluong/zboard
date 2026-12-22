// Pack tight: fits cards of different sizes together like a puzzle. `!` after an index: the loops around it
// stay inside the list.
import type { Point, Rect } from '../types.ts';

type Size = Pick<Rect, 'w' | 'h'>;
/** One try: a place for each box, and the size of the whole block. */
interface Filled {
  at: Point[];
  w: number;
  h: number;
}
interface Liking {
  big: number;
  tall: number;
  snug: number;
  level: number;
  luck: number;
}

//
// Skyline packing: the block is filled from the top, in two ways. fillSpots takes the lowest free spot and
// picks the card that suits it best; with many cards to pick from it leaves very little empty. fillOrder takes
// the cards in a given order and finds each the spot that wastes least; with a few cards it is often the
// better one. Either way one try rarely fits best, so many are tried and the tightest is kept.

// Cards in one chain of overlaps that still move together as they are. A longer chain is a pile (see unitsOf).
const PILE = 5;
// Width over height of the block: anything in this range is fine, outside it costs.
const SHAPE = { min: 1, max: 1.8 };
// How many tries: many for a few cards, fewer for hundreds, so that it stays quick. A count and not a clock,
// so that the same cards always give the same result.
const TRIES = 3000;
const MIN_TRIES = 60;
const WORK = 2e7; // cards looked at, over all tries of fillSpots
const FEW = 20; // up to this many, fillOrder is tried as well

const covers = (a: Rect, b: Rect): boolean => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;
const shared = (a: Rect, b: Rect): number => (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * (Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const area = (r: Size): number => r.w * r.h;

// What moves as one. Cards that overlap (a picture laid on its PDF) are one unit, also through a card
// between them. More than PILE cards in one such chain are a pile, and only what clearly belongs together
// in it stays so: a card on top of one at least twice its size, with half of itself or more on it, and not
// over another card kept there. Every other card of the pile is let go, to be packed on its own.
// items: { x, y, w, h } each, bottom card first. Returns lists of indexes.
export function unitsOf(items: readonly Rect[]): number[][] {
  const units: number[][] = [];
  const seen = new Set<number>();
  for (let i = 0; i < items.length; i++) {
    if (seen.has(i)) continue;
    seen.add(i);
    const chain = [i];
    for (const a of chain) {
      for (let b = 0; b < items.length; b++) {
        if (seen.has(b) || !covers(items[a]!, items[b]!)) continue;
        seen.add(b);
        chain.push(b);
      }
    }
    if (chain.length <= PILE) {
      units.push(chain);
      continue;
    }
    const kept: [number, ...number[]][] = []; // [the card underneath, ...the cards on it]
    for (const c of chain.sort((a, b) => area(items[b]!) - area(items[a]!) || a - b)) {
      const it = items[c]!;
      const home = kept.find(
        ([base, ...on]) => base < c && area(items[base]!) >= area(it) * 2 && covers(items[base]!, it) && shared(items[base]!, it) >= area(it) / 2 && !on.some((o) => covers(items[o]!, it))
      );
      if (home) home.push(c);
      else kept.push([c]);
    }
    units.push(...kept);
  }
  return units;
}

// Small seeded random numbers (mulberry32).
function seeded(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Place boxes in the given order in a strip W wide. low: how much a low spot counts against wasted space.
function fillOrder(boxes: readonly Size[], order: readonly number[], W: number, low: number): Filled {
  // The skyline, left to right: from sx[i] to sx[i + 1] everything above sy[i] is taken.
  let sx = [0, W];
  let sy = [0];
  const at = new Array<Point>(boxes.length);
  let right = 0;
  let bottom = 0;
  for (const b of order) {
    const { w, h } = boxes[b]!;
    let best = Infinity;
    let bx = 0;
    let by = 0;
    const spot = (x: number, first: number) => {
      let y = 0;
      let under = 0;
      for (let k = first; k < sy.length && sx[k]! < x + w; k++) {
        if (sy[k]! > y) y = sy[k]!;
        under += (Math.min(sx[k + 1]!, x + w) - Math.max(sx[k]!, x)) * sy[k]!;
      }
      const cost = y * w - under + (y + h) * W * low;
      if (cost < best || (cost === best && (y < by || (y === by && x < bx)))) {
        best = cost;
        bx = x;
        by = y;
      }
    };
    // Against the left end of each step, and against the right end.
    for (let i = 0; i < sy.length; i++) {
      if (sx[i]! + w <= W) spot(sx[i]!, i);
      const x = sx[i + 1]! - w;
      if (x < 0) continue;
      let first = i;
      while (sx[first]! > x) first--;
      spot(x, first);
    }
    at[b] = { x: bx, y: by };
    right = Math.max(right, bx + w);
    bottom = Math.max(bottom, by + h);
    const nx: number[] = [];
    const ny: number[] = [];
    const step = (x: number, y: number) => {
      if (ny.length && ny[ny.length - 1] === y) return;
      nx.push(x);
      ny.push(y);
    };
    let placed = false;
    for (let i = 0; i < sy.length; i++) {
      if (sx[i]! < bx) step(sx[i]!, sy[i]!);
      if (!placed && sx[i + 1]! > bx) {
        step(bx, by + h);
        placed = true;
      }
      if (sx[i + 1]! > bx + w) step(Math.max(sx[i]!, bx + w), sy[i]!);
    }
    nx.push(W);
    sx = nx;
    sy = ny;
  }
  return { at, w: right, h: bottom };
}

// Fill the lowest spot first, with the card that suits it best. like: how much it counts that a card is big
// or tall, leaves no strip beside it, or ends level with a neighbour; luck varies the choice between tries.
function fillSpots(boxes: readonly Size[], W: number, like: Liking, rand: () => number): Filled {
  const at = new Array<Point>(boxes.length);
  const left = boxes.map((_, i) => i);
  const maxArea = Math.max(...boxes.map(area));
  const maxH = Math.max(...boxes.map((b) => b.h));
  const minW = Math.min(...boxes.map((b) => b.w));
  const worth = boxes.map((b) => like.big * Math.sqrt(area(b) / maxArea) + like.tall * (b.h / maxH) + like.luck * rand());
  const sky = [{ x: 0, y: 0, w: W }]; // left to right, neighbours never level
  let right = 0;
  let bottom = 0;
  while (left.length) {
    let i = 0;
    for (let k = 1; k < sky.length; k++) if (sky[k]!.y < sky[i]!.y) i = k;
    const spot = sky[i]!;
    const wallL = i > 0 ? sky[i - 1]!.y : Infinity;
    const wallR = i + 1 < sky.length ? sky[i + 1]!.y : Infinity;
    let best = -Infinity;
    let pick = -1;
    for (let k = 0; k < left.length; k++) {
      const b = boxes[left[k]!]!;
      const over = spot.w - b.w;
      if (over < 0) continue;
      let score = worth[left[k]!]!;
      // A strip too narrow for any card is lost for good, and worse the wider it is.
      if (over) score -= like.snug * (over < minW ? 0.3 + over / minW : 0.3);
      if (spot.y + b.h === wallL || spot.y + b.h === wallR) score += like.level;
      if (score > best) {
        best = score;
        pick = k;
      }
    }
    if (pick < 0) {
      spot.y = Math.min(wallL, wallR); // nothing fits here: left empty
    } else {
      const id = left[pick]!;
      const { w, h } = boxes[id]!;
      left[pick] = left[left.length - 1]!;
      left.pop();
      // Against the higher neighbour (or the block's left edge), so what stays free is easy to reach.
      const toRight = wallL < wallR && wallR < Infinity;
      const x = toRight ? spot.x + spot.w - w : spot.x;
      const rest = { x: toRight ? spot.x : x + w, y: spot.y, w: spot.w - w };
      const top = { x, y: spot.y + h, w };
      at[id] = { x, y: spot.y };
      right = Math.max(right, x + w);
      bottom = Math.max(bottom, top.y);
      sky.splice(i, 1, ...(!rest.w ? [top] : toRight ? [rest, top] : [top, rest]));
    }
    for (let k = sky.length - 1; k > 0; k--) {
      if (sky[k]!.y !== sky[k - 1]!.y) continue;
      sky[k - 1]!.w += sky[k]!.w;
      sky.splice(k, 1);
    }
  }
  return { at, w: right, h: bottom };
}

// Pack boxes ({ w, h } each) into one block with the gap between them. Returns a { x, y } for each, from 0, 0.
function packBoxes(sizes: readonly Size[], gap: number): Point[] {
  const n = sizes.length;
  if (!n) return [];
  const boxes = sizes.map((s) => ({ w: s.w + gap, h: s.h + gap }));
  const total = boxes.reduce((s, b) => s + area(b), 0);
  const widest = Math.max(...boxes.map((b) => b.w));
  const rand = seeded(n);
  const pick = (k: number) => Math.floor(rand() * k);
  // Smallest block wins; one that is too long or too tall counts as bigger than it is.
  const cost = (r: Size) => {
    const shape = r.w / r.h;
    return r.w * r.h * Math.max(1, SHAPE.min / shape, shape / SHAPE.max) ** 0.75;
  };
  const anyWidth = () => Math.max(widest, Math.sqrt(total * (0.9 + rand() * 1.1)));
  const tries = Math.min(TRIES, Math.max(MIN_TRIES, Math.ceil(WORK / (n * (n + 20)))));

  // Each way: first all kinds of settings, then small changes to the best one so far.
  let spots: { at: Point[]; W: number; like: Liking; cost: number } | null = null;
  for (let t = 0; t < tries; t++) {
    const near = (v: number, d: number) => v * (1 - d + rand() * d * 2);
    const b = t > tries / 2 ? spots : null;
    const W = Math.max(widest, Math.round(b ? near(b.W, 0.03) : anyWidth()));
    const like: Liking = b
      ? { big: near(b.like.big, 0.2), tall: near(b.like.tall, 0.2), snug: near(b.like.snug, 0.2), level: near(b.like.level, 0.2), luck: near(b.like.luck, 0.5) }
      : { big: rand() * 2, tall: rand(), snug: rand() * 3, level: rand() * 0.6, luck: rand() * 0.4 };
    const r = fillSpots(boxes, W, like, rand);
    const c = cost(r);
    if (!spots || c < spots.cost) spots = { at: r.at, W, like, cost: c };
  }
  if (n > FEW) return spots!.at; // there is always a first try

  const by = (f: (b: Size) => number) => boxes.map((_, i) => i).sort((a, b) => f(boxes[b]!) - f(boxes[a]!) || a - b);
  const starts = [by(area), by((b) => b.h), by((b) => b.w), by((b) => Math.max(b.w, b.h))];
  let best: { at: Point[]; order: number[]; W: number; low: number; cost: number } | null = null;
  for (let t = 0; t < tries; t++) {
    let order: number[];
    let W: number;
    let low: number;
    if (!best || t < tries / 3) {
      order = starts[t % starts.length]!;
      W = Math.ceil(anyWidth());
      if (rand() < 0.5) W = Math.max(widest, order.reduce((w, i) => (w + boxes[i]!.w <= W ? w + boxes[i]!.w : w), 0)); // just wide enough for a full row
      low = 0.02 + rand() * 0.3;
    } else {
      ({ W, low } = best);
      order = [...best.order];
      for (let k = 1 + pick(3); k > 0; k--) order.splice(pick(n), 0, ...order.splice(pick(n), 1));
      if (rand() < 0.3) W = Math.max(widest, Math.round(W * (0.94 + rand() * 0.12)));
      if (rand() < 0.2) low = 0.02 + rand() * 0.3;
    }
    const r = fillOrder(boxes, order, W, low);
    const c = cost(r);
    if (!best || c <= best.cost) best = { at: r.at, order, W, low, cost: c };
  }
  return best!.cost <= spots!.cost ? best!.at : spots!.at;
}

// Where each card goes. items: { x, y, w, h } each, bottom card first; nothing is resized. Returns a
// { x, y } for each item, in a block that starts at their top-left corner. The shape of the block depends
// only on the sizes, and cards of one size take their places in reading order, so packing again moves nothing.
export function packTight(items: readonly Rect[], gap: number): Point[] {
  const units = unitsOf(items).map((ids) => {
    const x = Math.min(...ids.map((i) => items[i]!.x));
    const y = Math.min(...ids.map((i) => items[i]!.y));
    return { ids, x, y, w: Math.max(...ids.map((i) => items[i]!.x + items[i]!.w)) - x, h: Math.max(...ids.map((i) => items[i]!.y + items[i]!.h)) - y };
  });
  const reading = (a: Point, b: Point) => a.y - b.y || a.x - b.x;
  units.sort((a, b) => b.w - a.w || b.h - a.h || reading(a, b) || a.ids[0]! - b.ids[0]!);
  const spots = packBoxes(units, gap);
  const x0 = Math.min(...units.map((u) => u.x));
  const y0 = Math.min(...units.map((u) => u.y));
  const out = new Array<Point>(items.length);
  for (let i = 0; i < units.length; ) {
    let j = i;
    while (j < units.length && units[j]!.w === units[i]!.w && units[j]!.h === units[i]!.h) j++;
    const same = spots.slice(i, j).sort(reading);
    for (const s of same) {
      const u = units[i++]!;
      for (const id of u.ids) out[id] = { x: items[id]!.x - u.x + x0 + s.x, y: items[id]!.y - u.y + y0 + s.y };
    }
  }
  return out;
}
