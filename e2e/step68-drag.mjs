// A drag moves only the dragged cards on the page; the board's list of cards gets them on the drop. So: they stay
// under the pointer and their arrow with them, also when the board is drawn again meanwhile, when they come out of a
// column, when they are let go where they were, and when the drag is cancelled.
// Needs a server on ZB_URL started from an empty data dir.
import { api, center, check, done, launch, login, sleep } from './lib.mjs';

const make = async (cards) => (await api('POST', '/api/boards/root/cards', { cards })).cards;
const note = (x, y, html, more = {}) => ({ type: 'note', x, y, w: 200, data: { html }, ...more });
const [a, b, col] = await make([note(100, 100, 'A'), note(700, 500, 'B'), { type: 'column', x: 1000, y: 80, data: { title: 'Column' } }]);
const [kid] = await make([note(0, 0, 'in the column', { column_id: col.id, sort: 1 })]);
await api('POST', '/api/boards/root/arrows', { from_card: a.id, to_card: b.id });
const saved = async (x) => (await api('GET', '/api/boards/root')).cards.find((c) => c.id === x.id);

const browser = await launch();
const { page } = await login(browser, { width: 1500, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.evaluate(() => localStorage.setItem('zb:view:root', JSON.stringify({ x: 0, y: 0, s: 1 })));
await page.reload();
const card = (x) => page.locator(`[data-card-id="${x.id}"]`);
await card(a).waitFor();
await sleep(500);
// Its place on the board. During a drag the engine draws it beside that, with `translate`.
const at = (x) =>
  card(x).evaluate((el) => {
    const [dx = 0, dy = 0] = el.style.translate.split(' ').map((v) => parseFloat(v) || 0);
    return { x: parseFloat(el.style.left) + dx, y: parseFloat(el.style.top) + dy };
  });
const line = () => page.locator('.arrow-line').first().evaluate((el) => ['x1', 'y1', 'x2', 'y2'].map((k) => +el.getAttribute(k)).join());
const same = (p, x, y) => Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1;
const pull = async (x, dx, dy) => {
  const p = await center(card(x));
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(p.x + (dx * i) / 6, p.y + (dy * i) / 6);
  await sleep(80);
  return p;
};

// Under the pointer, with its arrow.
const line0 = await line();
const from = await pull(a, 120, 60);
check(same(await at(a), 220, 160), 'the card is under the pointer during the drag', JSON.stringify(await at(a)));
const line1 = await line();
check(line1 !== line0, 'its arrow follows during the drag');
// In the same frame, not one later. Straight down, where the arrow leaves from the card's lower edge. A resize observer
// looks after everything that the frame's own callbacks did, just before the browser draws.
await page.evaluate((id) => {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.cssText = 'position:fixed;width:1px;height:1px;visibility:hidden';
  const el = document.querySelector(`[data-card-id="${id}"]`);
  const arrow = document.querySelector('.arrow-line');
  const seen = (window.seen = []);
  const top = () => parseFloat(el.style.top) + (parseFloat(el.style.translate.split(' ')[1]) || 0);
  new ResizeObserver(() => seen.push([top(), +arrow.getAttribute('y1') - top() - el.offsetHeight])).observe(probe);
  const tick = (i) => {
    probe.style.width = `${1 + (i % 2)}px`;
    window.ticking = requestAnimationFrame(() => tick(i + 1));
  };
  tick(0);
}, a.id);
for (let i = 1; i <= 20; i++) await page.mouse.move(from.x + 120, from.y + 60 + i * 8);
for (let i = 19; i >= 0; i--) await page.mouse.move(from.x + 120, from.y + 60 + i * 8);
const seen = await page.evaluate(() => (cancelAnimationFrame(window.ticking), window.seen));
const moving = seen.filter(([top], i) => i && top !== seen[i - 1][0]);
const apart = moving.filter(([, gap]) => Math.abs(gap) > 1.5);
check(moving.length > 10 && !apart.length, 'card and arrow move in the same frame', `${apart.length} of ${moving.length} frames apart: ${JSON.stringify(apart.slice(0, 4))}`);
await sleep(80);
// The board is drawn again: another device writes in this very card and adds one.
await api('PATCH', '/api/cards', { cards: [{ id: a.id, data: { html: 'A, changed elsewhere' } }] });
await make([note(100, 600, 'new from elsewhere')]);
await page.getByText('new from elsewhere').waitFor({ timeout: 8000 }).catch(() => {});
await sleep(100);
check(same(await at(a), 220, 160), 'a change from another device leaves it under the pointer', JSON.stringify(await at(a)));
// Back to where it was, and let go there in the same moment.
await page.mouse.move(from.x + 40, from.y + 40);
await page.mouse.move(from.x, from.y);
await page.mouse.up();
await sleep(500);
check(same(await at(a), 100, 100) && (await line()) === line0, 'let go where it was: card and arrow are back there', JSON.stringify(await at(a)));

// A quick drop: the last move and the release before the next frame.
const q = await center(card(a));
await page.mouse.move(q.x, q.y);
await page.mouse.down();
await page.mouse.move(q.x + 30, q.y);
await page.mouse.move(q.x + 200, q.y + 90);
await page.mouse.up();
await sleep(500);
check(same(await at(a), 300, 190) && same(await saved(a), 300, 190), 'a quick drop is shown and saved where it was let go', JSON.stringify([await at(a), await saved(a)]));
await page.keyboard.press('Control+z');
await sleep(500);
check(same(await at(a), 100, 100) && same(await saved(a), 100, 100), 'undo takes it back');

// Cancelled by the browser.
await pull(a, 150, 150);
await card(a).evaluate((el) => el.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, pointerType: 'mouse' })));
await sleep(600);
check(same(await at(a), 100, 100) && (await line()) === line0 && same(await saved(a), 100, 100), 'a cancelled drag puts card and arrow back', JSON.stringify(await at(a)));
await page.mouse.up();

