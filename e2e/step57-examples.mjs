// The board engine's example app, in React and in Vue (packages/example): pan, zoom, select, drag, resize and undo
// work the same in both, with nothing of ZBoard in it. Needs no ZBoard server.
//   npm run build -w packages/example && node e2e/step57-examples.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { center, check, done, drag, launch, sleep } from './lib.mjs';

const dir = process.env.EXAMPLE_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '../packages/example/dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const f = path.join(dir, path.normalize(new URL(req.url, 'http://x').pathname));
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ready) => server.listen(0, ready));

const browser = await launch();
for (const app of ['react', 'vue']) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 }, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/favicon|404/.test(m.text()) && errors.push(m.text()));
  await page.goto(`http://localhost:${server.address().port}/${app}.html`);
  const note = (id) => page.locator(`[data-element-id="${id}"]`);
  const box = async (id) => {
    const { x, y, width } = await note(id).boundingBox();
    return [x, y, width].map(Math.round).join();
  };
  const picked = () => page.locator('.note[data-selected]').evaluateAll((all) => all.map((n) => n.dataset.elementId).sort().join());
  const is = async (got, want, name) => {
    let now;
    for (let i = 0; i < 20 && (now = await got()) !== want; i++) await sleep(50);
    check(now === want, `${app}: ${name}`, `${now}, not ${want}`);
  };
  await note('c').waitFor();
  await is(() => box('a'), '40,60,240', 'the notes are where the board says');

  const a = await center(note('a'));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 60, a.y + 150, { steps: 5 });
  await is(() => box('a'), '100,210,240', 'a dragged note follows the pointer');
  check((await note('a').evaluate((n) => n.style.left)) === '40px', `${app}: without a render for every move`);
  await page.mouse.up();
  await is(() => box('a'), '100,210,240', 'and stays where it is dropped');
  await is(picked, 'a', 'it is selected');

  // Its right side, which is there while it is selected.
  const { x, y, width, height } = await note('a').boundingBox();
  await drag(page, { x: x + width, y: y + height / 2 }, { x: x + width + 100, y: y + height / 2 });
  await is(() => box('a'), '100,210,340', 'its right side pulls it wider');
  const undo = page.locator('button', { hasText: 'Undo' });
  await undo.click();
  await is(() => box('a'), '100,210,240', 'undo takes the width back');
  await undo.click();
  await is(() => box('a'), '40,60,240', 'and then the move');

  await drag(page, { x: 20, y: 500 }, { x: 400, y: 30 });
  await is(picked, 'a,b', 'a box over the empty board selects what it touches');
  await is(() => page.locator('.marquee').count().then(String), '0', 'and is gone after it');
  await page.keyboard.down('Shift');
  await page.mouse.click(...Object.values(await center(note('c'))));
  await page.keyboard.up('Shift');
  await is(picked, 'a,b,c', 'Shift adds one');

  await page.mouse.move(500, 500);
  await page.mouse.wheel(50, 100);
  await is(() => box('a'), '-10,-40,240', 'the wheel moves the board');
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  const pct = page.locator('.bar button').first();
  for (let i = 0; i < 20 && (await pct.innerText()) === '100%'; i++) await sleep(50);
  check(parseInt(await pct.innerText()) > 100, `${app}: Ctrl and the wheel zoom in`, await pct.innerText());
  await pct.click();
  await is(() => pct.innerText(), '100%', 'the button goes back to 100%');
  await page.locator('button', { hasText: 'Fit' }).click();
  await is(async () => String((await note('a').boundingBox()).x >= 0 && (await note('c').boundingBox()).x + 240 <= 1200), 'true', 'Fit shows every note');

  // A finger: a quick pull moves the board, a held one the note.
  const net = await page.context().newCDPSession(page);
  const touch = (type, at) => net.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at.x, y: at.y }] : [] });
  const pull = async (from, to, wait) => {
    await touch('touchStart', from);
    await sleep(wait);
    for (let i = 1; i <= 5; i++) await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 5, y: from.y + ((to.y - from.y) * i) / 5 });
    await touch('touchEnd');
  };
  const before = await note('b').boundingBox();
  const from = await center(note('b'));
  await pull(from, { x: from.x, y: from.y + 80 }, 0);
  await is(async () => String(Math.round((await note('a').boundingBox()).y - before.y)), '80', 'a finger that pulls at once moves the board');
  const now = await center(note('b'));
  await pull(now, { x: now.x, y: now.y + 90 }, 400);
  await is(async () => String(Math.round((await note('b').boundingBox()).y - (await note('a').boundingBox()).y)), '90', 'a finger that waits first moves the note');
  check(!errors.length, `${app}: no errors on the page`, errors.join(' | '));
}
await browser.close();
server.close();
done();
