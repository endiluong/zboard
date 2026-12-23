// Gestures the other scripts leave out: where several cards land in a column, a tool dropped in one, undo of a
// drop, a selection made by the app and changed by the mouse, a cancelled drag, a held card's look, a double tap.
// Runs both ways: ZB_INPUT=core uses the engine's gestures, which must do the same except where it says so.
// Needs a server on ZB_URL started from an empty data dir.
import { CORE_INPUT, api, center, check, done, launch, login, sleep } from './lib.mjs';

const make = async (cards) => (await api('POST', '/api/boards/root/cards', { cards })).cards;
const note = (x, y, html, more = {}) => ({ type: 'note', x, y, w: 200, data: { html }, ...more });
const [a, b, c, col, board, link] = await make([
  note(80, 80, 'A'),
  note(80, 240, 'B'),
  note(80, 400, 'C'),
  { type: 'column', x: 500, y: 80, data: { title: 'Column' } },
  { type: 'board', x: 900, y: 80, title: 'Inside' },
  note(80, 560, 'D'),
]);
const [kid1, kid2] = await make([note(0, 0, 'one', { column_id: col.id, sort: 1 }), note(0, 0, 'two', { column_id: col.id, sort: 2 })]);
const all = async () => (await api('GET', '/api/boards/root')).cards;
const saved = async (card) => (await all()).find((x) => x.id === card.id);
const inColumn = async () => (await all()).filter((x) => x.column_id === col.id).sort((x, y) => x.sort - y.sort).map((x) => x.id);

