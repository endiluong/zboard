// Drawing on a PDF's pages in the reader: kept per page, shown in the reader, in "Read here" and on the card;
// downloads with and without the drawings. Needs a server on ZB_URL with an empty data dir.
import { createRequire } from 'node:module';
import { api, BASE, check, done, drag, launch, login, makePdf, showTools, sleep, upload } from './lib.mjs';

const { PDFDocument, degrees } = createRequire(new URL('../server/package.json', import.meta.url))('@cantoo/pdf-lib');
const SHOTS = process.env.SHOT_DIR;
const file = await upload('Brief.pdf', 'application/pdf', makePdf(12));
// Pages stored turned, and with a margin cut off: the drawing must still land where it was made.
const odd = await PDFDocument.create();
for (const turn of [0, 90, 180, 270]) {
  const pg = odd.addPage([600, 400]);
  pg.setCropBox(50, 30, 500, 300);
  pg.setRotation(degrees(turn));
  pg.drawText('turned ' + turn, { x: 200, y: 200, size: 20 });
}
const oddFile = await upload('Turned.pdf', 'application/pdf', Buffer.from(await odd.save()));
const dash = (x, y) => ({ c: '#ef4444', s: 40, p: Array.from({ length: 11 }, (_, i) => [x - 50 + i * 10, y, 0.5]).flat() });
const marks = Object.fromEntries([1, 2, 3, 4].map((n) => [`ink_p${n}`, { strokes: [dash(250, 150)], vw: 1000, vh: n % 2 ? 600 : 1667 }]));
const cards = (await api('POST', '/api/boards/root/cards', {
  cards: [
    { type: 'file', x: 60, y: 60, w: 300, data: { fileId: file.id } },
    { type: 'file', x: 420, y: 60, w: 300, data: { fileId: oddFile.id, ...marks, ink_p5: { strokes: 'junk' } } },
  ],
})).cards;
const [brief, turned] = cards;
check(!('ink_p5' in turned.data) && turned.data.ink_p1.strokes.length === 1, 'the server drops junk drawings');

