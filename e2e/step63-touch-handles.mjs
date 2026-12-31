// Touch: the resize grip of a selected card keeps its size and stays on its card at every step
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
await page.locator('[data-handle="resize"]').waitFor();
await sleep(400);

const cdp = await context.newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
// In one frame, after it was painted: how big the grip is, and how far from its place on the card.
const look = () =>
  page.evaluate(
    (id) =>
      new Promise((ok) =>
        requestAnimationFrame(() =>
          setTimeout(() => {
            const box = (q) => document.querySelector(q).getBoundingClientRect();
            const [c, size] = [box(`[data-card-id="${id}"]`), box('[data-handle="resize"]')];
            const off = [size.right - 24 - c.right, size.bottom - 24 - c.bottom];
            ok({ sizes: `${Math.round(size.width)} ${Math.round(size.height)}`, off: Math.max(...off.map(Math.abs)), card: c.width });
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
check(seen.at(-1).card > seen[0].card * 1.8 && right(), 'zooming in, the grip keeps its size and its place', JSON.stringify(seen));

// The grip works there: what it is pulled by is what the card gets, in board px.
await sleep(600);
const zoom = (await look()).card / 200;
let p = await center(page.locator('[data-handle="resize"]'));
// First the board is moved, so that the grip is well on the screen.
const by = Math.sign(200 - p.x || 1) * 20;
await touch('touchStart', [[200, 700]]);
seen.length = 0;
for (let i = 1; i <= 8; i++) {
  await touch('touchMove', [[200 + i * by, 700]]);
  seen.push(await look());
}
await touch('touchEnd', []);
await sleep(400);
const swiped = await center(page.locator('[data-handle="resize"]'));
check(right() && Math.abs(swiped.x - p.x) > 100, 'a swipe moves the grip with the card', JSON.stringify(seen));
p = swiped;
await touch('touchStart', [[p.x, p.y]]);
for (let i = 1; i <= 6; i++) await touch('touchMove', [[p.x - i * 10, p.y]]);
await sleep(100); // the frame follows a moment later: it is measured first
const pulled = await look();
await touch('touchEnd', []);
await sleep(500);
const w = (await saved()).cards.find((c) => c.id === a.id).w;
check(Math.abs(w - (200 - 60 / zoom)) <= 2 && pulled.off < 1.5, 'zoomed in, the grip resizes and stays on the corner', JSON.stringify({ w, zoom, pulled }));

await pinch(200, 60, async () => {
  await touch('touchEnd', fingers(60).slice(0, 1)); // one finger lifted, the other stays
  await sleep(700);
  seen.push(await look());
});
check(seen.at(-1).card < seen[0].card * 0.4 && right(), 'zooming out too, also while one finger stays down', JSON.stringify(seen));

await sleep(300);
await page.getByRole('button', { name: 'Connect with an arrow' }).tap();
await card(b).tap();
await sleep(500);
const { arrows } = await saved();
check(arrows.length === 1 && arrows[0].from_card === a.id && arrows[0].to_card === b.id, 'zoomed out, an arrow can be drawn', JSON.stringify(arrows));

// Held to be moved, the card swells and wobbles: the grip is gone meanwhile, and back after.
const shown = () => page.locator('.touch-handles > *').evaluate((el) => getComputedStyle(el).opacity);
p = await center(card(a));
await touch('touchStart', [[p.x, p.y]]);
await sleep(700);
const held = await shown();
await touch('touchEnd', []);
await sleep(500);
check(held === '0' && (await shown()) === '1', 'the grip fades while the card is held', `${held} ${await shown()}`);

await browser.close();
done();
