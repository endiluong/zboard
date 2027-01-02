// Resizing a card by its handle: the card, its frame and its arrows follow the pointer while it moves,
// the new width is saved once on release, undo brings the old one back, and a cancelled pull changes nothing.
// Needs a server on ZB_URL started from an empty data dir. SHOT_DIR (optional) gets screenshots.
import { api, BASE, center, check, done, launch, login, sleep } from './lib.mjs';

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

// In the same frame, not one later: a resize observer looks after the frame's own callbacks, just before the browser draws.
await page.evaluate((id) => {
  const el = document.querySelector(`[data-card-id="${id}"]`);
  const line = document.querySelector('.arrow-line');
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.cssText = 'position:fixed;width:1px;height:1px;visibility:hidden';
  const seen = (window.seen = []);
  new ResizeObserver(() => seen.push([el.offsetWidth, +line.getAttribute('x1') - parseFloat(el.style.left) - el.offsetWidth])).observe(probe);
  const tick = (i) => {
    probe.style.width = `${1 + (i % 2)}px`;
    window.ticking = requestAnimationFrame(() => tick(i + 1));
  };
  tick(0);
}, note.id);
for (let i = 1; i <= 16; i++) await page.mouse.move(at.x + 160 + i * 10, at.y);
for (let i = 15; i >= 0; i--) await page.mouse.move(at.x + 160 + i * 10, at.y);
const seen = await page.evaluate(() => (cancelAnimationFrame(window.ticking), window.seen));
const moving = seen.filter(([w], i) => i && w !== seen[i - 1][0]);
const apart = moving.filter(([, gap]) => Math.abs(gap) > 1.5);
check(moving.length > 10 && !apart.length, 'its edge and the arrow move in the same frame', `${apart.length} of ${moving.length} frames apart`);
await frames();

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

// Another device makes it wider while it is held, then the pull is cancelled: the newer width stays.
at = await grab(labelled);
await pull(at, 40);
await api('PATCH', '/api/cards', { cards: [{ id: labelled.id, w: 700 }] });
await sleep(600);
await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' })));
await frames();
check(near((await box(labelled)).width, 350) && (await saved(labelled)) === 700, 'a width changed elsewhere during a cancelled pull stays', String((await box(labelled)).width));
await page.mouse.up();

// With several cards selected only the one whose handle is pulled gets another width.
const others = async () => (await api('GET', '/api/boards/root')).cards.filter((c) => c.id !== note.id).map((c) => `${c.id}:${c.w}`).join();
const wide = [await saved(note), await others()];
await page.keyboard.press('Control+a');
await sleep(100);
at = await center(frame(note).locator('[data-handle="resize"]'));
await page.mouse.move(at.x, at.y);
await page.mouse.down();
await pull(at, 30);
await page.mouse.up();
await sleep(400);
check((await saved(note)) === wide[0] + 60 && (await others()) === wide[1], 'with everything selected, only the pulled card is resized', `${wide[0]} -> ${await saved(note)}`);
await page.keyboard.press('Escape');

// Another device deletes the card while it is held: letting go saves nothing.
const [gone] = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'note', x: 1500, y: 80, w: 240, data: { html: 'Gone soon' } }] })).cards;
await page.waitForSelector(`[data-card-id="${gone.id}"]`);
patches.length = 0;
at = await grab(gone);
await pull(at, 40);
await api('POST', '/api/cards/delete', { ids: [gone.id] });
await page.waitForSelector(`[data-card-id="${gone.id}"]`, { state: 'detached', timeout: 3000 }).catch(() => {});
const left = await page.locator(`[data-card-id="${gone.id}"]`).count();
await page.mouse.move(at.x + 60, at.y);
await page.mouse.up();
await sleep(300);
check(left === 0 && patches.length === 0, 'a card deleted elsewhere while it is held is not saved again', JSON.stringify({ left, patches }));

// Touch: one finger holds a handle while another picks up and moves a second card. Whichever lifts first,
// both changes are kept. With the engine's gestures the second finger does nothing: only the resize is kept.
const phone = await login(browser, { width: 1000, height: 800 }, { hasTouch: true });
phone.page.on('pageerror', (e) => errors.push(e.message));
await phone.page.waitForSelector(`[data-card-id="${target.id}"]`);
await phone.page.evaluate(() => localStorage.setItem('zb:view:root', JSON.stringify({ x: 0, y: 0, s: 0.5 })));
const cdp = await phone.context.newCDPSession(phone.page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
for (const first of ['resize', 'drag']) {
  await phone.page.reload();
  await phone.page.waitForSelector(`[data-card-id="${target.id}"]`);
  await sleep(700);
  const was = (await api('GET', '/api/boards/root')).cards;
  const n0 = was.find((c) => c.id === note.id);
  const t0 = was.find((c) => c.id === target.id);
  const nb = await phone.page.locator(`[data-card-id="${note.id}"]`).boundingBox();
  await phone.page.touchscreen.tap(nb.x + 20, nb.y + 8);
  await sleep(400);
  const h = await center(phone.page.locator(`[data-handle-for="${note.id}"] [data-handle="resize"]`));
  const t = await center(phone.page.locator(`[data-card-id="${target.id}"]`));
  const [one, two] = [(dx) => [1, h.x + dx, h.y], (dy) => [2, t.x, t.y + dy]];
  await touch('touchStart', [one(0)]);
  await touch('touchMove', [one(10)]);
  await touch('touchStart', [one(10), two(0)]);
  await sleep(450); // held long enough to pick the card up
  for (const d of [15, 30, 40]) {
    await touch('touchMove', [one(10 + d / 2), two(d)]);
    await sleep(30);
  }
  await touch('touchMove', first === 'resize' ? [two(40)] : [one(30)]); // a finger that isn't listed is lifted
  await sleep(100);
  await touch('touchMove', first === 'resize' ? [two(50)] : [one(40)]);
  await sleep(50);
  await touch('touchEnd', []);
  await sleep(600);
  const now = (await api('GET', '/api/boards/root')).cards;
  const [w, y] = [now.find((c) => c.id === note.id).w - n0.w, now.find((c) => c.id === target.id).y - t0.y];
  const stuck = await phone.page.locator('.card.dragging').count();
  const want = first === 'resize' ? [60, 0] : [80, 0];
  check(near(w, want[0], 3) && near(y, want[1], 3) && !stuck, `two fingers, the ${first} let go first: the resize is kept, the other finger did nothing`, JSON.stringify({ w, y, stuck }));
}

check(!errors.length, 'no page errors', errors.join());
await browser.close();
done();
