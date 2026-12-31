// Ctrl+Z right after a change, before the server has answered it: takes back that change, not the one before.
// Needs a server on ZB_URL with an empty data dir.
import { api, check, done, drag, launch, login, showTools, sleep } from './lib.mjs';

const [a, b] = (await api('POST', '/api/boards/root/cards', {
  cards: [
    { type: 'note', x: 60, y: 60, data: { html: '<p>one</p>' } },
    { type: 'note', x: 500, y: 60, data: { html: '<p>two</p>' } },
  ],
})).cards;
const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const el = (c) => page.locator(`[data-card-id="${c.id}"]`);
const board = () => api('GET', '/api/boards/root');
await el(b).waitFor();
// A slow line: every change takes 0.8 s to be answered.
let refuse = false;
await page.route(/\/api\/.*/, async (route) => {
  if (route.request().method() === 'GET') return route.continue();
  await sleep(800);
  return refuse ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"No"}' }) : route.continue();
});
const draw = async () => {
  await showTools(page);
  await page.click('.tb-tools [aria-label="Draw"]');
  await drag(page, { x: 400, y: 500 }, { x: 600, y: 520 });
  await page.click('.draw-save');
  await page.waitForSelector('.card-drawing');
};
const undo = () => page.keyboard.press('Control+z');

await draw();
await undo();
await sleep(200);
check((await page.locator('.card-drawing').count()) === 0, 'a new drawing goes at once');
await sleep(2200);
check((await board()).cards.length === 2 && (await page.locator('.card-drawing').count()) === 0, 'and is gone on the server');

// Deleted, then undone at once: the drawing made before it stays.
await draw();
await sleep(1200);
await el(a).click();
await page.keyboard.press('Escape');
await el(a).click();
await page.keyboard.press('Delete');
await sleep(100);
await undo();
await sleep(2600);
let now = await board();
check(now.cards.some((c) => c.id === a.id) && (await el(a).count()) === 1, 'a deleted card comes back');
check(now.cards.some((c) => c.type === 'drawing'), 'what was made before it stays');

// A change the server refuses leaves no undo step behind: Ctrl+Z then takes back the one before.
refuse = true;
await draw().catch(() => {});
await sleep(1400);
refuse = false;
check((await page.locator('.card-drawing').count()) === 1, 'a refused drawing goes away');
await undo();
await sleep(2200);
now = await board();
check(!now.cards.some((c) => c.type === 'drawing') && now.cards.length === 2, 'Ctrl+Z after it takes back the one before', now.cards.map((c) => c.type).join());

check(!errors.length, 'no page errors', errors.join('; '));
await browser.close();
done();
