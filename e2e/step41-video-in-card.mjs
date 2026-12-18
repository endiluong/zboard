// An uploaded video plays inside its card, like a YouTube card, so notes can be written beside it; it
// switches to full screen and back from the same moment, and goes on when scrolled off screen.
// Records its own short video. Needs a server on ZB_URL.
import { api, BASE, check, done, launch, login, sleep } from './lib.mjs';

await api('GET', '/api/me');
const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Clips', x: 40, y: 40 }] })).cards[0].data.boardId;
const browser = await launch();
const { page } = await login(browser, { width: 1280, height: 860 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const rec = await page.evaluate(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
  const g = c.getContext('2d');
  const t0 = performance.now();
  const timer = setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    g.fillStyle = `hsl(${t * 30} 60% 40%)`;
    g.fillRect(0, 0, 640, 360);
    g.fillStyle = '#fff';
    g.font = '80px sans-serif';
    g.fillText(t.toFixed(1), 250, 200);
  }, 33);
  const type = ['video/mp4;codecs=avc1', 'video/webm'].find((x) => MediaRecorder.isTypeSupported(x));
  const r = new MediaRecorder(c.captureStream(30), { mimeType: type });
  const parts = [];
  r.ondataavailable = (e) => parts.push(e.data);
  r.start();
  await new Promise((ok) => setTimeout(ok, 20000));
  await new Promise((ok) => ((r.onstop = ok), r.stop()));
  clearInterval(timer);
  const fd = new FormData();
  fd.append('file', new File(parts, type.startsWith('video/mp4') ? 'clip.mp4' : 'clip.webm', { type: type.split(';')[0] }));
  return (await (await fetch('/api/upload', { method: 'POST', body: fd })).json()).files?.[0];
});
const [a, b, note] = (
  await api('POST', `/api/boards/${board}/cards`, {
    cards: [
      { type: 'file', x: 60, y: 60, w: 480, data: { fileId: rec.id } },
      { type: 'file', x: 60, y: 480, w: 300, data: { fileId: rec.id } },
      { type: 'note', x: 620, y: 60, data: { html: '' } },
    ],
  })
).cards;
await page.goto(`${BASE}/#/b/${board}`);
const card = (c) => page.locator(`[data-card-id="${c.id}"]`);
await card(a).locator('.file-play').waitFor({ timeout: 40000 });
const vid = (sel) => page.evaluate((s) => { const v = document.querySelector(s); return v && { t: v.currentTime, paused: v.paused, n: document.querySelectorAll('video').length }; }, sel);
const inCard = (c) => `[data-card-id="${c.id}"] .card-video video`;
const until = (sel, t) => page.waitForFunction(([s, x]) => document.querySelector(s)?.currentTime > x, [sel, t], { timeout: 15000 }).then(() => true, () => false);

// 1. ▶ plays in the card.
const before = await card(a).boundingBox();
await card(a).locator('.file-play').click();
check(await until(inCard(a), 1), '▶ plays the video inside its card');
check(!(await page.locator('.video-player').count()), 'without opening full screen');
const after = await card(a).boundingBox();
check(Math.abs(before.height - after.height) < 3, 'the card keeps its size', `${before.height} → ${after.height}`);

// 2. A note is written meanwhile; spaces go into the note.
await card(note).dblclick();
await page.keyboard.type('mix two drops of water', { delay: 25 });
const t1 = (await vid(inCard(a))).t;
await sleep(700);
const v1 = await vid(inCard(a));
check(!v1.paused && v1.t > t1 + 0.4, 'it goes on playing while a note is written', JSON.stringify(v1));
check((await card(note).innerText()).includes('mix two drops of water'), 'and the note has the text');
await page.screenshot({ path: `${process.env.SHOT_DIR || '.'}/video-in-card.png` });
await page.keyboard.press('Escape');

// 3. Full screen and back, from the same moment.
const t2 = (await vid(inCard(a))).t;
await card(a).getByRole('button', { name: 'Full screen' }).click();
await page.waitForSelector('.video-player video');
check(await until('.video-player video', t2), 'full screen carries on from the same moment');
check((await vid('.video-player video')).n === 1, 'only one player exists');
await page.evaluate(() => document.querySelector('.video-player video').pause());
const t3 = (await vid('.video-player video')).t;
await page.getByRole('button', { name: 'Play in the board' }).click();
await page.waitForSelector(inCard(a));
await sleep(700);
const v3 = await vid(inCard(a));
check(!(await page.locator('.video-player').count()) && Math.abs(v3.t - t3) < 0.3 && v3.paused, 'back in the board at the same moment, still paused', `${t3} → ${JSON.stringify(v3)}`);

// 4. Space on the clicked video plays it and doesn't pan the board.
await page.evaluate((s) => document.querySelector(s).focus(), inCard(a));
await page.keyboard.press('Space');
await sleep(500);
check(!(await vid(inCard(a))).paused, 'Space plays and pauses the video');

// 5. The card still moves by its name strip, without stopping.
const strip = await card(a).locator('.file-name').boundingBox();
await page.mouse.move(strip.x + 10, strip.y + 8);
await page.mouse.down();
await page.mouse.move(strip.x + 60, strip.y + 20, { steps: 5 });
await page.mouse.up();
const moved = await card(a).boundingBox();
const v5 = await vid(inCard(a));
check(moved.x > after.x + 30 && !v5.paused && v5.t > t3, 'dragging the card by its name strip keeps it playing', JSON.stringify(v5));

// 6. One at a time; Stop.
await card(b).locator('.file-play').click();
await until(inCard(b), 0.2);
check((await vid('video')).n === 1 && !(await vid(inCard(a))), 'playing another video stops the first');
await card(b).getByRole('button', { name: 'Stop video' }).click();
await sleep(200);
check(!(await page.locator('video').count()) && (await card(b).locator('.file-play').count()) === 1, 'Stop brings the picture back');

// 7. Double-click still opens full screen.
await card(b).locator('.file-name').dblclick();
check(await page.waitForSelector('.video-player video', { timeout: 5000 }).then(() => true, () => false), 'double-click opens full screen');
await page.keyboard.press('Escape');

// 8. On a board big enough that cards off screen are not drawn, a playing video goes on off screen.
await api('POST', `/api/boards/${board}/cards`, { cards: Array.from({ length: 400 }, (_, i) => ({ type: 'color', x: 900 + (i % 20) * 220, y: 1400 + Math.floor(i / 20) * 200, data: { hex: '#88aacc' } })) });
await page.reload();
await card(a).locator('.file-play').click();
await until(inCard(a), 0.3);
await page.mouse.move(1000, 600);
for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
await sleep(800);
check(!(await card(b).count()) && !(await vid(inCard(a)))?.paused, 'scrolled off screen on a big board, it goes on playing', JSON.stringify(await vid('video')));
check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
