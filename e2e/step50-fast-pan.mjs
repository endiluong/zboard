// Engine step 3: panning moves the board without a React render per step (web/src/Board.jsx, useFastPan).
// Checks what that could leave behind: the dots, the bars that float over the board, cards coming into
// view, the saved view, renders and zooms in the middle of a pan, and the layer redraw after a zoom.
// It passes on the old render-every-step code too. Needs a server on ZB_URL.
import { api, BASE, check, done, launch, login, sleep } from './lib.mjs';

await api('GET', '/api/me');
const newBoard = async (title) => (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title, x: 40, y: 40 }] })).cards[0].data.boardId;
const small = await newBoard('Fast pan');
const big = await newBoard('Fast pan, many cards');
const [note, sub] = (
  await api('POST', `/api/boards/${small}/cards`, {
    cards: [
      { type: 'note', x: 400, y: 300, w: 240, data: { html: '<p>Follow me</p>' } },
      { type: 'board', title: 'Sub', x: 800, y: 300 },
    ],
  })
).cards;
await api('POST', `/api/boards/${big}/cards`, {
  cards: Array.from({ length: 900 }, (_, i) => ({ type: 'note', x: (i % 30) * 280, y: Math.floor(i / 30) * 200, w: 240, data: { html: `<p>note ${i}</p>` } })),
});

const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const open = async (id) => {
  await page.goto(`${BASE}/#/b/${id}`);
  await page.reload();
  await page.waitForSelector('.world [data-card-id]');
  await sleep(600);
};
const view = () =>
  page.evaluate(() => {
    const m = new DOMMatrix(document.querySelector('.world').style.transform);
    return { x: m.e, y: m.f, s: m.a };
  });
const near = (a, b, d = 1.5) => Math.abs(a - b) <= d;
const moved = (a, b, dx, dy) => near(b.x - a.x, dx) && near(b.y - a.y, dy) && a.s === b.s;
// The dots repeat every gap, so they must sit at the view's place, give or take whole gaps.
const dotsFit = () =>
  page.evaluate(() => {
    const w = new DOMMatrix(document.querySelector('.world').style.transform);
    const d = new DOMMatrix(document.querySelector('.dots').style.transform);
    const gap = 24 * d.a;
    const off = (a, b) => Math.abs((a - b) / gap - Math.round((a - b) / gap)) * gap;
    return off(d.e, w.e) < 0.1 && off(d.f, w.f) < 0.1 && d.e <= 0 && d.f <= 0;
  });
const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r)))));
const saved = (id) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), 'zb:view:' + id);
const box = (sel) => page.locator(sel).first().boundingBox();

// ---------- positions and the saved view ----------
await open(small);
let v0 = await view();
await page.mouse.move(700, 700);
for (let i = 0; i < 10; i++) await page.mouse.wheel(13, 7);
await frames();
check(moved(v0, await view(), -130, -70), 'wheel pan: the board follows at once');
check(await dotsFit(), 'wheel pan: the dots follow');
await sleep(700);
let v1 = await view();
check(moved(v0, v1, -130, -70), 'wheel pan: it stays there afterwards');
let s = await saved(small);
check(s && s.x === v1.x && s.y === v1.y, 'wheel pan: the view is saved', JSON.stringify(s));

await page.mouse.move(700, 700);
await page.mouse.down({ button: 'middle' });
for (let i = 1; i <= 10; i++) await page.mouse.move(700 + i * 9, 700 - i * 6);
await frames();
check(moved(v1, await view(), 90, -60), 'drag pan: the board follows while the button is held');
// Another tab changes a card while the button is held: that render must not put the board back.
await api('PATCH', '/api/cards', { cards: [{ id: note.id, data: { html: '<p>Changed elsewhere</p>' } }] });
await page.waitForSelector('text=Changed elsewhere');
check(moved(v1, await view(), 90, -60) && (await dotsFit()), 'drag pan: a change from another tab leaves the board where it is');
await page.mouse.move(700, 700);
await page.mouse.up({ button: 'middle' });
check(moved(v1, await view(), 0, 0), 'drag pan: let go back at the start, the board is there at once');
await sleep(300);
check(moved(v1, await view(), 0, 0), 'drag pan: and stays there');

