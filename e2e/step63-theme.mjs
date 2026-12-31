// The light and the dark theme: light until somebody chooses, kept, the same in every tab, and what is on a board
// can be read in both. Needs a server on ZB_URL started from an empty data dir. SHOT_DIR=<folder> saves pictures.
import { api, BASE, check, done, launch, login, makePdf, sleep, solidPng, upload } from './lib.mjs';

const [GRAY, BLACK, DARK_BG] = ['rgb(211, 211, 214)', 'rgb(35, 34, 31)', 'rgb(43, 43, 45)'];
const photo = await upload('photo.png', 'image/png', solidPng(600, 400, [200, 190, 170]));
const pdf = await upload('guide.pdf', 'application/pdf', makePdf(2));
const strokes = (c) => [{ c, s: 8, p: [5, 5, 0.5, 60, 40, 0.5, 120, 10, 0.5] }];
const add = async (...cards) => (await api('POST', '/api/boards/root/cards', { cards })).cards;
const note = (text, x, color) => ({ type: 'note', x, y: 0, w: 150, color, data: { html: `<div>${text}</div>` } });
const [plain, yellow, white, slate, black, red, column, todo, image, file] = await add(
  note('Plain note', 0),
  note('Yellow note', 170, 'yellow'),
  note('White note', 340, '#ffffff'),
  note('Slate note', 510, '#5b6170'),
  { type: 'drawing', x: 0, y: 120, w: 150, data: { vw: 130, vh: 50, strokes: strokes('#23221f') } },
  { type: 'drawing', x: 170, y: 120, w: 150, data: { vw: 130, vh: 50, strokes: strokes('#ef4444') } },
  { type: 'column', x: 340, y: 120, w: 240, color: '#ffd44f', data: { title: 'Mine' } },
  { type: 'todo', x: 0, y: 260, w: 240, data: { title: 'To do', items: [{ id: 'a', text: 'Buy paint', done: false }, { id: 'b', text: 'Sand the desk', done: true }] } },
  { type: 'image', x: 700, y: 0, w: 220, data: { fileId: photo.id, ink: { vw: 130, vh: 87, strokes: strokes('#23221f') } } },
  { type: 'file', x: 700, y: 190, w: 180, data: { fileId: pdf.id, name: 'guide.pdf' } }
);
const [inside] = await add({ type: 'note', column_id: column.id, data: { html: '<div>Inside the column</div>' } });
for (const [to, color] of [[todo, '#23221f'], [column, null]]) await api('POST', '/api/boards/root/arrows', { from_card: plain.id, to_card: to.id, color });
await add(...Array.from({ length: 160 }, (_, i) => note(`Note ${i}`, (i % 20) * 170 - 1000)).map((c, i) => ({ ...c, y: 1400 + Math.floor(i / 20) * 80 }))); // so many that far out the board is one picture

const browser = await launch();
const { context, page } = await login(browser, { width: 1280, height: 800 }, { colorScheme: 'dark' });
page.setDefaultTimeout(10000);
let shots = 0;
const shot = async (name, p = page) => process.env.SHOT_DIR && (await sleep(350), await p.screenshot({ path: `${process.env.SHOT_DIR}/step63-${++shots}-${name}.png` }));
const theme = (p = page) => p.evaluate(() => document.documentElement.dataset.theme);
const colour = (sel, name = 'color') => page.locator(sel).first().evaluate((el, n) => getComputedStyle(el)[n], name);
const on = (c, inner = '.note-body') => `[data-card-id="${c.id}"] ${inner}`;
const is = async (sel, want, name, prop) => {
  const got = await colour(sel, prop);
  check(got === want, name, `${got}, not ${want}`);
};
await page.waitForSelector('#boot', { state: 'detached' });
await page.waitForSelector(on(inside));

check((await theme()) === 'light', 'light until somebody chooses, also on a dark device');
await is(on(black, 'path'), BLACK, 'light: black ink is black', 'fill');
await shot('light');

