// "May arrange my cards" in the browser: master switches it on at /keys, and an assistant that is already
// signed in can then move and label master's cards, but nothing more. Needs a server on ZB_URL started
// from an empty data dir. SHOT_DIR gets screenshots.
import { api, BASE, center, check, done, drag, launch, login, sleep } from './lib.mjs';

const shot = (page, name) => process.env.SHOT_DIR && page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
const browser = await launch();
const mk = async (card, board = 'root') => (await api('POST', `/api/boards/${board}/cards`, { cards: [card] })).cards[0];
const cardOf = async (id, board = 'root') => (await api('GET', `/api/boards/${board}`)).cards.find((c) => c.id === id);
const one = await mk({ type: 'note', x: 120, y: 100, data: { html: 'First note' } });
const two = await mk({ type: 'note', x: 560, y: 110, data: { html: 'Second note' } });
const col = await mk({ type: 'column', x: 900, y: 80, data: { title: 'Column' } });
await mk({ type: 'note', column_id: col.id, data: { html: 'In the column' } });
const board = await mk({ type: 'board', x: 900, y: 500, title: 'Other board' });
const pics = [await mk({ type: 'image', x: 120, y: 480, w: 200, data: {} }), await mk({ type: 'image', x: 420, y: 480, w: 300, data: {} })];

const { page } = await login(browser);
await page.goto(BASE + '/keys');
await page.waitForSelector('.keys-form');
const passwords = { assistant: 'arranging-password-1', visitor: 'looking-password-1' };
for (const role of ['assistant', 'visitor']) {
  await page.fill('[aria-label="New password"]', passwords[role]);
  await page.selectOption('[aria-label="Role"]', role);
  await page.click('.keys-form >> text=Create');
  await page.waitForSelector(`.keys-row:has(.is-${role})`);
}
const tick = page.getByLabel('May arrange my cards');
check((await tick.count()) === 1 && !(await tick.isChecked()), 'only the assistant has the option, and it starts off');

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const bot = await context.newPage();
const errors = [];
const refused = [];
bot.on('pageerror', (e) => errors.push(e.message));
bot.on('response', (r) => r.status() === 403 && refused.push(`${r.request().method()} ${new URL(r.url()).pathname}`));
await bot.goto(BASE + '/');
await bot.fill('input[type=password]', passwords.assistant);
await bot.click('button[type=submit]');
await bot.waitForSelector(`[data-card-id="${one.id}"]`);
await sleep(500);

const card = (id) => bot.locator(`.card[data-card-id="${id}"]`);
const clear = async () => {
  await bot.keyboard.press('Escape');
  await bot.keyboard.press('Escape');
  await sleep(200);
};
const move = async (id, to) => {
  const c = await center(card(id));
  await drag(bot, c, to.dx === undefined ? to : { x: c.x + to.dx, y: c.y + to.dy });
  await sleep(500);
};
const actions = async (...ids) => {
  await clear();
  for (const [i, id] of ids.entries()) await card(id).click({ modifiers: i ? ['Shift'] : [] });
  await sleep(500);
  return bot.textContent('.item-actions');
};

// Master's click on the option; the open page hears of it when its live connection comes back by itself.
const flip = async (on) => {
  const heard = bot.waitForResponse((r) => r.url().endsWith('/api/me'), { timeout: 15000 });
  await tick.click();
  await page.waitForFunction((v) => document.querySelector('.keys-arrange input').checked === v, on);
  await heard;
  await sleep(300);
};

// ---------- off ----------
await move(one.id, { dx: 60, dy: 60 });
check((await cardOf(one.id)).x === 120, "off: dragging master's card doesn't move it");
await bot.reload(); // that drag moved the view
await bot.waitForSelector(`[data-card-id="${one.id}"]`);
await sleep(500);
check(!/Labels|Arrange/.test(await actions(one.id, two.id)), 'off: no Labels or Arrange');
await clear();

// ---------- on, while the assistant's page stays open ----------
await flip(true);
await page.reload();
await page.waitForSelector('.keys-row');
check(await tick.isChecked(), 'master ticks it, and it stays ticked after a reload');
await shot(page, 'keys-arrange');

