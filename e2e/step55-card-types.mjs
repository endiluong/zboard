// What each kind of card does in its own way (TYPES in web/src/Cards.jsx): its width, what a double click
// does, the text it copies, its colour strip, and a kind this copy of ZBoard doesn't know.
import { api, BASE, check, done, launch, login, sleep, solidPng, upload } from './lib.mjs';

const picture = await upload('sea.png', 'image/png', solidPng(400, 200, [80, 130, 190]));
const text = await upload('care.txt', 'text/plain', 'Rinse the brush.');
const boardId = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Kinds', x: 40, y: 40 }] })).cards[0].data.boardId;
const strip = '#cc3344';
const kinds = [
  { type: 'note', w: 240, data: { html: '<p>Buy <b>paint</b></p>' }, copies: 'Buy paint' },
  { type: 'todo', w: 240, data: { title: 'Trip', items: [{ id: 'i1', text: 'Pack', done: true }, { id: 'i2', text: 'Go', done: false }] }, copies: 'Trip\n[x] Pack\n[ ] Go' },
  { type: 'image', w: 240, data: { fileId: picture.id, caption: 'The sea' }, copies: 'The sea' },
  { type: 'link', w: 260, data: { url: `${BASE}/robots.txt`, title: 'A page' }, copies: `${BASE}/robots.txt` },
  { type: 'file', w: 220, data: { fileId: text.id, caption: 'Care' }, copies: 'Care' },
  { type: 'board', w: 140, title: 'Inside', copies: 'Inside' },
  { type: 'color', w: 200, data: { hex: '#3f9b5e', name: 'Leaf' } },
  { type: 'drawing', w: 240, data: { vw: 200, vh: 100, strokes: [{ c: '#222222', s: 6, p: [10, 50, 0.5, 100, 20, 0.5, 190, 80, 0.5] }] } },
  { type: 'column', w: 280, data: { title: 'Later' }, copies: 'Later' },
];
const { cards } = await api('POST', `/api/boards/${boardId}/cards`, {
  cards: kinds.map(({ type, title, data }, i) => ({ type, title, x: 40 + (i % 4) * 320, y: 40 + Math.floor(i / 4) * 270, data: { ...data, strip } })),
});
const idOf = Object.fromEntries(kinds.map((k, i) => [k.type, cards[i].id]));

const browser = await launch();
const { context, page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const card = (type) => page.locator(`.card[data-card-id="${idOf[type]}"]`);
const open = async () => {
  await page.goto(`${BASE}/#/b/${boardId}`);
  await card('note').waitFor();
  await sleep(400);
};
await open();

const widths = await Promise.all(kinds.map(({ type }) => card(type).evaluate((el) => el.offsetWidth)));
check(widths.join() === kinds.map((k) => k.w).join(), 'a card without a width of its own gets the one of its kind', widths.join());
const strips = await Promise.all(kinds.map(({ type }) => card(type).locator('> .card-strip').count()));
// The server keeps no strip for a drawing.
check(strips.join() === kinds.map(({ type }) => (type === 'board' || type === 'drawing' ? 0 : 1)).join(), 'every kind but a board shows the colour strip it has', strips.join());
check((await card('drawing').locator('.drawing-svg path').count()) === 1, 'a drawing shows its stroke');

// ---------- copy ----------
await page.evaluate(() => window.addEventListener('copy', (e) => (window.copied = e.clipboardData.getData('text/plain').trim())));
for (const { type, copies = '' } of kinds) {
  await page.keyboard.press('Escape');
  const box = await card(type).boundingBox();
  await page.mouse.click(box.x + 6, box.y + 14); // its edge: the middle can be a link or a button
  await page.evaluate(() => (window.copied = null));
  await page.keyboard.press('Control+c');
  const copied = await page.evaluate(() => window.copied);
  check(copied === copies, `${type}: copies its own text`, JSON.stringify(copied));
}

// ---------- cut in the menu, paste with the keys ----------
// The clipboard still has the last card copied above. The browser may let the menu write to it, or refuse.
const cutMove = async (what, x, y) => {
  await page.keyboard.press('Escape');
  const from = await card('color').boundingBox();
  await page.mouse.click(from.x + 6, from.y + 14, { button: 'right' });
  await page.locator('.ctx-menu .ctx-label', { hasText: 'Cut' }).click();
  await page.mouse.move(x, y);
  await page.keyboard.press('Control+v');
  await sleep(800);
  const to = await card('color').boundingBox();
  const left = [await page.locator('.card.cut').count(), await page.locator('.card').count()].join();
  check(Math.hypot(to.x - from.x, to.y - from.y) > 60 && left === `0,${kinds.length}`, `color: Cut in the menu and Ctrl+V move a card that has no text${what}`, `${from.x},${from.y} ${to.x},${to.y} ${left}`);
};
const spot = await card('color').boundingBox();
await cutMove('', spot.x + 20, spot.y + 130);
await page.evaluate(() => {
  navigator.clipboard.write = navigator.clipboard.writeText = () => Promise.reject(new Error('refused'));
});
await page.keyboard.press('Escape');
const note = await card('note').boundingBox();
await page.mouse.click(note.x + 6, note.y + 14);
await page.keyboard.press('Control+c');
await cutMove(', also when the browser refuses the clipboard', spot.x + 100, spot.y + 40);

// ---------- double click ----------
const twice = async (type) => {
  await page.keyboard.press('Escape');
  await sleep(450); // no double tap with what came before
  const box = await card(type).boundingBox();
  await page.mouse.dblclick(box.x + 8, box.y + box.height / 2);
};
const comes = (selector) => page.waitForSelector(selector, { timeout: 5000 }).then(() => true, () => false);
for (const type of ['note', 'todo', 'color', 'column']) {
  await twice(type);
  check(await comes(`.card.editing[data-card-id="${idOf[type]}"]`), `${type}: a double click edits it`);
}
await twice('image');
check((await comes('.lightbox')) && !(await page.locator('.card.editing').count()), 'image: a double click shows it full size');
await open();
await page.reload();
await card('note').waitFor();
await twice('file');
check(await comes('.text-reader'), 'file: a double click opens the reader');
await page.reload();
await card('note').waitFor();
await twice('drawing');
check(await comes('.draw-bar, .draw-layer, .draw-canvas'), 'drawing: a double click draws on it again');
await page.reload();
await card('note').waitFor();
await sleep(400);
const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 5000 }).catch(() => null), twice('link')]);
check(tab?.url().endsWith('/robots.txt'), 'link: a double click opens its page in a new tab', tab?.url());
await tab?.close();
await twice('board');
await page.waitForURL(`**/#/b/${cards[kinds.findIndex((k) => k.type === 'board')].data.boardId}`, { timeout: 5000 }).catch(() => {});
check(page.url().endsWith(cards[5].data.boardId), 'board: a double click goes into it', page.url());

// ---------- a kind made by a newer ZBoard ----------
await page.route(new RegExp(`/api/boards/${boardId}(\\?|$)`), async (route) => {
  const res = await route.fetch();
  const json = await res.json();
  for (const c of json.cards) if (c.id === idOf.color) Object.assign(c, { type: 'constructor', w: null });
  await route.fulfill({ response: res, json });
});
await page.reload();
await open();
check(/Reload ZBoard/.test(await card('color').innerText().catch(() => '')), 'a kind nobody knows asks for a reload');
check((await card('color').evaluate((el) => el.offsetWidth).catch(() => 0)) === 240, 'and has a width');
check((await card('note').count()) === 1 && !errors.length, 'and the others are there, without an error', errors.join(' | '));
await browser.close();
done();
