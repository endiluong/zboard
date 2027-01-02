// Zeview live drive for the "search" feature: Ctrl+K search panel, results, empty state, failure state.
// Usage (from the checkout under test): ZB_URL=http://localhost:<port> OUT=<dir> PW=<checkout>/e2e/node_modules/playwright-core node drive-search.mjs
// Needs a ZBoard started by zv-app.sh (empty data dir, password testpw). Prints PASS/FAIL lines and FAILS=<n>.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW);
const BASE = process.env.ZB_URL;
const OUT = process.env.OUT || '.';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (ok, name, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ` (${extra})` : ''}`);
  if (!ok) fails++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Seed one note through the real API, as a user would have created it.
const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'testpw' }) });
const cookie = login.headers.get('set-cookie').split(';')[0];
await fetch(BASE + '/api/boards/root/cards', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ cards: [{ type: 'note', x: 80, y: 80, data: { html: '<p>Zeview search probe</p>' } }] }) });

// --disable-gpu --disable-software-rasterizer: without them headless Chromium in WSL never runs
// requestAnimationFrame and every click hangs waiting for the element to be stable.
const browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--disable-software-rasterizer'] });
// Without the windows that show a new browser how things work.
const open = async (options) => {
  const context = await browser.newContext(options);
  await context.addInitScript(() => localStorage.setItem('zb:howto', 'all'));
  return context.newPage();
};
const page = await open({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('  page error:', e.message));
await page.goto(BASE + '/');
await page.fill('input[type=password]', 'testpw');
await page.click('button[type=submit]');
await page.waitForSelector('.canvas');

// 1. Open search with Ctrl+K and find the note.
await page.keyboard.press('Control+k');
await page.waitForSelector('.search-panel');
await page.keyboard.type('probe');
await sleep(600);
const hits = await page.locator('.search-results li:not(.sr-empty)').count();
check(hits >= 1, 'a matching note shows as a result', String(hits));
await page.screenshot({ path: `${OUT}/1-results.png` });

// 2. A query with no match says "No matches".
await page.fill('.search-panel input', 'qqqnothinghere');
await sleep(600);
check((await page.locator('.sr-empty').textContent())?.trim() === 'No matches', 'no match shows "No matches"');
await page.screenshot({ path: `${OUT}/2-no-matches.png` });

// 3. The server can't be reached: the panel says the search failed, not "No matches".
await page.route('**/api/search**', (r) => r.abort('internetdisconnected'));
await page.fill('.search-panel input', 'probe');
await sleep(600);
const failedText = (await page.locator('.sr-failed').textContent().catch(() => '')) || '';
check(/Search failed/.test(failedText), 'a failed search says "Search failed"', failedText);
check(!(await page.locator('.sr-empty', { hasText: 'No matches' }).count()), 'and does not say "No matches"');
// It must read as an error, in the app's danger colour, not the grey of an empty result.
const colours = await page.evaluate(() => {
  const el = document.querySelector('.sr-failed');
  const probe = document.createElement('span');
  probe.style.color = 'var(--danger)';
  document.body.append(probe);
  const want = getComputedStyle(probe).color;
  probe.remove();
  return { got: el && getComputedStyle(el).color, want };
});
check(colours.got === colours.want, 'the failure is shown in the danger colour', JSON.stringify(colours));
await page.screenshot({ path: `${OUT}/3-failed.png` });

// 4. Connection back: "Try again" runs the search again and shows the result.
await page.unroute('**/api/search**');
await page.click('.sr-retry');
await sleep(600);
const after = await page.locator('.search-results li:not(.sr-empty)').count();
check(after >= 1 && !(await page.locator('.sr-failed').count()), '"Try again" shows the results once the server answers', String(after));
await page.screenshot({ path: `${OUT}/4-retried.png` });

// 5. A retry that fails again: the panel shows it is trying, focus stays in the box, Esc still closes.
let release;
await page.route('**/api/search**', async (r) => {
  await new Promise((res) => (release = res));
  await r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Server error: disk full.' }) });
});
await page.fill('.search-panel input', 'probe2');
await sleep(400);
release();
await sleep(300);
const reason = (await page.locator('.sr-failed').textContent()) || '';
check(/disk full\. Try again/.test(reason) && !reason.includes('..'), 'a server reason ending in "." shows one period', reason);
await page.click('.sr-retry');
await sleep(250);
check(/Searching/.test((await page.locator('.search-results').textContent()) || ''), 'while Try again runs, the panel says "Searching…"');
await page.screenshot({ path: `${OUT}/5-retrying.png` });
release();
await sleep(300);
check(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search'), 'after a click on Try again, focus is back in the search box');
await page.keyboard.type('x');
check((await page.inputValue('.search-panel input')) === 'probe2x', 'typing after a failed retry reaches the search box');
release?.();
await sleep(300);
release?.();
await page.keyboard.press('Escape');
await sleep(200);
check(!(await page.locator('.search-panel').count()), 'Esc closes the panel after a failed retry');

// 5b. Server refuses at once (really down): Try again still shows "Searching…" for a moment.
await page.keyboard.press('Control+k');
await page.waitForSelector('.search-panel');
await page.route('**/api/search**', (r) => r.abort('connectionrefused'));
await page.keyboard.type('probe');
await sleep(600);
await page.click('.sr-retry');
await sleep(150);
check(/Searching/.test((await page.locator('.search-results').textContent()) || ''), 'with the server refusing at once, Try again shows "Searching…" for a moment');
await sleep(500);
check(/Search failed/.test((await page.locator('.search-results').textContent()) || ''), 'then the failure again');
check(await page.evaluate(() => document.querySelector('.sr-failed [role=alert]') !== null && !document.querySelector('li[role=alert]')), 'the alert is on the message text, not the list item');
await page.keyboard.press('Escape');
await page.unroute('**/api/search**');

// 6. Keyboard retry that succeeds: focus stays in the box, arrows and typing keep working.
await page.unroute('**/api/search**');
await page.keyboard.press('Control+k');
await page.waitForSelector('.search-panel');
await page.route('**/api/search**', (r) => r.abort('internetdisconnected'));
await page.keyboard.type('probe');
await sleep(600);
await page.unroute('**/api/search**');
await page.keyboard.press('Tab');
check(await page.evaluate(() => document.activeElement?.classList.contains('sr-retry') || document.activeElement?.classList.contains('search-cancel')), 'Try again is reachable with Tab');
await page.focus('.sr-retry');
await page.keyboard.press('Enter');
await sleep(600);
check(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search'), 'after a keyboard retry, focus is back in the search box');
check((await page.locator('.search-results li:not(.sr-empty)').count()) >= 1, 'and the results show');

// 7. Phone: the failure reads as one centred line of text with the button inline.
const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await phone.goto(BASE + '/');
await phone.fill('input[type=password]', 'testpw');
await phone.click('button[type=submit]');
await phone.waitForSelector('.canvas');
await phone.route('**/api/search**', (r) => r.abort('internetdisconnected'));
await phone.locator('[aria-label="Search"]').first().click();
await phone.waitForSelector('.search-panel');
await phone.keyboard.type('probe');
await sleep(600);
check((await phone.locator('.sr-failed').evaluate((el) => getComputedStyle(el).display)) === 'block', 'on a phone the failure is one block of text, not two columns');
await phone.screenshot({ path: `${OUT}/7-phone-failed.png` });

await browser.close();
console.log(`FAILS=${fails}`);
process.exitCode = fails ? 1 : 0;
