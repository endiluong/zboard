// Touch: the Arrow and Resize buttons of a selected card keep their size and stay on their card at every step
// of a pinch and a swipe, also while a finger stays on the glass, and they still work when zoomed in and out.
// Needs a server on ZB_URL.
import { api, center, check, done, launch, login, sleep } from './lib.mjs';

const { board } = await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', x: 2000, y: 2000, title: 'Touch handles' }] }).then((r) => ({ board: r.cards[0].data.boardId }));
const make = (list) => api('POST', `/api/boards/${board}/cards`, { cards: list }).then((r) => r.cards);
const [a, b] = await make([
  { type: 'note', x: 80, y: 250, w: 200, data: { html: 'One' } },
  { type: 'note', x: 80, y: 480, w: 200, data: { html: 'Two' } },
]);
const saved = () => api('GET', `/api/boards/${board}`);

const browser = await launch();
const { page, context } = await login(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
await page.evaluate((id) => {
  localStorage.setItem(`zb:view:${id}`, JSON.stringify({ x: 20, y: 20, s: 1 }));
  location.hash = `#/b/${id}`;
}, board);
const card = (c) => page.locator(`[data-card-id="${c.id}"]`);
await card(a).waitFor();
await sleep(500);
await card(a).tap();
await page.locator('[data-handle="arrow"]').waitFor();
await sleep(400);

const cdp = await context.newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
// In one frame, after it was painted: how big the buttons are, and how far from their places on the card.
const look = () =>
  page.evaluate(
    (id) =>
      new Promise((ok) =>
        requestAnimationFrame(() =>
          setTimeout(() => {
            const box = (q) => document.querySelector(q).getBoundingClientRect();
            const [c, up, size] = [box(`[data-card-id="${id}"]`), box('[data-handle="arrow"]'), box('[data-handle="resize"]')];
            const mid = (r) => [r.x + r.width / 2, r.y + r.height / 2];
            const off = [mid(up)[0] - mid(c)[0], c.top - up.bottom - 16, mid(size)[0] - c.right, mid(size)[1] - c.bottom];
            ok({ sizes: `${Math.round(up.width)} ${Math.round(size.width)}`, off: Math.max(...off.map(Math.abs)), card: c.width });
          })
        )
      ),
    a.id
  );
const seen = [];
const right = () => seen.every((s) => s.sizes === seen[0].sizes && s.off < 1.5);
const fingers = (apart) => [[195, 400 - apart / 2], [195, 400 + apart / 2]];
async function pinch(from, to, more) {
  seen.length = 0;
  seen.push(await look());
  await touch('touchStart', fingers(from));
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', fingers(from + ((to - from) * i) / 8));
    seen.push(await look());
  }
  await more?.();
  await touch('touchEnd', []);
  seen.push(await look());
}

await pinch(100, 200);
check(seen.at(-1).card > seen[0].card * 1.8 && right(), 'zooming in, the buttons keep their size and their places', JSON.stringify(seen));

// The resize button works there: what it is pulled by is what the card gets, in board px.
await sleep(600);
const zoom = (await look()).card / 200;
let p = await center(page.locator('[data-handle="resize"]'));
if (p.x > 380) {
  await touch('touchStart', [[200, 700]]);
  seen.length = 0;
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', [[200 - i * 20, 700]]);
    seen.push(await look());
  }
  await touch('touchEnd', []);
  check(right(), 'a swipe moves the buttons with the card', JSON.stringify(seen));
  await sleep(400);
  p = await center(page.locator('[data-handle="resize"]'));
}
await touch('touchStart', [[p.x, p.y]]);
for (let i = 1; i <= 6; i++) await touch('touchMove', [[p.x - i * 10, p.y]]);
await sleep(100); // the frame follows a moment later: it is measured first
const pulled = await look();
await touch('touchEnd', []);
await sleep(500);
const w = (await saved()).cards.find((c) => c.id === a.id).w;
check(Math.abs(w - (200 - 60 / zoom)) <= 2 && pulled.off < 1.5, 'zoomed in, the resize button resizes and stays on the corner', JSON.stringify({ w, zoom, pulled }));

await pinch(200, 60, async () => {
  await touch('touchEnd', fingers(60).slice(0, 1)); // one finger lifted, the other stays
  await sleep(700);
  seen.push(await look());
});
check(seen.at(-1).card < seen[0].card * 0.4 && right(), 'zooming out too, also while one finger stays down', JSON.stringify(seen));

await sleep(300);
p = await center(page.locator('[data-handle="arrow"]'));
const to = await center(card(b));
await touch('touchStart', [[p.x, p.y]]);
for (let i = 1; i <= 6; i++) await touch('touchMove', [[p.x + ((to.x - p.x) * i) / 6, p.y + ((to.y - p.y) * i) / 6]]);
await touch('touchEnd', []);
await sleep(500);
const { arrows } = await saved();
check(arrows.length === 1 && arrows[0].from_card === a.id && arrows[0].to_card === b.id, 'zoomed out, the arrow button draws an arrow', JSON.stringify(arrows));

// Held to be moved, the card swells and wobbles: the buttons are gone meanwhile, and back after.
const shown = () => page.locator('.touch-handles > *').evaluate((el) => getComputedStyle(el).opacity);
p = await center(card(a));
await touch('touchStart', [[p.x, p.y]]);
await sleep(700);
const held = await shown();
await touch('touchEnd', []);
await sleep(500);
check(held === '0' && (await shown()) === '1', 'the buttons fade while the card is held', `${held} ${await shown()}`);

await browser.close();
done();
