// Checks which cards a big board draws (src/culling.js) without a browser.
//   node web/test/culling.mjs
import { cullKeyAt, jumped, stepIn } from '../src/culling.js';

let fails = 0;
const check = (name, ok, got) => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` (${JSON.stringify(got)})`}`);
};

const size = { w: 1200, h: 800 };
const width = (s, count) => {
  const [tile, i0, , i1] = cullKeyAt({ x: 0, y: 0, s }, size, count).split(':').map(Number);
  return (i1 - i0) * tile * s;
};
check('a small board is drawn whole', cullKeyAt({ x: 0, y: 0, s: 0.2 }, size, 150) === 'all');
check('far out, a big board draws less past the screen than one with a few hundred cards', width(0.22, 11000) < width(0.22, 204), [width(0.22, 11000), width(0.22, 204)]);
check('cards in columns count too', cullKeyAt({ x: 0, y: 0, s: 0.22 }, size, 300, 9000) === cullKeyAt({ x: 0, y: 0, s: 0.22 }, size, 9000));
check('close up, both draw the same', width(1, 11000) === width(1, 204));

// 40 x 10 cards; the window moves right by some columns.
const area = { x: 0, y: 0, w: 4000, h: 1000 };
const placeOf = (id) => ({ x: Math.floor(id / 10) * 100, y: (id % 10) * 100, w: 90, h: 90 });
const near = Array.from({ length: 400 }, (_, i) => i);
const had = (n) => new Set(near.slice(0, n));
check('a jump is a window with none of the cards of the last one', jumped([3, 4], [1, 2]) && !jumped([2, 3], [1, 2]));
check('no more than 24 at once, also when none in the window are drawn', stepIn(near, new Set([999]), area, placeOf).length === 24);
check('a few new ones: all at once', stepIn(near, had(395), area, placeOf) === near);
check('none new: the same list', stepIn(near, had(400), area, placeOf) === near);
check('between two turns nothing comes in, unless it is a few', stepIn(near, had(300), area, placeOf, 8).length === 300 && stepIn(near, had(395), area, placeOf, 8) === near && stepIn(near, had(395), area, placeOf, 0).length === 395);
const first = stepIn(near, had(300), area, placeOf);
check('a strip of 100 comes in over more frames, and the old ones stay', first.length === 324 && near.slice(0, 300).every((id) => first.includes(id)), first.length);
check('the ones furthest from the middle come last', !first.some((id) => id >= 340), Math.max(...first));
let now = new Set(near.slice(0, 40));
let frames = 0;
let most = 0;
while (now.size < near.length && frames < 100) {
  const next = stepIn(near, now, area, placeOf);
  most = Math.max(most, next.length - now.size);
  now = new Set(next);
  frames++;
}
check('nearly a whole window: never more than 24 a frame, and all there soon', most === 24 && frames < 25, { most, frames });

if (fails) process.exit(1);
