// A picture's caption as a title over the bottom of it: with the site and the labels, in a column, typed in place,
// and the ones that stay under the picture (a long text, a low picture, a cut-out).
// Needs a server on ZB_URL started from an empty data dir. SHOT_DIR (optional) gets screenshots; PICTURES (optional,
// a folder) fills them with real pictures.
import fs from 'node:fs';
import { api, BASE, check, done, launch, login, sleep, solidPng } from './lib.mjs';

await api('GET', '/api/me');
const real = process.env.PICTURES ? fs.readdirSync(process.env.PICTURES).sort().map((f) => fs.readFileSync(`${process.env.PICTURES}/${f}`)) : [];
const upload = async (w, h, rgb) => {
  const fd = new FormData();
  fd.append('file', new Blob([(h > 200 && real.shift()) || solidPng(w, h, rgb)], { type: 'image/png' }), 'picture.png');
  return (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file.id;
};
const white = await upload(600, 500, [250, 250, 250]);
const sea = await upload(600, 450, [60, 110, 150]);
const green = await upload(500, 500, [70, 120, 80]);
const low = await upload(800, 160, [90, 90, 160]);
const source_url = 'https://www.example.com/a/page';
const LONG = 'Base coat, then three thin glazes. '.repeat(6).trim();

const { cards: [holder] } = await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', x: 60, y: 60, title: 'Titles' }] });
const boardId = holder.child.id;
const { cards } = await api('POST', `/api/boards/${boardId}/cards`, {
  cards: [
    { type: 'image', x: 80, y: 60, w: 300, data: { fileId: white, caption: 'Cabin by the lake', source_url, labels: ['Wood', 'Water', 'Light'] } },
    { type: 'image', x: 410, y: 60, w: 260, data: { fileId: sea, caption: 'A title that needs two lines to show' } },
    { type: 'image', x: 700, y: 60, w: 240, data: { fileId: green, source_url, labels: ['Green'] } },
    { type: 'image', x: 80, y: 360, w: 240, data: { fileId: green, caption: LONG, source_url } },
    { type: 'image', x: 360, y: 360, w: 300, data: { fileId: low, caption: 'A low picture' } },
    { type: 'column', x: 980, y: 60, w: 280, data: { title: 'Column' } },
    { type: 'image', x: 700, y: 420, w: 240, data: { fileId: green, caption: 'Drawn on', ink: { vw: 1000, vh: 1000, strokes: [{ c: '#ef4444', s: 30, p: [100, 900, 0.5, 500, 880, 0.5, 900, 900, 0.5] }] } } },
    { type: 'image', x: 980, y: 420, w: 240, data: { fileId: sea, caption: 'Recommended accommodation near Birmingham' } },
    ...[205, 215, 225, 235, 245].map((w, i) => ({ type: 'image', x: 80 + i * 260, y: 1100, w, data: { fileId: sea, caption: 'black-and-white-photography-reference-board' } })),
  ],
});
const [full, two, bare, long, flat, col, inked, tight] = cards;
const { cards: [inCol] } = await api('POST', `/api/boards/${boardId}/cards`, { cards: [{ type: 'image', column_id: col.id, sort: 1, data: { fileId: sea, caption: 'In a column', labels: Array.from({ length: 12 }, (_, i) => 'Label ' + (i + 1)) } }] });

const browser = await launch();
const { page } = await login(browser);
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}/#/b/${boardId}`);
await page.waitForSelector('.card-image img');
await sleep(600);
const shot = (p, name) => process.env.SHOT_DIR && p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
const card = (c) => page.locator(`.world .card[data-card-id="${c.id}"]`);
const over = (c) => card(c).locator('.img-wrap > .img-title .caption').count();
const inside = async (c) => {
  const [a, b] = [await card(c).locator('.img-wrap').boundingBox(), await card(c).boundingBox()];
  return b.height - a.height < 4;
};

