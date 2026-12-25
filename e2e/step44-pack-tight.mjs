// Arrange > Pack tight: cards of different sizes fitted together by their real drawn sizes; cards that
// overlap move as one; the "Add a caption" row of a selected picture doesn't count; only the selection moves; one undo puts it back. Then 300 cards, most never on screen.
// The packing itself is tested without a browser in zboard-engine: packages/core/test/pack.test.ts.
// Needs a server on ZB_URL started from an empty data dir. SHOT_DIR (optional) gets screenshots.
import { api, BASE, check, done, launch, login, sleep, solidPng } from './lib.mjs';

const GAP = 24;
const board = async (title, x) => (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title, x, y: 60 }] })).cards[0].data.boardId;
const add = async (id, cards) => (await api('POST', `/api/boards/${id}/cards`, { cards })).cards;
const places = async (id) => Object.fromEntries((await api('GET', `/api/boards/${id}`)).cards.map((c) => [c.id, c]));
const text = (n) => `<p>${'Some words to fill the card. '.repeat(n)}</p>`;

await api('GET', '/api/me');
const fd = new FormData();
fd.append('file', new Blob([solidPng(400, 300, [90, 140, 200])], { type: 'image/png' }), 'plain.png');
const pic = (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file;

const small = await board('Pack', 60);
const made = await add(small, [
  { type: 'note', x: 100, y: 100, w: 240, data: { html: text(3) } },
  { type: 'note', x: 420, y: 130, w: 320, data: { html: text(12) } },
  // Exactly the gap above the next card, so its "Add a caption" row reaches into that card when selected.
  { type: 'image', x: 800, y: 110, w: 300, data: { fileId: pic.id } },
  { type: 'image', x: 800, y: 360, w: 200, data: { fileId: pic.id, source_url: 'https://example.com/a' } },
  { type: 'note', x: 120, y: 420, w: 200, data: { html: text(1) } },
  { type: 'note', x: 450, y: 620, w: 520, data: { html: text(2) } },
  // A picture with a note laid on it.
  { type: 'image', x: 1020, y: 420, w: 260, data: { fileId: pic.id } },
  { type: 'note', x: 1100, y: 500, w: 160, data: { html: text(1) } },
  // In a column: goes with its column.
  { type: 'column', x: 130, y: 560, w: 260, title: 'Column', data: { title: 'Column' } },
]);
const [kid] = await add(small, [{ type: 'note', column_id: made[8].id, sort: 1, x: 0, y: 0, data: { html: text(1) } }]);
const [other] = await add(small, [{ type: 'note', x: 2400, y: 1500, data: { html: '<p>not selected</p>' } }]);
const ids = made.map((c) => c.id);
const before = await places(small);

const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const patched = [];
page.on('request', (r) => r.method() === 'PATCH' && r.url().endsWith('/api/cards') && patched.push(r.postDataJSON().cards));
const shot = (name) => process.env.SHOT_DIR && page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });

// Drawn size and place of each card, in board units.
const drawn = () =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('.world [data-card-id]')].map((el) => {
        let [x, y, e] = [0, 0, el];
        for (; e && !e.classList.contains('world'); e = e.offsetParent) [x, y] = [x + e.offsetLeft, y + e.offsetTop];
        return [el.dataset.cardId, { x, y, w: el.offsetWidth, h: el.offsetHeight }];
      })
    )
  );
const apart = (a, b) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
const closest = (rs) => Math.min(...rs.flatMap((a, i) => rs.slice(i + 1).map((b) => apart(a, b))));
const bounds = (rs) => {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};
const packTight = async () => {
  await page.click('[aria-label="Arrange"]');
  await page.click('.pop-row:has-text("Pack tight")');
};

await page.goto(`${BASE}/#/b/${small}`);
await page.waitForSelector(`[data-card-id="${ids[0]}"]`);
await sleep(900);
const sizes = await drawn();
const start = bounds(ids.map((id) => sizes[id]));
const select = async () => {
  for (const [i, id] of ids.entries()) await page.locator(`[data-card-id="${id}"]`).click({ modifiers: i ? ['Shift'] : [], position: { x: 8, y: 8 }, force: true });
  await sleep(200);
};
await select();
await shot('before');
await packTight();
await page.waitForSelector('text=Packed 9 cards together');
await sleep(700);
await shot('after');
check((await page.locator('.sel-frame, .caption-add').count()) === 0, 'the selection is cleared, so the result shows as it is');

