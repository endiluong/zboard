// Passwords and roles in the browser: master makes them at /keys, each role sees and can do only its own
// part, and the history shows it. Needs a server on ZB_URL started from an empty data dir.
// SHOT_DIR gets screenshots.
import { api, BASE, center, check, done, drag, launch, login, PASSWORD, sleep } from './lib.mjs';

const shot = (page, name) => process.env.SHOT_DIR && page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
const browser = await launch();
const mk = async (card) => (await api('POST', '/api/boards/root/cards', { cards: [card] })).cards[0];
const cardOf = async (id) => (await api('GET', '/api/boards/root')).cards.find((c) => c.id === id);
const mine = await mk({ type: 'note', x: 80, y: 80, data: { html: 'Shopping list for the weekend' } });
const todo = await mk({ type: 'todo', x: 420, y: 80, data: { title: 'Trip', items: [{ id: 'itm-1', text: 'Pack bags', done: false }] } });
const evil = await mk({ type: 'link', x: 760, y: 80, data: { url: 'javascript:document.title="hacked"', title: 'A stored bad link' } });

// ---------- master makes the passwords ----------
const { context, page } = await login(browser);
check((await page.locator('[aria-label="History"]').count()) === 1 && (await page.locator('[aria-label="Saved items"]').count()) === 1, 'master has the history and saved items buttons');
await page.click('[aria-label="Menu"]');
await page.click('text=Passwords and roles');
await page.waitForSelector('.keys-box h1');
check(page.url() === BASE + '/keys', 'the menu leads to /keys');
const passwords = {};
for (const role of ['assistant', 'visitor']) {
  await page.click('.keys-form >> text=Generate');
  passwords[role] = await page.inputValue('[aria-label="New password"]');
  await page.selectOption('[aria-label="Role"]', role);
  await page.click('.keys-form >> text=Create');
  await page.waitForSelector(`.keys-made >> text=${role === 'assistant' ? 'Assistant 1' : 'Visitor 1'}`);
  check((await page.textContent('.keys-made code')) === passwords[role], `${role}: the password is shown once, to copy`);
}
await shot(page, 'keys');
check(/^[a-z2-9]{6}(-[a-z2-9]{6}){3}$/.test(passwords.assistant) && passwords.assistant !== passwords.visitor, 'Generate makes long random passwords');
await page.reload();
await page.waitForSelector('.keys-row');
check((await page.locator('.keys-row').count()) === 2 && !(await page.content()).includes(passwords.assistant), 'after a reload both are listed, without the passwords');
await page.click('.keys-name >> text=Assistant 1');
await page.fill('[aria-label="Name"]', 'Board bot');
await page.keyboard.press('Enter');
await page.waitForSelector('.keys-name >> text=Board bot');
check(true, 'a password can be renamed');
await page.fill('[aria-label="New password"]', 'short');
await page.click('.keys-form >> text=Create');
check(/12 characters/.test(await page.textContent('[role="alert"]')), 'a short one is refused with a reason');

// ---------- assistant and visitor ----------
async function signIn(password, opts) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  const p = await c.newPage();
  p.errors = [];
  p.refused = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  p.on('response', (r) => r.status() === 403 && p.refused.push(`${r.request().method()} ${new URL(r.url()).pathname}`));
  await p.goto(BASE + '/');
  await p.fill('input[type=password]', password);
  await p.click('button[type=submit]');
  await p.waitForSelector('.canvas');
  await p.waitForSelector(`[data-card-id="${mine.id}"]`);
  await sleep(400);
  return p;
}
const card = (p, id) => p.locator(`.card[data-card-id="${id}"]`);
const move = async (p, id, dx, dy) => {
  const c = await center(card(p, id));
  await drag(p, c, { x: c.x + dx, y: c.y + dy });
  await sleep(400);
};
const bot = await signIn(passwords.assistant);
const guest = await signIn(passwords.visitor);