// The switch in the top bar.
const pill = page.getByRole('switch', { name: 'Dark theme' });
await pill.click();
check((await theme()) === 'dark' && (await pill.getAttribute('aria-checked')) === 'true', 'the switch turns it dark');
await is('body', DARK_BG, 'the board is dark gray', 'backgroundColor');
check((await page.getAttribute('meta[name=theme-color]', 'content')) === '#37373a', 'so is the browser bar');
await is(on(plain), GRAY, 'a plain note is light gray on dark');
await is(on(yellow), GRAY, 'so is a yellow one');
await is(on(white), DARK_BG, 'a white note keeps dark text');
await is(on(slate), 'rgb(245, 245, 244)', 'a dark note keeps light text');
await is(on(inside), GRAY, 'a plain note in a light column can be read');
await is(on(black, 'path'), GRAY, 'black ink on the board turns light gray', 'fill');
await is(on(red, 'path'), 'rgb(239, 68, 68)', 'red ink stays red', 'fill');
await is(on(image, '.img-ink path'), BLACK, 'black ink on a picture stays black', 'fill');
await shot('dark');
await page.reload();
await page.waitForSelector(on(inside));
check((await theme()) === 'dark', 'it is kept');

// Drawing: on the board black shows as light gray, on a picture and in the PDF reader as black.
const pen = '.draw-bar .draw-color';
await page.evaluate(() => localStorage.setItem('zb:ink', JSON.stringify({ c: '#23221f', s: 6 })));
await page.click('.toolbar [aria-label="Draw"]');
await is(pen, GRAY, 'the pen on the board is light gray', 'backgroundColor');
await page.click('[aria-label="Pen colour"]');
await shot('draw');
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');
await page.waitForSelector('.draw-bar', { state: 'detached' });
await page.locator(`[data-card-id="${file.id}"]`).dblclick();
await page.waitForSelector('.pdf-page canvas');
await page.click('.pdf-bar [aria-label^="Draw"]');
await is(pen, BLACK, 'the pen on a page is black', 'backgroundColor');
await shot('pdf');
await page.keyboard.press('Escape');
await page.waitForSelector('.draw-bar', { state: 'detached' });
await page.keyboard.press('Escape');
await page.waitForSelector('.pdf-reader', { state: 'detached' });

// Far out the cards are one picture on a canvas (FarSnapshot.jsx), drawn again when the theme changes.
const middle = (c) =>
  page.evaluate((id) => {
    const cv = document.querySelector('canvas.far-snapshot');
    const card = document.querySelector(`[data-card-id="${id}"]`);
    if (!cv?.width || !card) return null;
    const [a, b] = [cv.getBoundingClientRect(), card.getBoundingClientRect()];
    const at = (v, from, size, px) => Math.round(((v - from) / size) * px);
    return [...cv.getContext('2d').getImageData(at(b.x + b.width / 2, a.x, a.width, cv.width), at(b.y + b.height / 2, a.y, a.height, cv.height), 1, 1).data].slice(0, 3).join();
  }, c.id);
const becomes = async (c, want, name) => {
  let got;
  for (let i = 0; i < 40 && (got = await middle(c)) !== want; i++) await sleep(150);
  check(got === want, name, `${got}, not ${want}`);
};
await page.mouse.move(640, 500);
await page.keyboard.down('Control');
for (let i = 0; i < 14; i++) await page.mouse.wheel(0, 120);
await page.keyboard.up('Control');
await becomes(plain, '55,55,58', 'far out, a plain note is dark gray');
await pill.click();
await becomes(plain, '255,255,255', 'and white again after the switch');

// The Menu's choice, and another tab.
const tab = await context.newPage();
await tab.goto(BASE + '/');
await tab.waitForSelector('.canvas');
await page.click('[aria-label="Menu"]');
const choice = page.getByRole('group', { name: 'Colours' });
check((await choice.getByRole('button', { name: 'Light' }).getAttribute('aria-pressed')) === 'true', 'the Menu says Light');
await choice.getByRole('button', { name: 'Same as device' }).click();
check((await theme()) === 'dark', 'the same as the device: dark');
await tab.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
check(true, 'the other tab follows');
await shot('menu');
await page.emulateMedia({ colorScheme: 'light' });
await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
check(true, 'and when the device turns light, so does ZBoard');
await choice.getByRole('button', { name: 'Dark' }).click();

// Phones: no room in the bar, so in the Menu only.
const phone = await context.newPage();
await phone.setViewportSize({ width: 390, height: 844 });
await phone.goto(BASE + '/');
await phone.waitForSelector('.canvas');
await phone.waitForSelector('#boot', { state: 'detached' });
check(!(await phone.getByRole('switch', { name: 'Dark theme' }).isVisible()), 'phone: no switch in the bar');
await shot('phone', phone);
await phone.click('[aria-label="Menu"]');
check(await phone.getByRole('group', { name: 'Colours' }).isVisible(), 'phone: the choice is in the Menu');
check(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: nothing is wider than the screen');
await shot('phone-menu', phone);
await browser.close();
done();
