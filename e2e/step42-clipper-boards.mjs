// Which boards the Clipper's picker lists: Home and the boards on it until you choose others, in
// Menu → Browser extension or by right-clicking a board card. Typing finds every board.
// Needs an empty data dir. Loads the extension into Edge; serves a test site on SITE_PORT (default 4602).
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { api, BASE, check, done, PASSWORD, sleep, solidPng, noHowTo } from './lib.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright-core');
const SITE = `http://localhost:${process.env.SITE_PORT || 4602}`;
const site = http
  .createServer((req, res) => {
    const png = req.url === '/a.png';
    res.writeHead(200, { 'content-type': png ? 'image/png' : 'text/html' });
    res.end(png ? solidPng(400, 300, [40, 160, 80]) : '<!doctype html><title>Site</title><body style="margin:40px"><img src="/a.png" width="400" height="300">');
  })
  .listen(Number(new URL(SITE).port));

// Home ─ Books ─ Witcher ─ Maps,  Home ─ Kitchen, and enough others for the Menu's search box
const mk = async (parent, title, x = 60, y = 60) => (await api('POST', `/api/boards/${parent}/cards`, { cards: [{ type: 'board', x, y, title }] })).cards[0];
const booksCard = await mk('root', 'Books');
const books = booksCard.child.id;
await mk('root', 'Kitchen', 400);
const witcherCard = await mk(books, 'Witcher');
const witcher = witcherCard.child.id;
await mk(witcher, 'Maps');
for (let i = 0; i < 8; i++) await mk(witcher, `Chapter ${i}`, 60, 200 + i * 150);
const listed = async () => (await api('GET', '/api/boards')).boards.filter((b) => b.clipper).map((b) => b.title).join(',');
check((await listed()) === 'Books,Home,Kitchen', 'by default: Home and the boards on it', await listed());

const { token } = await api('GET', '/api/token');
const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-ext-'));
fs.cpSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'extension'), ext, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-profile-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: process.env.PW_CHANNEL || 'msedge',
  headless: !process.env.HEADED,
  viewport: { width: 1200, height: 800 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
await noHowTo(ctx);
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
await sw.evaluate(({ server, token }) => chrome.storage.local.set({ server, token, board: 'root' }), { server: BASE, token });

// The picker's shadow root is closed to the page: read it through the debugging protocol.
const page = ctx.pages()[0];
await page.goto(SITE + '/');
await page.waitForFunction(() => document.images[0].complete && document.querySelector('zboard-clipper'));
const dbg = await ctx.newCDPSession(page);
async function rows() {
  const { root } = await dbg.send('DOM.getDocument', { depth: -1, pierce: true });
  const out = [];
  const text = (n) => (n.nodeType === 3 ? n.nodeValue : (n.children || []).map(text).join('|'));
  const walk = (n) => {
    const attr = (name) => ((n.attributes || []).includes(name) ? n.attributes[n.attributes.indexOf(name) + 1] : '');
    // "*" marks a root board (bold), ">" each step of indent
    if (n.nodeName === 'BUTTON' && /\brow\b/.test(attr('class')))
      out.push('>'.repeat((parseInt(attr('style').match(/padding-left: (\d+)/)?.[1] || 12) - 12) / 14) + (/\broot\b/.test(attr('class')) ? '*' : '') + text(n));
    for (const c of [...(n.children || []), ...(n.shadowRoots || [])]) walk(c);
  };
  walk(root);
  return out.join(',');
}
async function openPicker() {
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await page.mouse.move(700, 700);
  await sleep(400);
  await page.mouse.move(240, 190, { steps: 3 });
  await sleep(200);
  await page.mouse.click(70, 56);
  await sleep(700);
}
await openPicker();
let r = await rows();
check(r === '*Home|last used,*Home,*Books,*Kitchen', 'the picker lists only those', r);
if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'clipper-picker.png') });
await page.keyboard.type('map');
await sleep(150);
r = await rows();
check(r === 'Maps|Home › Books › Witcher', 'typing finds a board that is not listed', r);

