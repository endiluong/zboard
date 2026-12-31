// Drawings on a PDF aren't lost or changed by surprise: the card is deleted, moved or drawn on elsewhere while
// drawing, two fingers with the eraser, strokes beside a page or dragged to another one, the last page's foot,
// Ctrl+Z in the reader, a visitor's downloads. Needs a server on ZB_URL with an empty data dir.
import { api, BASE, check, done, drag, launch, login, makePdf, sleep, upload } from './lib.mjs';

const SHOTS = process.env.SHOT_DIR;
const file = await upload('Brief.pdf', 'application/pdf', makePdf(3));
const other = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', x: 1000, y: 60, title: 'Other' }] })).cards[0].child.id;
const [pdf] = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'file', x: 60, y: 60, w: 300, data: { fileId: file.id } }] })).cards;
const dataOf = async (board = 'root') => (await api('GET', `/api/boards/${board}`)).cards.find((c) => c.id === pdf.id)?.data;
const count = async (n, board) => (await dataOf(board))?.[`ink_p${n}`]?.strokes.length || 0;

const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const pg = (n, p = page) => p.locator(`.pdf-reader .pdf-page[data-page="${n}"]`);
const lines = (p = page) => p.locator('.pdf-draw .draw-svg svg path');
const goTo = async (n) => {
  await page.fill('.pdf-goto', String(n));
  await page.keyboard.press('Enter');
  await sleep(400);
};
const openDraw = async () => {
  await page.click('[aria-label="Draw on the pages"]');
  await page.waitForSelector('.pdf-draw .draw-layer');
  await sleep(200);
};
const dash = async (n, fx, fy) => {
  const b = await pg(n).boundingBox();
  const at = { x: b.x + b.width * fx, y: b.y + b.height * fy };
  await drag(page, { x: at.x - 40, y: at.y }, { x: at.x + 40, y: at.y }, 8);
};
const save = async () => {
  await page.click('.draw-save');
  await sleep(600);
};
const layer = () => page.locator('.pdf-draw').count();
const toast = () => page.locator('.toast').textContent({ timeout: 3000 }).catch(() => '');
const el = page.locator(`[data-card-id="${pdf.id}"]`);
await el.locator('.file-page img').waitFor({ timeout: 20000 });
await el.locator('.file-meta').dblclick();
await page.waitForSelector('.pdf-reader .pdf-page canvas');
await sleep(400);

// The foot of the last page is clear of the drawing bar.
await openDraw();
await page.locator('.pdf-scroll').evaluate((x) => (x.scrollTop = x.scrollHeight));
await sleep(300);
const [foot, bar] = [await pg(3).boundingBox(), await page.locator('.draw-bar').boundingBox()];
check(foot.y + foot.height <= bar.y, 'the last page scrolls clear of the drawing bar', `${foot.y + foot.height} / ${bar.y}`);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/foot.png` });

// Beside a page.
await goTo(1);
const b1 = await pg(1).boundingBox();
await drag(page, { x: b1.x - 200, y: 400 }, { x: b1.x - 60, y: 420 }, 8);
check((await lines().count()) === 0 && (await page.locator('.draw-save').isDisabled()), 'a stroke beside a page is not kept');

// Dragged to the next page, and off the pages.
await page.locator('.pdf-scroll').evaluate((x) => (x.scrollTop = 0));
await page.locator('.pdf-scroll').evaluate((x, top) => (x.scrollTop = top), b1.height - 300);
await sleep(300);
const [p1, p2] = [await pg(1).boundingBox(), await pg(2).boundingBox()];
const from = { x: p1.x + p1.width / 2, y: p1.y + p1.height - 60 };
await drag(page, { x: from.x - 40, y: from.y }, { x: from.x + 40, y: from.y }, 8);
await page.click('.draw-bar [aria-label="Select strokes"]');
await drag(page, from, { x: from.x, y: p2.y + 100 }, 8);
const lined = await lines().first().boundingBox();
check(Math.abs(lined.y + lined.height / 2 - p2.y - 100) < 6, 'a stroke dragged to the next page is seen there', `${lined.y - p2.y}`);
await drag(page, { x: from.x, y: p2.y + 100 }, { x: p2.x - 150, y: p2.y + 100 }, 8);
const stays = await lines().first().boundingBox();
check(Math.abs(stays.x - lined.x) < 3, 'dragged off the pages it goes back');
await save();
check((await count(1)) === 0 && (await count(2)) === 1, 'and it is saved on the page it is on');

// Drawn on elsewhere meanwhile: both drawings stay; a stroke erased here goes.
await openDraw();
const ink = (await dataOf()).ink_p2;
const green = { c: '#6dd36d', s: 10, p: [100, 900, 0.5, 300, 900, 0.5] };
await api('PATCH', '/api/cards', { cards: [{ id: pdf.id, data: { ink_p2: { ...ink, strokes: [...ink.strokes, green] } } }] });
await sleep(400);
await page.click('.draw-bar [aria-label="Eraser"]');
await drag(page, { x: from.x, y: p2.y + 85 }, { x: from.x, y: p2.y + 115 }, 8);
await page.click('.draw-bar [aria-label="Pen"]');
await dash(2, 0.5, 0.2);
await save();
const now = (await dataOf()).ink_p2.strokes;
check(now.length === 2 && now[0].c === '#6dd36d', 'strokes from another device stay when this one saves', JSON.stringify(now.map((s) => s.c)));

// Ctrl+Z in the reader takes back what was saved there.
await openDraw();
await dash(2, 0.3, 0.25);
await save();
const more = await count(2);
await page.keyboard.press('Control+z');
await sleep(600);
check(more === 3 && (await count(2)) === 2 && (await page.locator('.pdf-reader').count()) === 1, 'Ctrl+Z in the reader takes the drawing back');

// Moved to another board elsewhere.
await openDraw();
await dash(2, 0.3, 0.25);
await api('PATCH', '/api/cards', { cards: [{ id: pdf.id, board_id: other }] });
await sleep(500);
await save();
check((await count(2, other)) === 3 && !(await layer()), 'moved to another board meanwhile: saved on the card there');
await api('PATCH', '/api/cards', { cards: [{ id: pdf.id, board_id: 'root' }] });
await sleep(600);

// Deleted elsewhere: the drawing stays on the screen, and is saved once the card is back.
await openDraw();
await dash(2, 0.7, 0.25);
const n = await lines().count();
const { snapshot } = await api('POST', '/api/cards/delete', { ids: [pdf.id] });
await sleep(500);
await page.click('.draw-save');
check(/deleted/.test(await toast()) && (await layer()) === 1 && (await lines().count()) === n, 'deleted meanwhile: says so and keeps the drawing on the screen');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/deleted.png` });
await api('POST', '/api/restore', { snapshot });
await sleep(500);
await save();
check((await count(2)) === 4 && !(await layer()), 'and saves it when the card is back, once', String(await count(2)));

