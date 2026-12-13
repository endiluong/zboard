// Search looks top-down from the board you are on: that board and every board under it. From Home it
// looks everywhere. Needs a server on ZB_URL started from an empty data dir. SHOT_DIR gets a screenshot.
import { api, BASE, check, done, launch, login, sleep } from './lib.mjs';

// Home ─ Painting ─ Metals ─ Gold leaf
//      └ Kitchen
const mk = async (parent, title, x = 60) => (await api('POST', `/api/boards/${parent}/cards`, { cards: [{ type: 'board', x, y: 60, title }] })).cards[0].child.id;
const painting = await mk('root', 'Painting');
const kitchen = await mk('root', 'Kitchen', 260);
const metals = await mk(painting, 'Metals');
const gold = await mk(metals, 'Gold leaf');
const note = async (board, html) => (await api('POST', `/api/boards/${board}/cards`, { cards: [{ type: 'note', x: 300, y: 300, data: { html } }] })).cards[0].id;
const nHome = await note('root', 'brush on home #wip');
const nPaint = await note(painting, 'brush in painting #wip');
const nMetal = await note(metals, 'brush in metals');
const nGold = await note(gold, 'brush deep in gold leaf #wip');
const nKitchen = await note(kitchen, 'brush for the dishes #wip');

const ids = async (q, within) => (await api('GET', `/api/search?q=${encodeURIComponent(q)}${within ? `&in=${within}` : ''}`)).results.map((r) => r.id).sort();
const want = (...a) => a.sort().join(',');
check((await ids('brush')).join(',') === want(nHome, nPaint, nMetal, nGold, nKitchen), 'no scope: everything');
check((await ids('brush', 'root')).join(',') === want(nHome, nPaint, nMetal, nGold, nKitchen), 'from Home: everything');
check((await ids('brush', painting)).join(',') === want(nPaint, nMetal, nGold), 'from Painting: it and every board under it, not Home or Kitchen');
check((await ids('brush', metals)).join(',') === want(nMetal, nGold), 'from Metals: it and Gold leaf only');
check((await ids('brush', gold)).join(',') === want(nGold), 'from Gold leaf: only itself');
check((await ids('gold', painting)).includes(gold) && !(await ids('painting', painting)).includes(painting), 'boards under it are found by title; the board itself is not');
check((await ids('brush', 'no-such-board')).length === 5, 'an unknown board searches everything');
const tagIds = async (within) => (await api('GET', `/api/search?tag=wip${within ? `&in=${within}` : ''}`)).results.map((r) => r.id).sort().join(',');
check((await tagIds(painting)) === want(nPaint, nGold), '#tag from a board: only cards under it');
check((await tagIds()) === want(nHome, nPaint, nGold, nKitchen), '#tag from Home: everywhere');
const tagCount = async (within) => (await api('GET', `/api/tags${within ? `?in=${within}` : ''}`)).tags.find((t) => t.tag === 'wip')?.count;
check((await tagCount(painting)) === 2 && (await tagCount()) === 4, 'the tag list counts only cards under the board');

// Many matches elsewhere don't push out the ones in scope (the scope is applied before the limit of 60).
await api('POST', `/api/boards/${kitchen}/cards`, { cards: [...Array(70)].map((_, i) => ({ type: 'note', x: 40 * i, y: 600, data: { html: `zeta zeta zeta ${i}` } })) });
await note(gold, 'zeta once');
check((await ids('zeta', painting)).length === 1, 'a match in scope is found even with 70 better matches elsewhere');

// ---------- browser ----------
const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const results = async () => page.locator('.search-results li:not(.sr-empty)').count();

await page.goto(`${BASE}/#/b/${painting}`);
await page.waitForSelector('.canvas');
await sleep(400);
await page.keyboard.press('Control+k');
await page.waitForSelector('.search-panel');
check((await page.locator('.search-scope').textContent()).includes('Painting'), 'the search panel says it searches in Painting');
check((await page.getAttribute('.search-panel input', 'placeholder')).includes('Painting'), 'the box says where it searches');
await page.fill('.search-panel input', 'brush');
await page.waitForFunction(() => document.querySelectorAll('.search-results li:not(.sr-empty)').length > 0);
await sleep(300);
check((await results()) === 3, 'Ctrl+K in Painting finds its 3 notes, not Home’s or Kitchen’s', await results());
if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/search-scoped.png`, clip: { x: 0, y: 0, width: 1100, height: 520 } });
await page.fill('.search-panel input', '');
await sleep(300);
check((await page.locator('.tag-cloud .tag-chip').textContent()).includes('2'), 'the tag cloud counts only this part of the tree');
await page.keyboard.press('Escape');

await page.goto(`${BASE}/#/b/root`);
await page.waitForSelector('.canvas');
await sleep(400);
await page.keyboard.press('Control+k');
await page.waitForSelector('.search-panel');
check((await page.locator('.search-scope').count()) === 0, 'from Home there is no scope line');
await page.fill('.search-panel input', 'brush');
await page.waitForFunction(() => document.querySelectorAll('.search-results li:not(.sr-empty)').length >= 5);
check((await results()) === 5, 'Ctrl+K on Home finds all 5', await results());
check(errors.length === 0, 'no page errors', errors.join('; '));
await browser.close();
done();