const browser = await launch();
const { page, context } = await login(browser, { width: 1500, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const patches = []; // what the page saves
page.on('request', (r) => r.method() === 'PATCH' && r.url().endsWith('/api/cards') && patches.push(r.postDataJSON().cards));
await page.evaluate(() => localStorage.setItem('zb:view:root', JSON.stringify({ x: 0, y: 0, s: 1 })));
await page.reload();
const card = (x) => page.locator(`[data-card-id="${x.id}"]`);
await card(a).waitFor();
await sleep(500);
const chosen = async (p = page) => (await p.locator('.sel-frame').evaluateAll((l) => l.map((x) => x.dataset.handleFor))).sort().join();
const ids = (...l) => l.map((x) => x.id).sort().join();
const near = (x, y, by = 2) => Math.abs(x - y) <= by;
const grab = async (x) => {
  const p = await center(card(x));
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  return p;
};
const go = async (from, to) => {
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
};

check((await page.evaluate(() => localStorage.getItem('zb:input'))) === (CORE_INPUT ? 'core' : null), `gestures: ${CORE_INPUT ? "the engine's" : "Board.jsx's own"}`);

// The app selects everything, the mouse takes one out.
await page.keyboard.press('Control+a');
await sleep(100);
const every = await chosen();
await card(b).click({ modifiers: ['Shift'] });
await sleep(100);
check(every === ids(a, b, c, col, board, link) && (await chosen()) === ids(a, c, col, board, link), 'Ctrl+A selects all, and a Shift+click takes one of them out');
await page.keyboard.press('Escape');

// Two drags are two saves and two undo steps, with the fields the server knows.
patches.length = 0;
for (const x of [a, b]) {
  const p = await grab(x);
  await go(p, { x: p.x + 60, y: p.y + 10 });
  await page.mouse.up();
  await sleep(400);
}
const fields = patches.map((l) => l.map((x) => Object.keys(x).sort().join()).join(' ')).join(' | ');
check(patches.length === 2 && fields === 'column_id,id,x,y,z | column_id,id,x,y,z', 'each drag is saved once', fields);
await page.keyboard.press('Control+z');
await sleep(400);
const once = [await saved(a), await saved(b)];
await page.keyboard.press('Control+z');
await sleep(400);
const twice = [await saved(a), await saved(b)];
check(once[0].x === 140 && once[1].x === 80 && twice[0].x === 80 && twice[1].x === 80, 'and undone with one Ctrl+Z each', JSON.stringify([once, twice].map((l) => l.map((x) => x.x))));
await page.keyboard.press('Escape');

// Two cards into a column between its two: in the order they were selected.
await card(c).click();
await card(a).click({ modifiers: ['Shift'] });
let from = await grab(a);
const second = await card(kid2).boundingBox();
await go(from, { x: second.x + 60, y: second.y + 4 });
await sleep(100);
check((await page.locator('.card.dragging').count()) === 2, 'both cards are being dragged');
await page.mouse.up();
await sleep(500);
check((await inColumn()).join() === [kid1, c, a, kid2].map((x) => x.id).join(), 'two cards dropped in a column land between its cards, in the order they were selected', (await inColumn()).join());
await page.keyboard.press('Control+z');
await sleep(500);
let now = [await saved(a), await saved(c)];
check(now[0].column_id === null && now[0].x === 80 && now[0].y === 80 && now[1].column_id === null && now[1].y === 400, 'undo puts both back where they were', JSON.stringify(now.map(({ x, y, column_id }) => ({ x, y, column_id }))));

// Out of the column and undo.
from = await grab(kid1);
await go(from, { x: from.x + 20, y: from.y + 500 });
await page.mouse.up();
await sleep(500);
const out = await saved(kid1);
await page.keyboard.press('Control+z');
await sleep(500);
now = await saved(kid1);
check(out.column_id === null && now.column_id === col.id && now.sort === 1, 'a card dragged out of a column goes back to its place with undo', JSON.stringify([out.column_id, now.column_id, now.sort]));

// Into a board: small while it hangs over it, gone after, back with undo.
from = await grab(b);
const over = await center(card(board));
await go(from, over);
await sleep(100);
const small = await page.evaluate(([id, into]) => [document.querySelector(`[data-card-id="${id}"]`).dataset.shrink, document.querySelector(`[data-card-id="${into}"] [data-drop-into], [data-card-id="${into}"][data-drop-into]`) !== null], [b.id, board.id]);
await page.mouse.up();
await sleep(900);
check(small[0] === '' && small[1], 'over a board the card shrinks and the board lights up', JSON.stringify(small));
check((await card(b).count()) === 0 && !(await saved(b)) && (await page.locator('[data-drop-into]').count()) === 0, 'dropped on it, the card is in that board');
await page.keyboard.press('Control+z');
await sleep(900);
now = await saved(b);
check(now?.x === 80 && now?.y === 240 && (await card(b).count()) === 1, 'and undo brings it back to its place');

// A tool dropped in the column, and one dropped beside the board.
const tool = page.locator('.tb-tools .tool[aria-label="Note"]');
const drop = async (to) => {
  const t = await center(tool);
  await page.mouse.move(t.x, t.y);
  await page.mouse.down();
  await go(t, to);
  await sleep(50);
  const ghost = await page.locator('.tool-ghost').count();
  await page.mouse.up();
  await sleep(500);
  return ghost;
};
const top = await card(kid1).boundingBox();
const ghost = await drop({ x: top.x + 40, y: top.y + 3 });
const order = await inColumn();
check(ghost === 1 && order.length === 3 && order[1] === kid1.id, 'a note dragged from the toolbar lands on top in the column', `${ghost} ${order.join()}`);
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');
const before = (await all()).length;
const frame = await page.locator('.canvas').boundingBox();
await drop({ x: frame.x / 2, y: 700 });
check(frame.x > 10 && (await all()).length === before && !(await page.locator('.tool-ghost').count()), 'let go beside the board it makes nothing');

// Leaving the board with a card in hand drops it where it is.
await page.evaluate((id) => (location.hash = `#/b/${id}`), board.child?.id ?? board.data.boardId);
await sleep(700);
await page.goBack();
await card(b).waitFor();
await sleep(500);
from = await grab(b);
await go(from, { x: from.x + 150, y: from.y + 30 });
await page.goForward();
await sleep(500);
await page.mouse.up();
await sleep(500);
now = await saved(b);
check(now.x === 230 && now.y === 270, 'leaving the board in the middle of a drag keeps the move', JSON.stringify([now.x, now.y]));
await page.goBack();
await card(b).waitFor();
await sleep(500);

// Another device deletes one of two dragged cards.
const [lost] = await make([note(900, 400, 'Lost')]);
await card(lost).waitFor();
await sleep(200);
await card(lost).click();
await card(c).click({ modifiers: ['Shift'] });
const c0 = await saved(c);
if (CORE_INPUT) {
  // Board.jsx's own code stops with an error here.
  from = await grab(c);
  await go(from, { x: from.x + 40, y: from.y });
  await api('POST', '/api/cards/delete', { ids: [lost.id] });
  await sleep(400);
  await page.mouse.up();
  await sleep(500);
  check((await saved(c)).x === c0.x + 40 && !(await saved(lost)), 'a dragged card that is deleted elsewhere stays deleted, the other one moves');

  // Board.jsx's own code drops the card where it is.
  const z0 = (await saved(link)).z;
  const box0 = await card(link).boundingBox();
  from = await grab(link);
  await go(from, { x: from.x + 200, y: from.y - 100 });
  const far = (await card(link).boundingBox()).x;
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' })));
  await sleep(300);
  const box = await card(link).boundingBox();
  now = await saved(link);
  check(near(far, box0.x + 200) && near(box.x, box0.x) && near(box.y, box0.y) && now.x === 80 && now.z === z0 && !(await page.locator('.card.dragging, .canvas.gesturing').count()), 'a cancelled drag puts the card back and saves nothing', JSON.stringify({ far, box, z0, z: now.z }));
  await page.mouse.up();

  // Another device moves the card during a drag that is then cancelled: that place counts.
  from = await grab(link);
  await go(from, { x: from.x + 100, y: from.y - 50 });
  await api('PATCH', '/api/cards', { cards: [{ id: link.id, x: 600, y: 500 }] });
  await sleep(400);
  await go({ x: from.x + 100, y: from.y - 50 }, { x: from.x + 120, y: from.y - 60 });
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' })));
  await sleep(600);
  const there = await card(link).boundingBox();
  check(near(there.x, box0.x + 520) && near(there.y, box0.y - 60), 'after a cancelled drag a card is where another device moved it meanwhile', JSON.stringify(there));
  await page.mouse.up();
}
await context.close();

// Touch.
const phone = await login(browser, { width: 900, height: 800 }, { hasTouch: true });
const p = phone.page;
p.on('pageerror', (e) => errors.push(e.message));
await p.evaluate(() => localStorage.setItem('zb:view:root', JSON.stringify({ x: 0, y: 0, s: 1 })));
await p.reload();
const pc = (x) => p.locator(`[data-card-id="${x.id}"]`);
await pc(a).waitFor();
await sleep(500);
const cdp = await phone.context.newCDPSession(p);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ id: 1, x, y }] });
const lift = () => pc(a).evaluate((el) => el.dataset.lift ?? null);
const a0 = await saved(a);
const at = await center(pc(a));
await touch('touchStart', at.x, at.y);
await sleep(100);
const holding = await lift();
await sleep(350);
const picked = await lift();
const alone = await chosen(p);
await touch('touchMove', at.x + 10, at.y);
await touch('touchMove', at.x + 60, at.y + 5);
await sleep(50);
await touch('touchEnd');
await sleep(500);
check(holding === 'hold' && picked === 'pop' && alone === a.id && (await lift()) === null, 'a held card swells, comes free, and is itself again after the drop', JSON.stringify({ holding, picked, alone }));
check((await saved(a)).x === a0.x + 60, 'and it moved with the finger', String((await saved(a)).x));