// Out of a column: the page makes a new element for it, which must be under the pointer although that stands still.
const k = await pull(kid, -300, 250);
const box = await card(kid).boundingBox();
check(Math.abs(box.x + box.width / 2 - (k.x - 300)) < 25 && Math.abs(box.y + box.height / 2 - (k.y + 250)) < 25, 'a card pulled out of a column is under the pointer', JSON.stringify([box, k]));
const there = await at(kid);
await page.mouse.up();
await sleep(500);
const out = await saved(kid);
check(out.column_id == null && same(out, there.x, there.y) && same(await at(kid), there.x, there.y), 'and stays and is saved there', JSON.stringify([out.x, out.y, there]));
// Back into it, beside another one.
await pull(kid, 300, -250);
await page.mouse.up();
await sleep(500);
check((await saved(kid)).column_id === col.id && (await card(col).locator(`[data-card-id="${kid.id}"]`).count()) === 1, 'and goes back into the column');

// A column is dragged with a card in it: the arrow to that card follows, and the card keeps its place in the arrow's eyes after.
await api('POST', '/api/boards/root/arrows', { from_card: b.id, to_card: kid.id });
await page.reload();
await card(kid).waitFor();
await sleep(500);
const end = () => page.locator('.arrow-line').nth(1).evaluate((el) => [+el.getAttribute('x2'), +el.getAttribute('y2')]);
const head = card(col).locator('.column-head, .col-head, header').first();
const grab = (await head.count()) ? await center(head) : await card(col).boundingBox().then((r) => ({ x: r.x + r.width / 2, y: r.y + 14 }));
const end0 = await end();
await page.mouse.move(grab.x, grab.y);
await page.mouse.down();
for (let i = 1; i <= 6; i++) await page.mouse.move(grab.x - i * 20, grab.y + i * 30);
await sleep(80);
const end1 = await end();
check(Math.abs(end1[1] - end0[1]) > 120, 'the arrow to a card in a dragged column follows', JSON.stringify([end0, end1]));
await page.mouse.up();
await sleep(500);
const end2 = await end();
check(Math.hypot(end2[0] - end1[0], end2[1] - end1[1]) < 2, 'and is right when the column is let go', JSON.stringify([end1, end2]));

// The board is scrolled and zoomed during a drag: the card stays under the pointer and is dropped there.
const offset = async () => {
  const r = await card(a).boundingBox();
  return [r.x + r.width / 2, r.y + r.height / 2];
};
const s0 = await center(card(a));
await page.mouse.move(s0.x, s0.y);
await page.mouse.down();
await page.mouse.move(s0.x + 60, s0.y + 60, { steps: 4 });
await page.mouse.wheel(0, 200);
await sleep(200);
const near = ([x, y]) => Math.abs(x - s0.x - 60) < 3 && Math.abs(y - s0.y - 60) < 3;
check(near(await offset()), 'a scroll during a drag leaves the card under the pointer', JSON.stringify([await offset(), s0]));
await page.keyboard.down('Control');
await page.mouse.wheel(0, 120);
await page.keyboard.up('Control');
await sleep(300);
check(near(await offset()), 'and so does a zoom', JSON.stringify([await offset(), s0]));
const put = await at(a);
await page.mouse.up();
await sleep(500);
check(near(await offset()) && same(await saved(a), put.x, put.y), 'and it is dropped there', JSON.stringify([await offset(), put]));

check(!errors.length, 'no errors on the page', errors.join(' | '));
await browser.close();
done();