check((await over(full)) === 1 && (await inside(full)), 'a short caption lies over the picture, and nothing is left under it');
check((await card(full).locator('.img-title .img-from').textContent()) === 'example.com' && (await card(full).locator('.img-from a').getAttribute('href')) === source_url, 'the site is above the title, still a link');
check((await card(full).locator('.card-labels').count()) === 1 && (await card(full).locator('.img-title .label-chip').count()) === 3, 'the labels are above the title, once');
const tops = await card(full).evaluate((e) => ['.card-labels', '.img-from', '.caption'].map((s) => e.querySelector(s).getBoundingClientRect()).map((r) => [r.top, r.bottom]));
check(tops[0][1] <= tops[1][0] && tops[1][1] <= tops[2][0], 'labels, site and title do not overlap', JSON.stringify(tops));
check((await over(two)) === 1 && (await card(two).locator('.caption').evaluate((e) => e.scrollHeight <= e.clientHeight + 1 && e.clientHeight > 30)), 'a title of two lines shows whole');
check((await over(bare)) === 0 && (await card(bare).locator('.img-wrap > .card-labels').count()) === 1 && (await card(bare).locator('.img-source').textContent()) === 'From example.com', 'without a caption nothing changed');
check((await over(long)) === 0 && (await card(long).locator('.caption').textContent()) === LONG && (await card(long).locator('.img-source').count()) === 1, 'a long text stays under the picture, whole');
check((await over(flat)) === 0 && (await card(flat).locator('.caption').count()) === 1, 'on a low picture it stays under it');
check((await over(inCol)) === 1 && (await inside(inCol)), 'the same in a column');
check((await over(inked)) === 0 && (await card(inked).locator('.caption').count()) === 1, 'a picture with a drawing keeps it under, so the drawing stays clear');
const cut = await page.locator('.img-title .caption').evaluateAll((els) => els.filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent));
check(cut.length === 0, 'no title is cut off', cut.join(' | '));
const [chipsBox, picBox] = [await card(inCol).locator('.card-labels').boundingBox(), await card(inCol).locator('.img-wrap').boundingBox()];
check(chipsBox.height < 52 && chipsBox.y >= picBox.y && (await card(inCol).locator('.label-more').count()) === 1, 'many labels in a column: two rows above the title, then +N');
await shot(page, 'desktop');

// Typed in place.
await card(bare).locator('.img-wrap').click({ position: { x: 100, y: 40 } });
await card(bare).locator('.caption-add').click();
check((await card(bare).locator('.img-title .caption-input').count()) === 1, 'a new title is typed over the picture');
await page.keyboard.type('Moss');
await sleep(400);
await shot(page, 'typing');
await page.keyboard.press('Enter');
await sleep(500);
check((await over(bare)) === 1 && (await card(bare).locator('.caption').textContent()) === 'Moss', 'and stays there');
check((await api('GET', `/api/boards/${boardId}`)).cards.find((c) => c.id === bare.id).data.caption === 'Moss', 'saved as the caption');

// Typing while the caption becomes a long one on another device: the field stays, with what was typed.
await card(bare).locator('.img-wrap').click({ position: { x: 100, y: 40 } });
await page.click('.item-actions [aria-label="Caption"]');
await page.keyboard.type('Typed here');
await api('PATCH', '/api/cards', { cards: [{ id: bare.id, data: { caption: LONG } }] });
await sleep(600);
check((await card(bare).locator('.caption-input').inputValue()).includes('Typed here'), 'what is typed stays when the caption changes on another device');
await page.keyboard.press('Control+A');
await page.keyboard.type('Moss');
await page.keyboard.press('Enter');
await sleep(500);
check((await over(bare)) === 1 && (await card(bare).locator('.caption').textContent()) === 'Moss', 'and is saved');

// A double click on the title opens the picture, like one on the picture.
await page.keyboard.press('Escape');
await card(two).locator('.caption').dblclick();
check(await page.locator('.lightbox').waitFor().then(() => true, () => false), 'a double click on the title opens the picture');
await page.keyboard.press('Escape');

await sleep(400);
await page.getByRole('switch', { name: 'Dark theme' }).click();
check((await card(full).locator('.caption').evaluate((e) => getComputedStyle(e).color)) === 'rgb(255, 255, 255)', 'the title is white in the dark theme too');
await sleep(400);
await shot(page, 'dark');

const phone = await login(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
await phone.page.goto(`${BASE}/#/b/${boardId}`);
await phone.page.waitForSelector('.img-title');
await sleep(600);
await shot(phone.page, 'phone');
check(errors.length === 0, 'no errors on the page', errors.join('; '));
await browser.close();
done();