for (const [name, p] of [['assistant', bot], ['visitor', guest]]) {
  check((await p.locator('[aria-label="History"]').count()) + (await p.locator('[aria-label="Saved items"]').count()) === 0, `${name}: no history or saved items`);
  await p.click('[aria-label="Menu"]');
  const menu = await p.textContent('.menu-panel');
  check(/Signed in as/.test(menu) && /Log out/.test(menu) && !/Backup|Export|Stats|Passwords/.test(menu), `${name}: a short menu`, menu);
  await p.keyboard.press('Escape');
  await p.mouse.click(700, 600);
  await move(p, mine.id, 120, 90);
  const c = await cardOf(mine.id);
  check(c.x === 80 && c.y === 80, `${name}: dragging master's card doesn't move it`, `${c.x},${c.y}`);
  await p.locator(`[data-card-id="${mine.id}"]`).first().click();
  await p.keyboard.press('Delete');
  await sleep(300);
  check(!!(await cardOf(mine.id)) && (await card(p, mine.id).count()) === 1, `${name}: Delete does nothing`);
  await card(p, mine.id).dblclick();
  check((await p.locator('[contenteditable="true"]').count()) === 0, `${name}: master's note doesn't open for typing`);
  check(await card(p, todo.id).locator('input[type=checkbox]').isDisabled(), `${name}: nor can its to-dos be ticked`);
  await p.keyboard.press('Escape');
  await card(p, mine.id).click({ button: 'right' });
  const ctx = await p.textContent('.ctx-menu');
  check(!/Delete|Cut|Move to board|Colour|front/.test(ctx) && /Copy/.test(ctx), `${name}: the right-click menu leaves those out`, ctx);
  await p.keyboard.press('Escape');
  await p.mouse.click(700, 600);
}
check((await guest.locator('.toolbar .tool:visible').count()) === 0 && (await guest.locator('.view-only').isVisible()), 'visitor: no tools, it says View only');
await sleep(400);
await shot(guest, 'visitor');
await guest.evaluate(() => {
  const dt = new DataTransfer();
  dt.setData('text/plain', 'pasted by a visitor');
  window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
});
await sleep(300);
check((await api('GET', '/api/boards/root')).cards.length === 3, "visitor: pasting adds nothing");

// The assistant makes, writes, moves and labels a note of its own.
await bot.click('[aria-label="Note"]');
await bot.waitForSelector('[contenteditable="true"]');
await bot.keyboard.type('Plan made by the bot');
await bot.mouse.click(700, 700);
await sleep(500);
let own = (await api('GET', '/api/boards/root')).cards.find((c) => /made by the bot/.test(c.data.html || ''));
check(!!own?.owner_id, 'assistant: writes a note of its own');
await move(bot, own.id, 150, 120);
let now = await cardOf(own.id);
check(now.x !== own.x && now.y !== own.y, 'assistant: moves it');
await bot.keyboard.press('Control+z');
await sleep(400);
now = await cardOf(own.id);
check(now.x === own.x, 'assistant: undo puts it back');
await bot.keyboard.press('Control+z');
await sleep(400);
check(!!(await cardOf(own.id)), "assistant: but undo doesn't delete it");
await card(bot, own.id).click();
await sleep(500);
const actions = await bot.textContent('.item-actions');
check(/Labels/.test(actions) && /Color/.test(actions), 'assistant: has the actions for its own card', actions);
await bot.click('.item-actions [aria-label="Labels"]');
await bot.fill('[aria-label="Find or create a label"]', 'plan');
await bot.keyboard.press('Enter');
await sleep(400);
check((await cardOf(own.id)).data.labels?.[0] === 'plan', 'assistant: labels it');
await shot(bot, 'assistant');
await bot.keyboard.press('Escape');

