// A board of random cards, changed at random from elsewhere while one page moves over it: every card and arrow that
// crosses its screen must be in the page. What is true comes from a second page, far enough out to draw them all.
// SEED (optional) makes another board. Needs a server on ZB_URL started from an empty data dir.
import { api, check, done, launch, login, sleep } from './lib.mjs';
let seed = Number(process.env.SEED || 1);
const R = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
const int = (n) => Math.floor(R() * n), pick = (a) => a[int(a.length)];
const text = () => (R() < 0.5 ? `<p>${'Some words here. '.repeat(1 + int(6))}</p>`.repeat(1 + int(R() < 0.2 ? 90 : 6)) : 'plain words '.repeat(1 + int(R() < 0.2 ? 500 : 15)));
const data = (type) => type === 'note' ? { html: text() } : type === 'todo' ? { title: 'T', items: Array.from({ length: 1 + int(R() < 0.2 ? 70 : 6) }, (_, i) => ({ id: `i${i}${int(1e9)}`, text: 'item words '.repeat(1 + int(6)) })) } : type === 'link' ? { url: 'https://example.com/x', title: 'A title '.repeat(1 + int(8)), description: 'Words of it '.repeat(int(25)) } : type === 'drawing' ? { vw: 100, vh: 100 + int(2500), strokes: [] } : type === 'color' ? { hex: '#aabbcc' } : { title: 'Col' };
const TY = ['note', 'note', 'todo', 'link', 'drawing', 'color', 'column', 'column'];
const spot = () => ({ x: int(6800), y: int(3800) });
const post = async (cards) => (await api('POST', '/api/boards/root/cards', { cards })).cards;
let tops = await post(Array.from({ length: 190 }, () => { const type = pick(TY); return { type, ...spot(), w: 160 + int(200), data: data(type) }; }));
let kids = [];
for (const c of tops.filter((c) => c.type === 'column')) kids.push(...(await post(Array.from({ length: int(12) }, (_, i) => ({ type: pick(['note', 'todo', 'link']), column_id: c.id, sort: i, data: {} })).map((k) => ({ ...k, data: data(k.type) })))));
for (let i = 0; i < 60; i++) { const a = pick([...tops, ...kids]), b = pick([...tops, ...kids]); if (a !== b) await api('POST', '/api/boards/root/arrows', { from_card: a.id, to_card: b.id }); }
const br = await launch();
const { page: B } = await login(br, { width: 1400, height: 1000 });
await B.evaluate(() => localStorage.setItem('zb:view:root', JSON.stringify({ x: 60, y: 60, s: 0.15 }))); await B.reload(); await sleep(1500);
const { page: A } = await login(br, { width: 1180, height: 734 });
const errs = []; A.on('pageerror', (e) => errs.push(e.message));
await sleep(500);
const view = (p) => p.evaluate(() => { const [, x, y = 0, s] = /translate\(([-\d.e]+)px(?:, ([-\d.e]+)px)?\) scale\(([-\d.e]+)\)/.exec(document.querySelector('.world').style.transform).map(Number); return { x, y, s }; });
let bad = 0, looked = 0;
const ROUNDS = 45;
let zoom = 0.45;
for (let n = 0; n < ROUNDS; n++) {
  if (n % 9 === 0) { zoom = pick([0.45, 0.3, 0.22, 0.17, 0.6, 0.9]); await sleep(400); const p = spot(); await A.evaluate((v) => localStorage.setItem('zb:view:root', JSON.stringify(v)), { x: -p.x * zoom, y: -p.y * zoom, s: zoom }); await A.reload(); await A.waitForSelector('.world', { state: 'attached' }); await sleep(900); }
  // some edits from elsewhere, wherever they are
  const patches = Array.from({ length: 8 }, () => { const c = pick([...tops, ...kids]); return R() < 0.3 && !c.column_id ? { id: c.id, ...spot() } : { id: c.id, data: data(c.type) }; });
  await api('PATCH', '/api/cards', { cards: [...new Map(patches.map((p) => [p.id, p])).values()] });
  const col = pick(tops.filter((c) => c.type === 'column')); kids.push(...(await post([{ type: 'note', column_id: col.id, sort: 100 + n, data: { html: text() } }])));
  await sleep(250);
  const goal = spot(), v = await view(A);
  await A.evaluate(async ([dx, dy]) => { for (let i = 0; i < 12; i++) { document.querySelector('.canvas').dispatchEvent(new WheelEvent('wheel', { deltaX: dx / 12, deltaY: dy / 12, bubbles: true, cancelable: true })); await new Promise(requestAnimationFrame); } }, [goal.x * v.s + v.x, goal.y * v.s + v.y]);
  await sleep(350);
  const now = await view(A);
  const truth = await B.evaluate(() => ({ cards: [...document.querySelectorAll('.world > .card')].map((e) => ({ id: e.dataset.cardId, t: e.className, x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight })), arrows: [...document.querySelectorAll('.arrow')].map((g) => { const l = g.querySelector('.arrow-hit'); return { id: g.dataset.arrowId, p: ['x1', 'y1', 'x2', 'y2'].map((k) => +l.getAttribute(k)) }; }) }));
  const has = await A.evaluate(() => ({ cards: [...document.querySelectorAll('.world > .card')].map((e) => e.dataset.cardId), arrows: [...document.querySelectorAll('.arrow')].map((g) => g.dataset.arrowId) }));
  const S = { x1: -now.x / now.s, y1: -now.y / now.s, x2: (1100 - now.x) / now.s, y2: (670 - now.y) / now.s };
  const see = truth.cards.filter((c) => c.x < S.x2 && c.x + c.w > S.x1 && c.y < S.y2 && c.y + c.h > S.y1);
  const crossing = truth.arrows.filter(({ p }) => { for (let i = 0; i <= 200; i++) { const x = p[0] + ((p[2] - p[0]) * i) / 200, y = p[1] + ((p[3] - p[1]) * i) / 200; if (x > S.x1 && x < S.x2 && y > S.y1 && y < S.y2) return true; } return false; });
  const lost = see.filter((c) => !has.cards.includes(c.id)), lostA = crossing.filter((a) => !has.arrows.includes(a.id));
  looked += see.length + crossing.length;
  if (lost.length || lostA.length) { bad++; console.log('round', n, 'zoom', now.s, JSON.stringify({ lost, lostA, S })); }
}
check(!bad && looked > 300, `every card and arrow on the screen is in the page, ${ROUNDS} random places`, JSON.stringify({ bad, looked })); 
check(!errs.length, 'no page errors', errs.join());
await br.close();
done();
