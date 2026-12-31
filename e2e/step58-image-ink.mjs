// A drawing on an image: the same on the card and in the open view, whatever the card's crop and turn;
// drawing in the open view; downloading with and without it. Needs a server on ZB_URL with an empty data dir.
import { createRequire } from 'node:module';
import { api, BASE, check, done, drag, launch, login, sleep, solidPng, upload } from './lib.mjs';

const sharp = createRequire(new URL('../server/package.json', import.meta.url))('sharp');
const SHOTS = process.env.SHOT_DIR;
const file = await upload('wall.png', 'image/png', solidPng(800, 600, [70, 110, 160]));
const line = (x1, y1, x2, y2) => Array.from({ length: 21 }, (_, i) => [x1 + ((x2 - x1) * i) / 20, y1 + ((y2 - y1) * i) / 20, 0.5]).flat();
// An older drawing (no `on`), saved over the right half of the picture as the card showed it: a red mark in the
// middle of that half, so at (75 %, 50 %) of the whole picture.
const old = { vw: 1000, vh: 1500, strokes: [{ c: '#ef4444', s: 60, p: line(450, 750, 550, 750) }] };
const made = await api('POST', '/api/boards/root/cards', {
  cards: [
    { type: 'image', x: 60, y: 60, w: 300, data: { fileId: file.id } },
    { type: 'image', x: 420, y: 60, w: 300, data: { fileId: file.id, crop: { x: 0.5, y: 0, w: 0.5, h: 1 }, ink: old } },
    { type: 'image', x: 780, y: 60, w: 300, data: { fileId: file.id, rotate: 90 } },
    { type: 'column', x: 1120, y: 60, w: 260, data: { title: 'Column' } },
  ],
});
const [plain, cropped, turned, col] = made.cards;
const inCol = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'image', x: 0, y: 0, column_id: col.id, data: { fileId: file.id } }] })).cards[0];