// A link: no preview is fetched for it, the address is the title.
await bot.mouse.click(700, 700);
await bot.evaluate(() => {
  const dt = new DataTransfer();
  dt.setData('text/plain', 'https://example.com/page');
  document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
});
await sleep(700);
const link = (await api('GET', '/api/boards/root')).cards.find((c) => c.data.url === 'https://example.com/page');
check(link?.data.title === 'https://example.com/page' && link.data.loading === false, 'assistant: a pasted link is saved with its address as the title', JSON.stringify(link?.data));
check(!bot.refused.length && !guest.refused.length, 'the app never asks for something the role may not have', [...bot.refused, ...guest.refused].join(', '));
check(!bot.errors.length && !guest.errors.length, 'no errors on the page', [...bot.errors, ...guest.errors].join(' | '));

// A stored javascript: link does nothing when opened, also for master.
await page.goto(BASE + '/');
await page.waitForSelector(`[data-card-id="${evil.id}"]`);
let popups = 0;
context.on('page', () => popups++);
await card(page, evil.id).dblclick();
await sleep(400);
check(popups === 0 && (await page.title()) !== 'hacked', 'a javascript: link never opens');
await page.keyboard.press('Escape');

// /keys for the others
for (const [name, p] of [['assistant', bot], ['visitor', guest]]) {
  await p.goto(BASE + '/keys');
  await p.waitForSelector('.keys-box');
  check(/Page not found/.test(await p.textContent('.keys-box')) && (await p.locator('.keys-form').count()) === 0, `${name}: /keys is not there`);
  await p.goto(BASE + '/');
  await p.waitForSelector('.canvas');
}

// ---------- history ----------
await page.click('[aria-label="History"]');
await page.waitForSelector('.hist-entry');
const lines = await page.locator('.hist-line').allTextContents();
check(lines.some((l) => /Board bot added card/.test(l)) && lines.some((l) => /Board bot moved card “Plan made by the bot/.test(l)) && lines.some((l) => /Master added password “Visitor 1”/.test(l)), 'history: who did what', lines.join(' | '));
await page.locator('.hist-line', { hasText: 'Board bot moved card' }).first().click();
check(/Place.*→/.test(await page.textContent('.hist-change')), 'history: a move shows from where to where');
await page.locator('.hist-line', { hasText: 'Board bot changed card “Plan made' }).first().click();
await shot(page, 'history');
check(/plan/.test((await page.locator('.hist-change').allTextContents()).join(' ')), 'history: an edit shows the new value');
await page.locator('.hist-change a').first().click();
check((await page.locator('.hist-panel').count()) === 0 && page.url().includes('focus='), 'history: a card can be opened from it');

// ---------- remove ----------
await page.goto(BASE + '/keys');
await page.waitForSelector('.keys-row');
page.once('dialog', (d) => d.accept());
await page.locator('.keys-row', { hasText: 'Board bot' }).locator('text=Remove').click();
await bot.waitForSelector('.login-box', { timeout: 10000 });
check(true, "removing a password sends its open page to the sign-in within seconds");
check((await guest.locator('.canvas').count()) === 1, 'the others stay signed in');

// ---------- phone ----------
const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
const pp = await phone.newPage();
await pp.goto(BASE + '/keys');
await pp.fill('input[type=password]', PASSWORD);
await pp.click('button[type=submit]');
await pp.waitForSelector('.keys-row');
check(await pp.evaluate(() => document.querySelector('.keys-page').scrollWidth <= innerWidth), '/keys fits a phone');
await sleep(1500); // the start-up animation
await shot(pp, 'keys-phone');
await pp.goto(BASE + '/');
await pp.waitForSelector('.canvas');
check(!(await pp.locator('.history-btn').isVisible()), 'phone: no history button in the bar');
await pp.click('[aria-label="Menu"]');
await pp.locator('.menu-panel button', { hasText: 'History' }).click();
await pp.waitForSelector('.hist-entry');
check(await pp.evaluate(() => document.querySelector('.hist-panel').getBoundingClientRect().right <= innerWidth), 'phone: history is in the Menu, and fits');
await sleep(1500);
await shot(pp, 'history-phone');

await browser.close();
done();