const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const el = (c) => page.locator(`[data-card-id="${c.id}"]`);
const dataOf = async (c) => (await api('GET', '/api/boards/root')).cards.find((x) => x.id === c.id).data;
const shot = (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${n}.png` });
const spot = async (path, box) => {
  const [p, b] = [await path.boundingBox(), await box.boundingBox()];
  return { x: (p.x + p.width / 2 - b.x) / b.width, y: (p.y + p.height / 2 - b.y) / b.height };
};
const near = (a, x, y) => Math.abs(a.x - x) < 0.02 && Math.abs(a.y - y) < 0.02;
const pg = (n) => page.locator(`.pdf-reader .pdf-page[data-page="${n}"]`);
const inkOn = (n) => pg(n).locator('.pdf-ink path');
const lines = () => page.locator('.pdf-draw .draw-svg svg path');
const open = async (c) => {
  await el(c).locator('.file-meta').dblclick();
  await page.waitForSelector('.pdf-reader .pdf-page canvas');
  await sleep(400);
};
const drawAt = async (n, fx, fy) => {
  const b = await pg(n).boundingBox();
  const at = { x: b.x + b.width * fx, y: b.y + b.height * fy };
  await drag(page, { x: at.x - 40, y: at.y }, { x: at.x + 40, y: at.y }, 10);
};
await page.waitForSelector(`[data-card-id="${brief.id}"] .file-page img`, { timeout: 20000 });

// Draw on page 1, scroll with the wheel, draw on a later page.
await open(brief);
await page.click('[aria-label="Draw on the pages"]');
await page.waitForSelector('.pdf-draw .draw-layer');
await drawAt(1, 0.3, 0.2);
check((await lines().count()) === 1, 'a stroke on page 1');
const y0 = (await pg(1).boundingBox()).y;
const s0 = await spot(lines().first(), pg(1));
await page.mouse.wheel(0, 300);
await sleep(300);
const s1 = await spot(lines().first(), pg(1));
check((await pg(1).boundingBox()).y < y0 - 200 && near(s1, s0.x, s0.y), 'the wheel scrolls the pages and the stroke goes with its page', JSON.stringify([s0, s1]));
await page.fill('.pdf-goto', '7');
await page.keyboard.press('Enter');
await sleep(500);
await drawAt(7, 0.6, 0.3);
let s = await spot(lines().last(), pg(7));
check(near(s, 0.6, 0.3), 'a stroke on page 7 lands under the pointer', JSON.stringify(s));
await page.click('.pdf-reader [aria-label="Zoom in"]');
await sleep(500);
await page.fill('.pdf-goto', '7');
await page.keyboard.press('Enter');
await sleep(500);
s = await spot(lines().last(), pg(7));
check(near(s, 0.6, 0.3), 'and stays there when zoomed', JSON.stringify(s));
await drawAt(7, 0.4, 0.4);
s = await spot(lines().last(), pg(7));
check(near(s, 0.4, 0.4), 'drawing while zoomed lands under the pointer', JSON.stringify(s));
await shot('drawing');
await page.click('.draw-save');
await sleep(600);
let d = await dataOf(brief);
check(d.ink_p1?.strokes.length === 1 && d.ink_p7?.strokes.length === 2 && Object.keys(d).filter((k) => k.startsWith('ink')).length === 2, 'saved on the card, page by page');
s = await spot(inkOn(7).first(), pg(7));
check(near(s, 0.6, 0.3), 'the reader shows them after saving', JSON.stringify(s));

// Only the page that changed is saved again; Esc leaves drawing, then the reader.
const p1 = JSON.stringify(d.ink_p1);
await page.click('[aria-label="Draw on the pages"]');
await page.click('.draw-bar [aria-label="Eraser"]');
const e = await pg(7).boundingBox();
await drag(page, { x: e.x + e.width * 0.4, y: e.y + e.height * 0.4 - 15 }, { x: e.x + e.width * 0.4, y: e.y + e.height * 0.4 + 15 }, 8);
const sent = [];
page.on('request', (r) => r.method() === 'PATCH' && sent.push(r.postData()));
await page.click('.draw-save');
await sleep(600);
d = await dataOf(brief);
check(d.ink_p7.strokes.length === 1 && JSON.stringify(d.ink_p1) === p1, 'the eraser takes one stroke off page 7, page 1 is as it was');
check(sent.length === 1 && !sent[0].includes('ink_p1"'), 'only the changed page is sent');
await page.click('[aria-label="Draw on the pages"]');
await drawAt(7, 0.5, 0.5);
await page.keyboard.press('Escape');
await sleep(200);
check((await page.locator('.pdf-draw').count()) === 0 && (await page.locator('.pdf-reader').count()) === 1, 'Esc leaves drawing and keeps the reader open');
await page.click('.pdf-reader [aria-label="Download"]');
const links = await page.locator('.iv-pop a').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]));
check(links.length === 2 && links[0][0] === 'With drawings' && links[1][0] === 'Original', 'Download offers with drawings and original', JSON.stringify(links));
await shot('download');
await page.keyboard.press('Escape');
check(!(await page.locator('.iv-pop').count()) && (await page.locator('.pdf-reader').count()) === 1, 'Esc closes the download choices first');
await page.keyboard.press('Escape');
await sleep(300);
check((await dataOf(brief)).ink_p7.strokes.length === 1, 'Esc saved nothing');

// On the card, and in Read here.
s = await spot(el(brief).locator('.img-ink path').first(), el(brief).locator('.file-page'));
check(near(s, 0.3, 0.2), "page 1's drawing shows on the card", JSON.stringify(s));
await el(brief).locator('[aria-label="Read here"]').click();
await page.waitForSelector('.pdf-in-card .pdf-ink path', { state: 'attached' });
s = await spot(el(brief).locator('.pdf-in-card .pdf-ink path').first(), el(brief).locator('.pdf-page[data-page="1"]'));
check(near(s, 0.3, 0.2), 'and in Read here', JSON.stringify(s));
await page.keyboard.press('Escape');

// From the card's own actions, straight into drawing. Undo on the board takes a saved drawing off again.
await showTools(page);
await el(brief).locator('.file-meta').click();
await page.click('.item-actions [aria-label="Draw on PDF"]');
await page.waitForSelector('.pdf-draw .draw-layer');
await sleep(400);
await drawAt(1, 0.7, 0.3);
await page.click('.draw-save');
await sleep(500);
await page.keyboard.press('Escape');
await sleep(300);
check((await dataOf(brief)).ink_p1.strokes.length === 2, 'Draw on, from the card, opens ready to draw');
await page.keyboard.press('Control+z');
await sleep(600);
check((await dataOf(brief)).ink_p1.strokes.length === 1, 'undo on the board takes it off');

// Downloads: read the made file back in the app and look at its pixels.
const get = async (u) => {
  const r = await fetch(BASE + u, { headers: { cookie: api.cookie } });
  return { r, body: Buffer.from(await r.arrayBuffer()) };
};
const made = await get(`/api/cards/${turned.id}/pdf`);
check(made.r.status === 200 && decodeURIComponent(made.r.headers.get('content-disposition')).includes('Turned (with drawings).pdf'), 'with drawings: a PDF named after the file', String(made.r.status));
check((await get(links[1][1])).body.equals(makePdf(12)), 'original: untouched');
const back = await upload('back.pdf', 'application/pdf', made.body);
const backCard = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'file', x: 780, y: 60, w: 300, data: { fileId: back.id } }] })).cards[0];
await page.waitForSelector(`[data-card-id="${backCard.id}"] .file-page img`, { timeout: 20000 });
await open(backCard);
for (const n of [1, 2, 3, 4]) {
  await page.fill('.pdf-goto', String(n));
  await page.keyboard.press('Enter');
  await pg(n).locator('canvas').waitFor();
  await sleep(500);
  const at = await pg(n).locator('canvas').evaluate((c) => {
    const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    let [k, x, y] = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 110) (k++, (x += (i / 4) % width), (y += Math.floor(i / 4 / width)));
    return { x: x / k / width, y: y / k / width };
  });
  check(near(at, 0.25, 0.15), `with drawings, page stored turned ${(n - 1) * 90}°: the mark is in its place`, JSON.stringify(at));
}
await page.keyboard.press('Escape');

// Phone: two fingers scroll while drawing and leave no stroke; one finger draws.
const phone = await login(browser, { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
const pp = phone.page;
await pp.waitForSelector(`[data-card-id="${brief.id}"]`, { state: 'attached' });
await pp.click('[aria-label="Fit to screen"]').catch(() => {});
await sleep(600);
const m = await pp.locator(`[data-card-id="${brief.id}"]`).boundingBox();
for (let i = 0; i < 2; i++) await pp.touchscreen.tap(m.x + m.width / 2, m.y + m.height / 3);
await pp.waitForSelector('.pdf-reader .pdf-page canvas', { timeout: 8000 });
await sleep(400);
await pp.tap('[aria-label="Draw on the pages"]');
await pp.waitForSelector('.pdf-draw .draw-layer');
const cdp = await phone.context.newCDPSession(pp);
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
const n = () => pp.locator('.pdf-draw .draw-svg svg path').count();
const top = () => pp.locator('.pdf-scroll').evaluate((x) => x.scrollTop);
const n0 = await n();
await touch('touchStart', [[150, 500]]);
await touch('touchStart', [[150, 500], [230, 500]]);
for (let i = 1; i <= 6; i++) await touch('touchMove', [[150, 500 - i * 20], [230, 500 - i * 20]]);
await touch('touchEnd', []);
await sleep(200);
check((await top()) > 80 && (await n()) === n0, 'phone: two fingers scroll while drawing and leave no stroke', `${await top()}, ${n0} -> ${await n()}`);
await touch('touchStart', [[150, 300]]);
for (let i = 1; i <= 6; i++) await touch('touchMove', [[150 + i * 10, 300]]);
await touch('touchEnd', []);
await sleep(200);
check((await n()) === n0 + 1, 'phone: one finger draws');
if (SHOTS) await pp.screenshot({ path: `${SHOTS}/phone.png` });

check(!errors.length, 'no page errors', errors.join('; '));
await browser.close();
done();