const at2 = await center(pc(a));
const boxA = await pc(a).boundingBox();
await touch('touchStart', at2.x, at2.y);
await sleep(80);
await touch('touchMove', at2.x + 50, at2.y);
await sleep(400);
const lifted = await lift();
await touch('touchEnd');
await sleep(300);
check(lifted === null && near((await pc(a).boundingBox()).x, boxA.x + 50) && (await saved(a)).x === a0.x + 60, 'a quick swipe from a card pans the board and leaves the card alone');

// Leaving the board with a finger on a card: held only, and dragged.
for (const by of [0, 40]) {
  const was = await saved(a);
  await p.evaluate((id) => (location.hash = `#/b/${id}`), board.child?.id ?? board.data.boardId);
  await sleep(700);
  await p.goBack();
  await pc(a).waitFor();
  await sleep(500);
  const h = await center(pc(a));
  await touch('touchStart', h.x, h.y);
  await sleep(400);
  if (by) {
    await touch('touchMove', h.x + 10, h.y);
    await touch('touchMove', h.x + by, h.y);
  }
  await p.goForward();
  await sleep(500);
  await touch('touchEnd');
  await sleep(400);
  const alive = await p.locator('.canvas').count();
  check(alive === 1 && (await saved(a)).x === was.x + by, `leaving the board with a finger on a card, ${by ? 'dragged' : 'held only'}: the app goes on, the move is kept`, JSON.stringify({ alive, x: (await saved(a)).x, was: was.x }));
  await p.goBack();
  await pc(a).waitFor();
  await sleep(500);
}

const at3 = await center(pc(a));
await p.touchscreen.tap(at3.x, at3.y);
await sleep(120);
await p.touchscreen.tap(at3.x, at3.y);
await sleep(400);
check((await pc(a).locator('[contenteditable="true"]').count()) === 1, 'a double tap on a note edits it');
await p.touchscreen.tap(700, 700);
await sleep(300);
check((await pc(a).locator('[contenteditable="true"]').count()) === 0 && (await chosen(p)) === '', 'a tap on empty board stops that and selects nothing');

check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