await move(one.id, { dx: 60, dy: 50 });
let c = await cardOf(one.id);
check(c.x === 180 && c.y === 150 && c.owner_id === null, "on: the open page can move master's card at once, and it stays master's", `${c.x},${c.y}`);
await bot.keyboard.press('Control+z');
await sleep(400);
c = await cardOf(one.id);
check(c.x === 120 && c.y === 100, 'undo puts it back');

let text = await actions(one.id);
check(/Labels/.test(text) && !/Color|Edit|Delete/.test(text), 'one card: Labels, but no Color, Edit or Delete', text);
await shot(bot, 'assistant-arrange');
await bot.click('.item-actions [aria-label="Labels"]');
await bot.fill('[aria-label="Find or create a label"]', 'tidy');
await bot.keyboard.press('Enter');
await sleep(400);
c = await cardOf(one.id);
check(c.data.labels?.join() === 'tidy' && c.data.html === 'First note' && c.owner_id === null, "it labels master's card");

text = await actions(one.id, two.id);
check(/Arrange/.test(text), 'two cards: Arrange');
await bot.click('.item-actions [aria-label="Arrange"]');
await bot.click('.pop-menu >> text=Tidy grid');
await sleep(500);
const [a, b] = [await cardOf(one.id), await cardOf(two.id)];
check(a.y === b.y && a.x !== b.x, 'Tidy grid puts them in a row', JSON.stringify([a.x, a.y, b.x, b.y]));
await actions(...pics.map((p) => p.id));
await bot.click('.item-actions [aria-label="Arrange"]');
check(!/Even out/.test(await bot.textContent('.pop-menu')), "but there is no resizing of master's pictures");
await clear();

// The rest stays locked.
check((await bot.locator('[data-handle="resize"]').count()) === 0, 'no resize handle');
await card(one.id).dblclick();
check((await bot.locator('[contenteditable="true"]').count()) === 0, "master's note doesn't open for typing");
await clear();
await card(one.id).click({ button: 'right' });
const menu = await bot.textContent('.ctx-menu');
check(/Move to board/.test(menu) && !/Delete|Colour|Edit|Cut/.test(menu), 'the right-click menu has Move to board, not Colour, Edit, Cut or Delete', menu);
await clear();
await card(one.id).click();
await bot.keyboard.press('Delete');
await sleep(300);
check(!!(await cardOf(one.id)), 'Delete does nothing');
await clear();

// Columns and boards
await move(two.id, await center(card(col.id)));
check((await cardOf(two.id)).column_id === col.id, 'dragged into a column');
await bot.keyboard.press('Control+z');
await sleep(400);
check((await cardOf(two.id)).column_id === null, 'and undone');
await clear();
const head = await card(col.id).boundingBox();
await drag(bot, { x: head.x + head.width / 2, y: head.y + 12 }, { x: head.x + head.width / 2 - 40, y: head.y + 32 });
await sleep(400);
check((await cardOf(col.id)).x !== 900, "master's column moves with the card in it");
await clear();
await move(two.id, await center(card(board.id)));
c = await cardOf(two.id, board.data.boardId);
check(c && c.owner_id === null && !(await cardOf(two.id)), "dropped into another board, still master's");
await bot.keyboard.press('Control+z');
await sleep(500);
check(!!(await cardOf(two.id)), 'and undone');
check(!refused.length, 'the app never asks for something it may not have', refused.join(', '));

// ---------- off again ----------
await flip(false);
const was = await cardOf(one.id);
await clear();
await move(one.id, { dx: 50, dy: 50 });
check((await cardOf(one.id)).x === was.x, 'switched off: the open page locks the cards again');
check(!refused.length && !errors.length, 'no refusals or errors on the page', [...refused, ...errors].join(' | '));

await page.goto(BASE + '/');
await page.click('[aria-label="History"]');
await page.waitForSelector('.hist-entry');
const lines = (await page.locator('.hist-line').allTextContents()).join(' | ');
check(/Assistant 1 moved card “First note/.test(lines) && /Assistant 1 changed card “First note/.test(lines) && /Master changed password “Assistant 1”/.test(lines), 'history: who moved and labelled, and who switched it on', lines);
await browser.close();
done();
