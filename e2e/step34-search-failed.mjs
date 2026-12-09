// Search when the server can't answer: the panel says "Search failed" (never "No matches"), "Try again"
// shows "Searching…" and runs the search again, and focus stays in the search box throughout.
// Needs a server on ZB_URL started from an empty data dir.
import { api, BASE, check, done, launch, login, sleep } from './lib.mjs';

await api('GET', '/api/me');
await api('POST', '/api/boards/root/cards', { cards: [{ type: 'note', x: 60, y: 60, data: { html: '<p>Brass rivet colours</p>' } }] });

const browser = await launch();
const { page } = await login(browser);
const text = async () => (await page.locator('.search-results').textContent()) || '';

await page.route('**/api/search**', (r) => r.abort('connectionrefused'));
await page.keyboard.press('Control+k');
await page.waitForSelector('.search-panel');
await page.keyboard.type('rivet');
await sleep(600);
check(/Search failed/.test(await text()), 'a failed search says "Search failed"', await text());
check(!/No matches/.test(await text()), 'and not "No matches"');

await page.click('.sr-retry');
await sleep(150);
check(/Searching/.test(await text()), 'Try again shows "Searching…" even when the server refuses at once', await text());
await sleep(500);
check(/Search failed/.test(await text()), 'then says it failed again');
check(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search'), 'focus stays in the search box');

// A 200 that isn't the API's JSON (a proxy's login page) is a failure, not an endless "Searching…".
await page.unroute('**/api/search**');
await page.route('**/api/search**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>Sign in</html>' }));
await page.click('.sr-retry');
await sleep(700);
check(/Search failed: Unexpected answer from the server/.test(await text()), 'a 200 page that is not JSON says the search failed', await text());

// Keyboard: Space and Enter on a focused Try again both run it and put focus back in the box.
for (const key of ['Space', 'Enter']) {
  await page.focus('.sr-retry');
  const before = Date.now();
  const req = page.waitForRequest('**/api/search**', { timeout: 2000 }).catch(() => null);
  await page.keyboard.press(key);
  check((await req) !== null, `${key} on Try again searches again`, `${Date.now() - before} ms`);
  check(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search'), `and puts focus back in the box (${key})`);
  check(!(await page.locator('.canvas.panning').count()), `and does not pan the board (${key})`);
  await sleep(700);
}

await page.unroute('**/api/search**');
await page.click('.sr-retry');
await sleep(700);
check((await page.locator('.search-results li:not(.sr-empty)').count()) === 1, 'once the server answers, Try again shows the result');
await page.keyboard.press('Escape');
await sleep(200);
check(!(await page.locator('.search-panel').count()), 'Esc still closes the panel');

await browser.close();
done();