// Choosing in ZBoard: Menu → Browser extension
const zb = await ctx.newPage();
const errors = [];
zb.on('pageerror', (e) => errors.push(e.message));
await zb.goto(BASE + '/');
await zb.fill('input[type=password]', PASSWORD);
await zb.click('button[type=submit]');
await zb.waitForSelector('.canvas');
await zb.click('button[aria-label="Menu"]');
await zb.click('text=Boards in the Clipper');
await zb.waitForSelector('.clipper-boards');
const box = (name) => zb.locator('.clipper-boards label', { hasText: name }).locator('input');
check((await box('Books').isChecked()) && !(await box('Maps').isChecked()), 'the Menu shows the same boards ticked');
await box('Kitchen').click();
await zb.fill('.clipper-find', 'map');
check((await zb.locator('.clipper-boards label').count()) === 1, 'the Menu list can be searched');
await box('Maps').click();
await zb.fill('.clipper-find', '');
await sleep(400);
if (process.env.SHOT_DIR) {
  await zb.locator('.clipper-boards').scrollIntoViewIfNeeded();
  await zb.screenshot({ path: path.join(process.env.SHOT_DIR, 'clipper-menu.png') });
}
check((await listed()) === 'Books,Home,Maps', 'ticking and unticking is saved', await listed());
await openPicker();
r = await rows();
check(r === '*Home|last used,*Home,*Books,>Maps|in Witcher', 'the picker follows: a nested board sits under its listed parent, naming the board between', r);
const set = async (id, clipper) => api('PATCH', `/api/boards/${id}`, { data: { clipper } });
await set(witcher, true);
await openPicker();
r = await rows();
check(r === '*Home|last used,*Home,*Books,>Witcher,>>Maps', 'a parent and two boards inside it show as a tree', r);
if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'clipper-tree.png'), clip: { x: 40, y: 40, width: 300, height: 260 } });
await set(books, false);
await openPicker();
r = await rows();
check(r === '*Home|last used,*Home,Witcher|in Books,>Maps', 'without the root board, the hint says where they are', r);
await set(books, null);

await zb.bringToFront();
await zb.reload();
await zb.click('button[aria-label="Menu"]');
await zb.click('text=Boards in the Clipper');
await zb.click('text=Back to top-level boards only');
await sleep(400);
check((await listed()) === 'Books,Home,Kitchen', 'back to the default', await listed());

// Choosing on the board: right-click a board card
await zb.goto(`${BASE}/#/b/${books}`);
await zb.reload();
const card = zb.locator(`[data-card-id="${witcherCard.id}"]`).first();
await card.waitFor();
const menuClick = async (label) => {
  await card.click({ button: 'right' });
  await zb.locator('.ctx-item', { hasText: label }).click();
  await sleep(400);
};
await menuClick('Show in Clipper list');
check((await listed()) === 'Books,Home,Kitchen,Witcher', 'right-click a board card → Show in Clipper list', await listed());
await menuClick('Hide from Clipper list');
check((await listed()) === 'Books,Home,Kitchen', 'and hide it again', await listed());

// A copy of a chosen board isn't chosen too
await api('PATCH', `/api/boards/${witcher}`, { data: { clipper: true } });
await card.click();
await zb.keyboard.press('Control+d');
await sleep(800);
const all = (await api('GET', '/api/boards')).boards.filter((b) => b.title.startsWith('Witcher'));
check(all.length === 2 && all.filter((b) => b.clipper).length === 1, 'a duplicated board does not join the list', JSON.stringify(all));
check(!errors.length, 'no page errors', errors.join(' | '));

await ctx.close();
site.close();
for (const d of [ext, profile]) fs.rmSync(d, { recursive: true, force: true });
done();