// Phone: a second finger puts back what the first one erased.
const phone = await login(browser, { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
const pp = phone.page;
await pp.waitForSelector(`[data-card-id="${pdf.id}"]`, { state: 'attached' });
await pp.click('[aria-label="Fit to screen"]').catch(() => {});
await sleep(600);
const m = await pp.locator(`[data-card-id="${pdf.id}"]`).boundingBox();
for (let i = 0; i < 2; i++) await pp.touchscreen.tap(m.x + m.width / 2, m.y + m.height / 3);
await pp.waitForSelector('.pdf-reader .pdf-page canvas', { timeout: 8000 });
await sleep(400);
await pp.tap('[aria-label="Draw on the pages"]');
await pp.waitForSelector('.pdf-draw .draw-layer');
await pp.locator('.pdf-scroll').evaluate((x) => (x.scrollTop = x.scrollHeight));
await sleep(300);
const [pf, pb] = [await pg(3, pp).boundingBox(), await pp.locator('.draw-bar').boundingBox()];
check(pf.y + pf.height <= pb.y, 'phone: the last page scrolls clear of the bar', `${pf.y + pf.height} / ${pb.y}`);
await pg(2, pp).evaluate((x) => x.scrollIntoView({ block: 'start' }));
await sleep(300);
await pp.tap('.draw-bar [aria-label="Eraser"]');
const cdp = await phone.context.newCDPSession(pp);
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
const t = await lines(pp).last().boundingBox();
const [tx, ty] = [t.x + t.width / 2, t.y + t.height / 2];
const n0 = await lines(pp).count();
await touch('touchStart', [[tx, ty]]);
await touch('touchMove', [[tx, ty + 2]]);
await sleep(100);
const erased = await lines(pp).count();
await touch('touchStart', [[tx, ty + 2], [tx + 60, ty]]);
for (let i = 1; i <= 5; i++) await touch('touchMove', [[tx, ty + 2 - i * 10], [tx + 60, ty - i * 10]]);
await touch('touchEnd', []);
await sleep(200);
check(erased === n0 - 1 && (await lines(pp).count()) === n0, 'phone: a second finger puts back what the first erased', `${n0} ${erased} ${await lines(pp).count()}`);

// A visitor isn't offered what the server refuses them.
await api('POST', '/api/keys', { password: 'visitor-password-1', role: 'visitor' });
const vc = await browser.newContext();
const vp = await vc.newPage();
await vp.goto(BASE + '/');
await vp.fill('input[type=password]', 'visitor-password-1');
await vp.click('button[type=submit]');
await vp.locator(`[data-card-id="${pdf.id}"] .file-meta`).dblclick();
await pg(2, vp).locator('.pdf-ink path').first().waitFor({ state: 'attached', timeout: 10000 });
await vp.waitForSelector('.pdf-reader a[aria-label="Download"]');
check(!(await vp.locator('[aria-label="Draw on the pages"]').count()) && !(await vp.locator('.pdf-reader .iv-popwrap').count()), 'a visitor sees the drawings, and only the original to download');

check(!errors.length, 'no page errors', errors.join('; '));
await browser.close();
done();
