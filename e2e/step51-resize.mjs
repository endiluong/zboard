// Resizing a card by its handle: the card, its frame and its arrows follow the pointer while it moves,
// the new width is saved once on release, undo brings the old one back, and a cancelled pull changes nothing.
// Needs a server on ZB_URL started from an empty data dir. SHOT_DIR (optional) gets screenshots.
import { api, BASE, check, done, launch, login, sleep } from './lib.mjs';

const labels = ['Chewie', 'PDF Tutorials', 'Video Tutorials', 'atmosphere', 'global illumination'];
const { cards } = await api('POST', '/api/boards/root/cards', {
  cards: [
    { type: 'note', x: 100, y: 60, w: 240, data: { html: 'A note that is long enough to need more lines when it gets narrow, and fewer when it gets wide.' } },
    { type: 'note', x: 900, y: 80, w: 240, data: { html: 'Target' } },
    { type: 'column', x: 100, y: 420, w: 280, data: { title: 'Column' } },
    { type: 'note', x: 900, y: 420, w: 240, data: { html: 'Labels', labels } },
  ],
});
const [note, target, column, labelled] = cards;
const kid = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'note', column_id: column.id, sort: 1, data: { html: 'Inside' } }] })).cards[0];
await api('POST', '/api/boards/root/arrows', { from_card: note.id, to_card: target.id });

const browser = await launch();
const { page } = await login(browser, { width: 1440, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const patches = [];
page.on('request', (r) => r.method() === 'PATCH' && r.url().endsWith('/api/cards') && patches.push(r.postDataJSON().cards));
await page.goto(`${BASE}/#/b/root`);
await page.waitForSelector(`[data-card-id="${note.id}"]`);
await page.evaluate(() => localStorage.setItem('zb:view:root', JSON.stringify({ x: 0, y: 0, s: 1 })));
await page.reload();
await page.waitForSelector(`[data-card-id="${note.id}"]`);
await sleep(700);

const box = (c) => page.locator(`[data-card-id="${c.id}"]`).boundingBox();
const frame = (c) => page.locator(`.sel-frame[data-handle-for="${c.id}"]`);
const saved = async (c) => (await api('GET', '/api/boards/root')).cards.find((x) => x.id === c.id).w;
const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
const shot = (name) => process.env.SHOT_DIR && page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function grab(c) {
  const b = await box(c);
  await page.mouse.click(b.x + 12, b.y + 8);
  await sleep(150);
  const h = await frame(c).locator('[data-handle="resize"]').boundingBox();
  const at = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  return at;
}
const pull = async (at, dx) => {
  for (let i = 1; i <= 8; i++) await page.mouse.move(at.x + (dx * i) / 8, at.y);
  await frames();
};

// While it moves.
const before = await box(note);
const arrow = () => page.locator('.arrow-line').first().evaluate((l) => Number(l.getAttribute('x1')));
const x1 = await arrow();
let at = await grab(note);
await pull(at, 160);
let now = await box(note);
check(near(now.width, before.width + 160), 'the card follows the pointer before it is let go', `${before.width} -> ${now.width}`);
check(now.height < before.height, 'its text flows again at the new width', `${before.height} -> ${now.height}`);
const f = await frame(note).boundingBox();
check(near(f.width, now.width) && near(f.height, now.height), 'the frame keeps to the card', JSON.stringify({ f, now }));
check(near(await arrow(), x1 + 160, 2), 'its arrow starts at the new edge', `${x1} -> ${await arrow()}`);
check(patches.length === 0 && (await saved(note)) === 240, 'nothing is saved while the handle is held');
await shot('resize-held');

// Let go, then undo.
await page.mouse.up();
await sleep(500);
now = await box(note);
check(near(now.width, before.width + 160) && (await saved(note)) === 400, 'the new width stays and is saved', String(await saved(note)));
check(patches.length === 1 && patches[0].length === 1 && Object.keys(patches[0][0]).sort().join() === 'id,w', 'one save, of the width only', JSON.stringify(patches));
await page.keyboard.press('Control+z');
await sleep(500);
check(near((await box(note)).width, before.width) && (await saved(note)) === 240, 'undo brings the old width back');

// The least width, and a click that moves nothing.
at = await grab(note);
await pull(at, -400);
check(near((await box(note)).width, 120), 'a card gets no narrower than 120', String((await box(note)).width));
await page.mouse.up();
await sleep(300);
await page.keyboard.press('Control+z');
await sleep(400);
patches.length = 0;
await grab(note);
await page.mouse.up();
await sleep(300);
check(patches.length === 0, 'a click on the handle saves nothing', JSON.stringify(patches));

// At another zoom the card still keeps to the pointer.
await page.evaluate(() => localStorage.setItem('zb:view:root', JSON.stringify({ x: 0, y: 0, s: 0.5 })));
await page.goto('about:blank');
await page.goto(`${BASE}/#/b/root`);
await page.waitForSelector(`[data-card-id="${note.id}"]`);
await sleep(700);
at = await grab(note);
await pull(at, 50);
await page.mouse.up();
await sleep(400);
check((await saved(note)) === 340, 'at 50% zoom, 50 px on screen is 100 on the board', String(await saved(note)));

// The browser takes the pointer away: back to the old width.
patches.length = 0;
at = await grab(note);
await pull(at, 80);
const held = (await box(note)).width;
await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' })));
await frames();
const back = (await box(note)).width;
await page.mouse.up();
await sleep(300);
check(held > 200 && near(back, 170) && patches.length === 0, 'a cancelled pull puts the card back and saves nothing', JSON.stringify({ held, back, patches }));

// A column takes its cards along.
const kidW = (await box(kid)).width;
at = await grab(column);
await pull(at, 60);
check(near((await box(kid)).width, kidW + 60), 'the cards in a column follow its width', `${kidW} -> ${(await box(kid)).width}`);
await page.mouse.up();
await sleep(400);
check((await saved(column)) === 400, "the column's width is saved", String(await saved(column)));

// A card its labels make wider than its own width: the same width held and let go.
at = await grab(labelled);
await pull(at, -50);
const heldW = (await box(labelled)).width;
await page.mouse.up();
await sleep(400);
check(near(heldW, (await box(labelled)).width), 'a card with many labels does not jump on release', `${heldW} -> ${(await box(labelled)).width}`);

check(!errors.length, 'no page errors', errors.join());
await browser.close();
done();
