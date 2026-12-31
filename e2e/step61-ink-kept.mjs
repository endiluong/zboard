// Drawings aren't lost or changed by surprise: the card is deleted, moved or drawn on elsewhere while drawing,
// two fingers with the eraser, strokes beside the picture. Needs a server on ZB_URL with an empty data dir.
import { api, BASE, check, done, drag, launch, login, sleep, solidPng, upload } from './lib.mjs';

const SHOTS = process.env.SHOT_DIR;
const file = await upload('tall.png', 'image/png', solidPng(600, 1200, [70, 110, 160]));
const other = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', x: 1000, y: 60, title: 'Other' }] })).cards[0].child.id;
const [img] = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'image', x: 60, y: 60, w: 300, data: { fileId: file.id } }] })).cards;
const inkOf = async (board = 'root') => (await api('GET', `/api/boards/${board}`)).cards.find((c) => c.id === img.id)?.data.ink;

const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const card = page.locator(`[data-card-id="${img.id}"]`);
const lines = () => page.locator('.draw-svg g g path').count();
const openDraw = async () => {
  if (!(await page.locator('.lightbox').count())) await card.locator('.img-wrap').dblclick();
  await page.waitForSelector('.iv-pic img');
  await sleep(300);
  await page.click('.iv-bar [aria-label="Draw on image"]');
  await page.waitForSelector('.draw-layer');
  await sleep(200);
};
const dash = async (fx, fy) => {
  const b = await page.locator('.iv-pic').boundingBox();
  await drag(page, { x: b.x + b.width * fx - 20, y: b.y + b.height * fy }, { x: b.x + b.width * fx + 20, y: b.y + b.height * fy }, 8);
};
const toast = () => page.locator('.toast').textContent({ timeout: 3000 }).catch(() => '');
await card.locator('img').waitFor();

// The whole picture is clear of the drawing bar.
await openDraw();
const [pic, bar] = [await page.locator('.iv-pic').boundingBox(), await page.locator('.draw-bar').boundingBox()];
check(pic.y + pic.height <= bar.y, 'the drawing bar leaves the foot of the picture free', `${pic.y + pic.height} / ${bar.y}`);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/foot.png` });

// Beside the picture.
await drag(page, { x: pic.x - 200, y: 400 }, { x: pic.x - 60, y: 420 }, 8);
check((await lines()) === 0 && (await page.locator('.draw-save').isDisabled()), 'a stroke beside the picture is not kept');
await dash(0.5, 0.2);
await page.click('.draw-save');
await sleep(500);
check((await inkOf()).strokes.length === 1, 'a stroke on it is');

// Drawn on elsewhere meanwhile: both drawings stay; a stroke erased here goes.
await openDraw();
const ink = await inkOf();
const green = { c: '#6dd36d', s: 10, p: [100, 1500, 0.5, 300, 1500, 0.5] };
await api('PATCH', '/api/cards', { cards: [{ id: img.id, data: { ink: { ...ink, strokes: [...ink.strokes, green] } } }] });
await sleep(400);
await page.click('.draw-bar [aria-label="Eraser"]');
const b = await page.locator('.iv-pic').boundingBox();
await drag(page, { x: b.x + b.width / 2, y: b.y + b.height * 0.2 - 15 }, { x: b.x + b.width / 2, y: b.y + b.height * 0.2 + 15 }, 8);
await page.click('.draw-bar [aria-label="Pen"]');
await dash(0.5, 0.5);
await page.click('.draw-save');
await sleep(500);
let now = (await inkOf()).strokes;
check(now.length === 2 && now[0].c === '#6dd36d', 'strokes from another device stay when this one saves', JSON.stringify(now.map((s) => s.c)));

// Moved to another board elsewhere.
await openDraw();
await dash(0.3, 0.3);
await api('PATCH', '/api/cards', { cards: [{ id: img.id, board_id: other }] });
await sleep(500);
await page.click('.draw-save');
await sleep(700);
check((await inkOf(other)).strokes.length === 3 && !(await page.locator('.draw-layer').count()), 'moved to another board meanwhile: saved on the card there');
await page.keyboard.press('Escape');
await api('PATCH', '/api/cards', { cards: [{ id: img.id, board_id: 'root' }] });
await card.waitFor();
await sleep(400);

// Turned elsewhere while drawing: the picture stays as it was drawn on, and the stroke lands where it was drawn.
await openDraw();
const upright = await page.locator('.iv-pic').boundingBox();
await dash(0.2, 0.9);
await api('PATCH', '/api/cards', { cards: [{ id: img.id, data: { rotate: 90 } }] });
await sleep(500);
const still = await page.locator('.iv-pic').boundingBox();
check(Math.abs(still.width - upright.width) < 1, 'turned elsewhere while drawing: the picture stays as it was');
await page.click('.draw-save');
await sleep(500);
const { strokes: turned } = await inkOf();
const [tx, ty] = turned.at(-1).p;
check(turned.length === 4 && Math.abs(tx - 150) < 25 && Math.abs(ty - 1800) < 10, 'and the stroke is kept where it was drawn', `${tx} ${ty}`);

// Ctrl+Z in the open view takes back the drawing saved there, and nothing from before it was opened.
await page.keyboard.press('Control+z');
await sleep(500);
check((await inkOf()).strokes.length === 3 && (await page.locator('.lightbox').count()) === 1, 'Ctrl+Z in the open view takes the drawing back');
await page.keyboard.press('Control+z');
await sleep(400);
check((await inkOf()).strokes.length === 3, 'Ctrl+Z again: nothing from before the view was opened');
await api('PATCH', '/api/cards', { cards: [{ id: img.id, data: { rotate: 0 } }] });
await sleep(400);

// Esc closes the download choices, not the view.
await page.click('.iv-bar [aria-label="Download"]');
await page.keyboard.press('Escape');
check(!(await page.locator('.iv-pop').count()) && (await page.locator('.lightbox').count()) === 1, 'Esc closes the download choices first');

// Deleted elsewhere: the drawing stays on the screen, and can be saved once the card is back.
await openDraw();
await dash(0.7, 0.7);
const n = await lines();
const { snapshot } = await api('POST', '/api/cards/delete', { ids: [img.id] });
await sleep(500);
await page.click('.draw-save');
check(/deleted/.test(await toast()) && (await page.locator('.draw-layer').count()) === 1 && (await lines()) === n, 'deleted meanwhile: says so and keeps the drawing on the screen');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/deleted.png` });
await api('POST', '/api/restore', { snapshot });
await sleep(500);
await page.click('.draw-save');
await sleep(600);
check((await inkOf()).strokes.length === 4 && !(await page.locator('.draw-layer').count()), 'and saves it when the card is back');
await page.keyboard.press('Escape');