const now = await drawn();
const rs = ids.map((id) => now[id]);
check(ids.every((id) => now[id].w === sizes[id].w && now[id].h === sizes[id].h), 'every card keeps its size', JSON.stringify(ids.map((id) => [sizes[id], now[id]])));
check(now[ids[7]].x - now[ids[6]].x === sizes[ids[7]].x - sizes[ids[6]].x && now[ids[7]].y - now[ids[6]].y === sizes[ids[7]].y - sizes[ids[6]].y, 'the note laid on a picture keeps its place on it');
const units = [...rs.slice(0, 6), bounds([rs[6], rs[7]]), rs[8]];
check(closest(units) === GAP, 'nothing overlaps, and the closest cards are exactly the gap apart', closest(units));
const b = bounds(rs);
check(b.x === start.x && b.y === start.y, 'the block starts at the selection’s top-left corner', JSON.stringify([b, start]));
check(b.w / b.h > 0.7 && b.w / b.h < 2.2, 'the block is roughly landscape or square', JSON.stringify(b));
const after = await places(small);
check(after[other.id].x === 2400 && after[other.id].y === 1500, 'a card outside the selection stays put');
check(after[kid.id].column_id === ids[8] && after[kid.id].x === before[kid.id].x, 'a card in a column is left in it');
check(patched.length === 1 && patched[0].every((p) => Object.keys(p).sort().join() === 'id,x,y' && (p.x !== before[p.id].x || p.y !== before[p.id].y)), 'only cards that moved are saved, and only their places', JSON.stringify(patched));

await select();
await packTight();
await page.waitForSelector('text=Nothing to move');
check(patched.length === 1, 'packing again moves nothing and saves nothing');

await page.keyboard.press('Escape');
await page.keyboard.press('Control+z');
await sleep(800);
const back = await places(small);
check(Object.keys(before).every((id) => back[id].x === before[id].x && back[id].y === before[id].y), 'one Ctrl+Z puts every card back');

// 300 cards over a wide area: most have never been on screen when they are selected.
const big = await board('Many', 400);
await add(big, Array.from({ length: 300 }, (_, i) => ({ type: 'note', x: (i % 20) * 900, y: Math.floor(i / 20) * 1300, w: 160 + ((i * 73) % 360), data: { html: text(1 + ((i * 7) % 23)) } })));
const spread = new Set(Object.values(await places(big)).map((c) => `${c.x},${c.y}`));
await page.goto(`${BASE}/#/b/${big}`);
await page.waitForSelector('.card-note');
await sleep(900);
check((await page.locator('.world [data-card-id]').count()) < 300, 'most of the 300 cards are not drawn yet');
await page.keyboard.press('Control+a');
await page.click('[aria-label="Arrange"]');
// From the click until the page can draw again.
const ms = await page.evaluate(async () => {
  const row = [...document.querySelectorAll('.pop-row')].find((e) => e.textContent.includes('Pack tight'));
  const t = performance.now();
  row.click();
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
  return Math.round(performance.now() - t);
});
console.log(`  300 cards: ${ms} ms from click to drawn`);
check(ms < 1500, '300 cards pack without a long freeze', ms);
await page.waitForSelector('text=Packed 300 cards together');
await sleep(1200);
await shot('many');
// Cards the screen should show by their saved places, and doesn't.
const missing = async () => {
  const drawnNow = await drawn();
  const s = await page.evaluate(() => {
    const m = new DOMMatrix(getComputedStyle(document.querySelector('.world')).transform);
    const c = document.querySelector('.canvas');
    return { x0: -m.e / m.a, y0: -m.f / m.a, x1: (c.clientWidth - m.e) / m.a, y1: (c.clientHeight - m.f) / m.a };
  });
  const due = Object.values(await places(big)).filter((c) => c.x < s.x1 && c.x + c.w > s.x0 && c.y >= s.y0 && c.y < s.y1);
  return { due: due.length, missing: due.filter((c) => !drawnNow[c.id]).length };
};
const shows = await missing();
check(shows.due > 3 && !shows.missing, 'every packed card in view is drawn', JSON.stringify(shows));
await page.keyboard.press('Control+z');
await sleep(1200);
const undone = await missing();
check(undone.due > 0 && !undone.missing, 'after undo too', JSON.stringify(undone));
check(Object.values(await places(big)).every((c) => spread.has(`${c.x},${c.y}`)), 'one undo puts all 300 back');

// Pack again, then select all so that every card is drawn, to measure the lot.
await page.keyboard.press('Control+a');
await packTight();
await page.waitForSelector('text=Packed 300 cards together');
await sleep(800);
await page.keyboard.press('Control+a');
await sleep(800);
const all = Object.values(await drawn());
check(all.length === 300 && closest(all) === GAP, '300 cards: real sizes used, nothing overlaps, gap kept', `${all.length} ${closest(all)}`);
check(new Set(all.map((r) => r.h)).size > 5, 'the 300 cards have many different heights');
check(!errors.length, 'no page errors', errors.join(' | '));

await browser.close();
done();