const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const el = (c) => page.locator(`[data-card-id="${c.id}"]`);
const inkOf = async (c) => (await api('GET', '/api/boards/root')).cards.find((x) => x.id === c.id).data.ink;
await page.waitForSelector(`[data-card-id="${inCol.id}"] img`);
await sleep(500);
// Middle of a drawing, as fractions of the box it is over.
const spot = async (paths, box) => {
  const p = await paths.first().boundingBox();
  const b = await box.boundingBox();
  return { x: (p.x + p.width / 2 - b.x) / b.width, y: (p.y + p.height / 2 - b.y) / b.height };
};
const near = (a, x, y) => Math.abs(a.x - x) < 0.02 && Math.abs(a.y - y) < 0.02;
const onCard = (c) => spot(el(c).locator('.img-ink path'), el(c).locator('.img-wrap'));
const inViewer = () => spot(page.locator('.lightbox .img-ink path'), page.locator('.iv-pic'));
const open = async (c) => {
  await el(c).locator('.img-wrap').dblclick();
  await page.waitForSelector('.iv-pic img');
  await sleep(300);
};
const shut = () => page.keyboard.press('Escape').then(() => sleep(200));
const shot = (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${n}.png` });
// Draw a short line round (fx, fy) of the picture in the open view and save it.
const drawAt = async (fx, fy) => {
  await page.click('.iv-bar [aria-label="Draw on image"]');
  await page.waitForSelector('.lightbox .draw-layer');
  const b = await page.locator('.iv-pic').boundingBox();
  const at = { x: b.x + b.width * fx, y: b.y + b.height * fy };
  await drag(page, { x: at.x - 20, y: at.y }, { x: at.x + 20, y: at.y }, 10);
  await shot('drawing');
  await page.click('.draw-save');
  await sleep(500);
};

// The older drawing: where it was on the card, and in the right place in the open view.
let s = await onCard(cropped);
check(near(s, 0.5, 0.5), 'an older drawing on a cropped card stays where it was', JSON.stringify(s));
await open(cropped);
s = await inViewer();
check(near(s, 0.75, 0.5), 'the open view shows it at the same spot of the whole picture', JSON.stringify(s));
await shut();

// Draw in the open view.
await open(plain);
check((await page.locator('.lightbox .img-ink').count()) === 0, 'no drawing yet: none shown');
await drawAt(0.25, 0.3);
s = await inViewer();
check(near(s, 0.25, 0.3), 'a drawing made in the open view shows there', JSON.stringify(s));
await shot('viewer');
await page.click('.iv-bar [aria-label="Draw on image"]');
await page.waitForSelector('.lightbox .draw-layer');
check((await page.locator('.draw-svg path:not(.draw-dim)').count()) === 1, 'Draw again starts from the saved strokes');
await page.keyboard.press('Escape');
check((await page.locator('.draw-layer').count()) === 0 && (await page.locator('.lightbox').count()) === 1, 'Esc leaves drawing first, not the open view');
await shut();
s = await onCard(plain);
check(near(s, 0.25, 0.3), 'and on the card', JSON.stringify(s));

// Zoomed in: the drawing still lands under the pointer.
await open(plain);
await page.mouse.move(720, 450);
for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
await sleep(200);
await page.click('.iv-bar [aria-label="Draw on image"]');
const z = await page.locator('.iv-pic').boundingBox();
await drag(page, { x: 700, y: 450 }, { x: 740, y: 450 }, 10);
const zoomed = { x: (720 - z.x) / z.width, y: (450 - z.y) / z.height };
const lx = z.x;
await page.mouse.move(700, 400);
await page.mouse.down({ button: 'middle' });
await page.mouse.move(760, 400, { steps: 4 });
await page.mouse.up({ button: 'middle' });
check(Math.abs((await page.locator('.iv-pic').boundingBox()).x - lx - 60) < 2, 'the middle button moves the picture while drawing');
await page.click('.draw-save');
await sleep(400);
const p2 = await page.locator('.lightbox .img-ink path').nth(1).boundingBox();
const z2 = await page.locator('.iv-pic').boundingBox();
s = { x: (p2.x + p2.width / 2 - z2.x) / z2.width, y: (p2.y + p2.height / 2 - z2.y) / z2.height };
check(z.width > 1000 && near(s, zoomed.x, zoomed.y), 'zoomed in, strokes land under the pointer', JSON.stringify([s, zoomed]));
await shut();

// Crop and turn the older card in the editor: its mark stays on the same spot of the picture.
await el(cropped).locator('.img-wrap').click();
await page.click('.item-actions [aria-label="Edit image"]');
await page.click('.img-edit [aria-label="Rotate right"]');
await page.click('.img-edit-save');
await sleep(500);
s = await onCard(cropped);
check(near(s, 0.5, 0.5) && (await inkOf(cropped)).on === 'picture', 'turning a card turns its drawing with it', JSON.stringify(s));
await page.click('.item-actions [aria-label="Edit image"]');
await page.click('.img-edit-reset');
await page.click('.img-edit-save');
await sleep(500);
s = await onCard(cropped);
check(near(s, 0.75, 0.5), 'taking the crop off keeps the drawing on the same spot of the picture', JSON.stringify(s));
await page.keyboard.press('Control+z');
await page.keyboard.press('Control+z');
await sleep(600);
const back = (await api('GET', '/api/boards/root')).cards.find((x) => x.id === cropped.id).data;
s = await onCard(cropped);
check(!back.ink.on && back.crop.x === 0.5 && near(s, 0.5, 0.5), 'undo puts the crop and the drawing back', JSON.stringify(s));

// A turned card: the open view is turned too, and a drawing goes round the same way.
await open(turned);
const tb = await page.locator('.iv-pic').boundingBox();
check(tb.height > tb.width, 'the open view is turned like its card');
await drawAt(0.3, 0.2);
s = await inViewer();
check(near(s, 0.3, 0.2), 'drawing on a turned picture in the open view', JSON.stringify(s));
await shut();
s = await onCard(turned);
check(near(s, 0.3, 0.2), 'and the same on its card', JSON.stringify(s));

// An image in a column can be drawn on in the open view.
await open(inCol);
await drawAt(0.5, 0.5);
await shut();
check(near(await onCard(inCol), 0.5, 0.5), 'an image in a column takes a drawing from the open view');

// Downloads: the open view offers both; the picture with its drawing has the mark at the right pixel.
await open(turned);
await page.click('.iv-bar [aria-label="Download"]');
await shot('download');
const links = await page.locator('.iv-pop a').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]));
check(links.length === 2 && links[0][0] === 'With drawing' && links[1][0] === 'Original', 'Download offers with drawing and original', JSON.stringify(links));
const get = (u) => fetch(BASE + u, { headers: { cookie: api.cookie } });
const res = await get(links[0][1]);
const withInk = sharp(Buffer.from(await res.arrayBuffer()));
const { data, info } = await withInk.removeAlpha().raw().toBuffer({ resolveWithObject: true });
const px = (fx, fy) => [...data.subarray((Math.round(fy * info.height) * info.width + Math.round(fx * info.width)) * 3).subarray(0, 3)];
check(info.width === 600 && info.height === 800, 'with drawing: full size, turned like the card', `${info.width}x${info.height}`);
check(px(0.3, 0.2).join() !== '70,110,160' && px(0.7, 0.8).join() === '70,110,160', 'with drawing: the mark is where it was drawn', px(0.3, 0.2).join());
check(decodeURIComponent(res.headers.get('content-disposition')).includes('wall (with drawing).png'), 'with drawing: named after the picture');
const orig = await sharp(Buffer.from(await (await get(links[1][1])).arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
check(orig.info.width === 800 && orig.data.every((v, i) => v === [70, 110, 160][i % 3]), 'original: untouched');
const cr = await sharp(Buffer.from(await (await get(`/api/cards/${cropped.id}/picture`)).arrayBuffer())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const mark = [...cr.data.subarray((300 * 800 + 600) * 3).subarray(0, 3)];
check(cr.info.width === 800 && mark.join() === '239,68,68', 'with an older drawing on a cropped card: the whole picture, mark in place', mark.join());
await shut();

// Two fingers while drawing: the picture zooms and the first finger's stroke is dropped.
const phone = await login(browser, { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
await phone.page.waitForSelector(`[data-card-id="${plain.id}"] img`, { state: 'attached' });
const cdp = await phone.context.newCDPSession(phone.page);
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
await phone.page.locator('.zoombar [aria-label*="Fit"], [aria-label="Fit to screen"]').first().click().catch(() => {});
await sleep(500);
const pc = await phone.page.locator(`[data-card-id="${plain.id}"] .img-wrap`).boundingBox();
for (let i = 0; i < 2; i++) await phone.page.touchscreen.tap(pc.x + pc.width / 2, pc.y + pc.height / 2);
await phone.page.waitForSelector('.lightbox', { timeout: 4000 }).catch(() => {});
await sleep(400);
if (await phone.page.locator('.lightbox').count()) {
  await phone.page.tap('.iv-bar [aria-label="Draw on image"]');
  const n = () => phone.page.locator('.draw-svg g g path').count();
  const n0 = await n();
  const w0 = (await phone.page.locator('.iv-pic').boundingBox()).width;
  await touch('touchStart', [[150, 420]]);
  await touch('touchMove', [[155, 420]]);
  await touch('touchStart', [[155, 420], [230, 420]]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[155 - i * 10, 420], [230 + i * 10, 420]]);
  await touch('touchEnd', []);
  await sleep(200);
  const w1 = (await phone.page.locator('.iv-pic').boundingBox()).width;
  check(w1 > w0 * 1.5 && (await n()) === n0, 'phone: two fingers zoom while drawing and leave no stroke', `${w0} -> ${w1}, ${n0} -> ${await n()}`);
  await touch('touchStart', [[150, 420]]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[150 + i * 10, 420]]);
  await touch('touchEnd', []);
  await sleep(200);
  check((await n()) === n0 + 1, 'phone: one finger draws');
  if (SHOTS) await phone.page.screenshot({ path: `${SHOTS}/phone.png` });
} else check(false, 'phone: a double tap opens the picture');

check(!errors.length, 'no page errors', errors.join('; '));
await browser.close();
done();