// ---------- a zoom in the middle of a pan ----------
v0 = await view();
const c = await box('.canvas');
const at = { x: 700 - c.x, y: 700 - c.y };
await page.mouse.wheel(50, 20);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -100);
await page.keyboard.up('Control');
await page.mouse.wheel(30, 10);
await sleep(500);
v1 = await view();
const k = v1.s / v0.s;
check(k > 1.1 && near(v1.x, at.x - (at.x - (v0.x - 50)) * k - 30) && near(v1.y, at.y - (at.y - (v0.y - 20)) * k - 10) && (await dotsFit()), 'pan, zoom, pan in one go adds up', JSON.stringify([v0, v1]));
await page.keyboard.press('0');
await sleep(700);

// The sharp redraw after a zoom (will-change dropped for a moment) waits while the wheel still pans.
await page.evaluate(() => {
  window.redraws = 0;
  new MutationObserver(() => document.querySelector('.world').style.willChange === 'auto' && window.redraws++).observe(document.querySelector('.world'), { attributes: true, attributeFilter: ['style'] });
});
await page.keyboard.down('Control');
await page.mouse.wheel(0, 100);
await page.keyboard.up('Control');
await page.evaluate(async () => {
  const el = document.querySelector('.canvas');
  const t0 = performance.now();
  for (let d = 2; performance.now() - t0 < 900; d = -d) {
    el.dispatchEvent(new WheelEvent('wheel', { deltaX: d, bubbles: true, cancelable: true }));
    await new Promise((r) => requestAnimationFrame(r));
  }
});
check((await page.evaluate(() => window.redraws)) === 0, 'no layer redraw while panning right after a zoom');
await sleep(900);
check((await page.evaluate(() => window.redraws)) >= 1, 'the layer is redrawn once the pan is over');
await page.keyboard.press('0');
await sleep(600);

// ---------- things that float over the board ----------
const follows = async (name, sel) => {
  const a = await box(sel);
  const p0 = await box(`[data-card-id="${note.id}"]`);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(8, 4);
  await frames();
  const b = await box(sel);
  const p1 = await box(`[data-card-id="${note.id}"]`);
  check(near(p1.x - p0.x, -40) && near(b.x - a.x, -40) && near(b.y - a.y, -20), `${name} follows during the pan`, JSON.stringify([a, b]));
};
await page.locator(`[data-card-id="${note.id}"]`).dblclick();
await page.waitForSelector('.format-bar');
await page.mouse.move(700, 700);
await follows('format bar', '.format-bar');
await page.keyboard.press('Escape');
await page.locator(`[data-card-id="${note.id}"]`).click();
await page.mouse.move(700, 700);
await follows('selection frame', '.sel-frame');
await page.keyboard.press('Escape');
await page.locator(`[data-card-id="${sub.id}"]`).click();
await page.getByRole('button', { name: 'Cover', exact: false }).first().click();
await page.waitForSelector('.cover-anchor');
await page.mouse.move(400, 750);
await follows('cover picker', '.cover-anchor');

// ---------- cards coming into view on a big board ----------
await open(big);
const onScreen = () =>
  page.evaluate(() => {
    const c = document.querySelector('.canvas').getBoundingClientRect();
    const m = new DOMMatrix(document.querySelector('.world').style.transform);
    const have = new Set([...document.querySelectorAll('.world [data-card-id]')].map((e) => `${parseFloat(e.style.left)},${parseFloat(e.style.top)}`));
    let missing = 0;
    let want = 0;
    for (let i = 0; i < 900; i++) {
      const [x, y] = [(i % 30) * 280, Math.floor(i / 30) * 200];
      const [px, py] = [x * m.a + m.e, y * m.a + m.f];
      if (px > c.width || py > c.height || px + 240 * m.a < 0 || py + 40 * m.a < 0) continue;
      want++;
      if (!have.has(`${x},${y}`)) missing++;
    }
    return { want, missing, drawn: [...have] };
  });
await page.mouse.move(700, 500);
let worst = 0;
for (let i = 0; i < 40; i++) {
  await page.mouse.wheel(110, 70);
  await frames();
  const o = await onScreen();
  worst = Math.max(worst, o.want ? o.missing : 999);
}
check(worst === 0, 'cards are there as they come into view during a pan', `${worst} missing`);
await sleep(700);
const a = await onScreen();
v1 = await view();
await page.reload();
await page.waitForSelector('.world [data-card-id]');
await sleep(600);
const b = await onScreen();
check(moved(v1, await view(), 0, 0), 'reload opens the board where the pan ended');
// A reload may draw one more row: cards it hasn't measured yet count as taller than they are.
check(a.drawn.length < 400 && a.drawn.every((c) => b.drawn.includes(c)), 'no cards from along the way are left drawn', `${a.drawn.length}, then ${b.drawn.length}`);

check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
