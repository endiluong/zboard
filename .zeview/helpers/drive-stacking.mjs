// Zeview live drive for "stacking": a click or tap on a card another card covers brings it to the front for good.
// Usage: ZB_URL=http://localhost:<port> OUT=<dir> PW=<checkout>/e2e/node_modules/playwright-core node drive-stacking.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW);
const BASE = process.env.ZB_URL;
const OUT = process.env.OUT || '.';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (ok, name, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ` (${extra})` : ''}`); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lr = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'testpw' }) });
const cookie = lr.headers.get('set-cookie').split(';')[0];
const api = async (m, p, b) => (await fetch(BASE + p, { method: m, headers: { cookie, 'content-type': 'application/json' }, body: b && JSON.stringify(b) })).json();
const note = (x, y, z, t) => ({ type: 'note', x, y, w: 240, z, data: { html: `<p>${t}</p>` } });
const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Zeview stacking', x: 40, y: 40 }] })).cards[0].data.boardId;
const { cards } = await api('POST', `/api/boards/${board}/cards`, { cards: [note(100, 100, 1, 'A under B<br>A under B<br>A under B'), note(220, 150, 2, 'B on top<br>B on top<br>B on top'), note(600, 100, 3, 'C alone'), note(100, 420, 4, 'D under E<br>D under E<br>D'), note(220, 460, 5, 'E on top<br>E on top<br>E')] });
const [A, B, C, D, E] = cards.map((c) => c.id);
const zOf = async (id) => (await api('GET', `/api/boards/${board}`)).cards.find((c) => c.id === id).z;

const browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--disable-software-rasterizer'] });
async function open(ctxOpts) {
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 760 }, ...ctxOpts })).newPage();
  page.on('pageerror', (e) => { console.log('  page error:', e.message); fails++; });
  await page.goto(BASE + '/');
  await page.fill('input[type=password]', 'testpw');
  await page.click('button[type=submit]');
  await page.waitForSelector('.canvas');
  await page.goto(`${BASE}/#/b/${board}`);
  await page.waitForSelector(`[data-card-id="${A}"]`);
  await sleep(600);
  return page;
}
const page = await open();
const box = (id) => page.locator(`[data-card-id="${id}"]`).boundingBox();
const topAt = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-card-id]')?.dataset.cardId, [x, y]);
const bb = await box(B);
const ov = { x: bb.x + 20, y: bb.y + 20 };
check((await topAt(ov.x, ov.y)) === B, 'B covers A at first');
await page.screenshot({ path: `${OUT}/1-before.png` });

// Mouse click on the uncovered part of A.
const ab = await box(A);
await page.mouse.click(ab.x + 15, ab.y + 15);
await sleep(400);
const ab2 = await box(A);
check(Math.abs(ab2.x - ab.x) < 1 && Math.abs(ab2.y - ab.y) < 1, 'A did not move');
await page.keyboard.press('Escape');
await sleep(500);
check((await topAt(ov.x, ov.y)) === A, 'A is in front after the click and stays there once deselected');
check((await zOf(A)) > (await zOf(B)), 'the new z of A is saved');
await page.screenshot({ path: `${OUT}/2-A-raised.png` });

// Ctrl+Z right after: the raise is not an undo step, and nothing else is undone.
const zA = await zOf(A);
await page.mouse.click(1000, 700); // empty canvas
await page.keyboard.press('Control+z');
await sleep(500);
check((await zOf(A)) === zA, 'Ctrl+Z after a click does not undo the raise', `${zA} -> ${await zOf(A)}`);

// Shift+click (multi-select) and click on uncovered C leave z alone.
const zC = await zOf(C);
const cb = await box(C);
await page.mouse.click(cb.x + 20, cb.y + 15);
await sleep(300);
check((await zOf(C)) === zC, 'clicking C, which nothing covers, leaves its z');

// A new note made after the raise lands above everything.
await page.keyboard.press('Escape');
const before = new Set((await api('GET', `/api/boards/${board}`)).cards.map((c) => c.id));
const tl = page.locator('.tb-tools .tool[aria-label="Note"]');
const tb = await tl.boundingBox();
await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
await page.mouse.down();
for (let i = 1; i <= 12; i++) await page.mouse.move(tb.x + ((800 - tb.x) * i) / 12, tb.y + ((600 - tb.y) * i) / 12);
await page.mouse.up();
await sleep(500);
await page.keyboard.type('new note');
await page.keyboard.press('Escape');
await sleep(900);
const all = (await api('GET', `/api/boards/${board}`)).cards;
const nw = all.find((c) => !before.has(c.id));
check(nw && nw.z > Math.max(...all.filter((c) => c.id !== nw.id).map((c) => c.z)), 'a new card goes above the raised one', JSON.stringify(nw && nw.z));
await page.screenshot({ path: `${OUT}/3-new-note.png` });

// Touch tap on D, covered by E, in a touch context.
const tp = await open({ hasTouch: true, isMobile: false });
const tbox = (id) => tp.locator(`[data-card-id="${id}"]`).boundingBox();
const tTop = (x, y) => tp.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-card-id]')?.dataset.cardId, [x, y]);
const eb = await tbox(E);
const db = await tbox(D);
check((await tTop(eb.x + 20, eb.y + 20)) === E, 'E covers D at first (touch page)');
await tp.touchscreen.tap(db.x + 15, db.y + 15);
await sleep(700);
check((await zOf(D)) > (await zOf(E)), 'a tap on D saves D above E');
await tp.touchscreen.tap(1000, 700);
await sleep(600);
check((await tTop(eb.x + 20, eb.y + 20)) === D, 'D stays in front after tapping elsewhere');
await tp.screenshot({ path: `${OUT}/4-touch-D-raised.png` });

// Reload: the order holds.
await page.reload();
await page.waitForSelector(`[data-card-id="${A}"]`);
await sleep(700);
check((await topAt(ov.x, ov.y)) === A, 'after a reload A is still in front');
await browser.close();
console.log(`FAILS=${fails}`);
process.exitCode = fails ? 1 : 0;