// The same on the board.
await card.locator('.img-wrap').click();
await page.click('.item-actions [aria-label="Draw on image"]');
await page.waitForSelector('.draw-layer.on-image');
const w = await card.locator('.img-wrap').boundingBox();
await drag(page, { x: w.x + 40, y: w.y + 60 }, { x: w.x + 120, y: w.y + 60 }, 8);
await page.waitForSelector('.toast', { state: 'detached', timeout: 15000 }); // the message from before
const gone = await api('POST', '/api/cards/delete', { ids: [img.id] });
await sleep(500);
await page.click('.draw-save');
check(/deleted/.test(await toast()) && (await page.locator('.draw-layer').count()) === 1, 'on the board too: a deleted card keeps the drawing on the screen');
await api('POST', '/api/restore', { snapshot: gone.snapshot });
await sleep(500);
await page.click('.draw-save');
await sleep(600);
check((await inkOf()).strokes.length === 5, 'and it saves when the card is back, once', String((await inkOf()).strokes.length));

// Phone: the first finger of two, with the eraser, takes nothing away.
const { page: pp, context } = await login(browser, { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
await pp.locator(`[data-card-id="${img.id}"] img`).waitFor({ state: 'attached' });
await pp.click('[aria-label="Fit to screen"]').catch(() => {});
await sleep(600);
const m = await pp.locator(`[data-card-id="${img.id}"] .img-wrap`).boundingBox();
for (let i = 0; i < 2; i++) await pp.touchscreen.tap(m.x + m.width / 2, m.y + m.height / 2);
await pp.waitForSelector('.iv-pic img');
await sleep(400);
await pp.tap('.iv-bar [aria-label="Draw on image"]');
await sleep(300);
await pp.tap('.draw-bar [aria-label="Eraser"]');
const q = await pp.locator('.iv-pic').boundingBox();
const pbar = await pp.locator('.draw-bar').boundingBox();
check(q.y + q.height <= pbar.y, 'phone: the bar leaves the foot of the picture free', `${q.y + q.height} / ${pbar.y}`);
const count = () => pp.locator('.draw-svg g g path').count();
const n0 = await count();
const cdp = await context.newCDPSession(pp);
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
const on = [q.x + q.width / 2, q.y + q.height / 2];
await touch('touchStart', [on]);
await sleep(100);
check((await count()) === n0 - 1, 'phone: one finger erases');
await touch('touchStart', [on, [on[0] + 60, on[1]]]);
await touch('touchEnd', []);
await sleep(200);
check((await count()) === n0, 'phone: a second finger puts back what the first erased', `${n0} -> ${await count()}`);

// A visitor isn't offered what the server refuses them.
await api('POST', '/api/keys', { password: 'visitor-password-1', role: 'visitor' });
const vc = await browser.newContext();
const vp = await vc.newPage();
await vp.goto(BASE + '/');
await vp.fill('input[type=password]', 'visitor-password-1');
await vp.click('button[type=submit]');
await vp.locator(`[data-card-id="${img.id}"] .img-wrap`).dblclick();
await vp.waitForSelector('.lightbox .img-ink path', { state: 'attached' });
await vp.waitForSelector('.iv-bar a[aria-label="Download"]');
check(!(await vp.locator('.iv-bar [aria-label="Draw on image"]').count()) && !(await vp.locator('.iv-popwrap').count()), 'a visitor sees the drawing, and only the original to download');

check(!errors.length, 'no page errors', errors.join('; '));
await browser.close();
done();
