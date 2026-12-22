// Engine step 3: panning moves the board without a React render per step (packages/board-core/src/viewport/control.ts, drawn by board-dom's drawView).
// Checks what that could leave behind: the dots, the bars that float over the board, cards coming into
// view, the saved view, renders and zooms in the middle of a pan, and the layer redraw after a zoom.
// The fast path itself: React commits are counted through a stub devtools hook, and a short pan (wheel,
// middle button, one finger from empty board and from a card) must commit nothing until it ends. The
// old render-every-step code fails those checks. Needs a server on ZB_URL.
import { api, BASE, check, done, launch, login, sleep } from './lib.mjs';

await api('GET', '/api/me');
const newBoard = async (title) => (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title, x: 40, y: 40 }] })).cards[0].data.boardId;
const small = await newBoard('Fast pan');
const big = await newBoard('Fast pan, many cards');
const [note, sub] = (
  await api('POST', `/api/boards/${small}/cards`, {
    cards: [
      { type: 'note', x: 400, y: 300, w: 240, data: { html: '<p>Follow me</p>' } },
      { type: 'board', title: 'Sub', x: 800, y: 300 },
    ],
  })
).cards;
await api('POST', `/api/boards/${big}/cards`, {
  cards: Array.from({ length: 900 }, (_, i) => ({ type: 'note', x: (i % 30) * 280, y: Math.floor(i / 30) * 200, w: 240, data: { html: `<p>note ${i}</p>` } })),
});

// React DOM reports every commit to a devtools hook if one exists before it loads: a stub counts them.
const countCommits = () => {
  window.__commits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    isDisabled: false,
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE() {},
    onScheduleFiberRoot() {},
    onCommitFiberRoot() {
      window.__commits++;
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
  };
};

const browser = await launch();
const { page, context } = await login(browser);
await context.addInitScript(countCommits); // from the next load on: open() reloads
const commits = () => page.evaluate(() => window.__commits);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const open = async (id) => {
  await page.goto(`${BASE}/#/b/${id}`);
  await page.reload();
  await page.waitForSelector('.world [data-card-id]');
  await sleep(600);
};
const view = () =>
  page.evaluate(() => {
    const m = new DOMMatrix(document.querySelector('.world').style.transform);
    return { x: m.e, y: m.f, s: m.a };
  });
const near = (a, b, d = 1.5) => Math.abs(a - b) <= d;
const moved = (a, b, dx, dy) => near(b.x - a.x, dx) && near(b.y - a.y, dy) && a.s === b.s;
// The dots repeat every gap, so they must sit at the view's place, give or take whole gaps.
const dotsFit = () =>
  page.evaluate(() => {
    const w = new DOMMatrix(document.querySelector('.world').style.transform);
    const d = new DOMMatrix(document.querySelector('.dots').style.transform);
    const gap = 24 * d.a;
    const off = (a, b) => Math.abs((a - b) / gap - Math.round((a - b) / gap)) * gap;
    return off(d.e, w.e) < 0.1 && off(d.f, w.f) < 0.1 && d.e <= 0 && d.f <= 0;
  });
const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r)))));
const saved = (id) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), 'zb:view:' + id);
const box = (sel) => page.locator(sel).first().boundingBox();

// ---------- positions and the saved view ----------
await open(small);
let v0 = await view();
await page.mouse.move(700, 700);
for (let i = 0; i < 10; i++) await page.mouse.wheel(13, 7);
await frames();
check(moved(v0, await view(), -130, -70), 'wheel pan: the board follows at once');
check(await dotsFit(), 'wheel pan: the dots follow');
await sleep(700);
let v1 = await view();
check(moved(v0, v1, -130, -70), 'wheel pan: it stays there afterwards');
let s = await saved(small);
check(s && s.x === v1.x && s.y === v1.y, 'wheel pan: the view is saved', JSON.stringify(s));

await page.mouse.move(700, 700);
await page.mouse.down({ button: 'middle' });
for (let i = 1; i <= 10; i++) await page.mouse.move(700 + i * 9, 700 - i * 6);
await frames();
check(moved(v1, await view(), 90, -60), 'drag pan: the board follows while the button is held');
// Another tab changes a card while the button is held: that render must not put the board back.
await api('PATCH', '/api/cards', { cards: [{ id: note.id, data: { html: '<p>Changed elsewhere</p>' } }] });
await page.waitForSelector('text=Changed elsewhere');
check(moved(v1, await view(), 90, -60) && (await dotsFit()), 'drag pan: a change from another tab leaves the board where it is');
await page.mouse.move(700, 700);
await page.mouse.up({ button: 'middle' });
check(moved(v1, await view(), 0, 0), 'drag pan: let go back at the start, the board is there at once');
await sleep(300);
check(moved(v1, await view(), 0, 0), 'drag pan: and stays there');

// ---------- no React render during a pan ----------
check((await commits()) > 0, 'the commit counter sees React commits', String(await commits()));
await page.mouse.move(700, 700);
await sleep(400);
v0 = await view();
let c0 = await commits();
for (let i = 0; i < 8; i++) await page.mouse.wheel(6, 3);
let during = (await commits()) - c0;
check(moved(v0, await view(), -48, -24), 'short wheel pan: the board moved');
check(during === 0, 'short wheel pan: no React commit while it pans', `${during} commits`);
await sleep(700); // PAN_IDLE (120 ms), then the save 300 ms after that render
check((await commits()) - c0 >= 1, 'short wheel pan: React renders once it has stopped');
s = await saved(small);
v1 = await view();
check(s && s.x === v1.x && s.y === v1.y, 'short wheel pan: and the view is saved', JSON.stringify(s));
await page.mouse.down({ button: 'middle' });
await page.mouse.move(705, 705);
c0 = await commits();
for (let i = 2; i <= 10; i++) await page.mouse.move(700 + i * 5, 700 + i * 5);
during = (await commits()) - c0;
check(moved(v1, await view(), 50, 50), 'middle-drag pan: the board moved');
check(during === 0, 'middle-drag pan: no React commit while the button is held', `${during} commits`);
await page.mouse.move(700, 700);
await page.mouse.up({ button: 'middle' });
await sleep(400);

// ---------- a reload right after a pan keeps it ----------
v0 = await view();
for (let i = 0; i < 5; i++) await page.mouse.wheel(-10, -6);
await sleep(30);
v1 = await view();
await page.reload();
await page.waitForSelector('.world [data-card-id]');
await sleep(300);
check(moved(v0, v1, 50, 30) && moved(v1, await view(), 0, 0), 'a reload 30 ms after a wheel pan opens the board where the pan ended', JSON.stringify([v0, v1, await view()]));
// Another board opened soon after a pan: the pan is still there on the way back.
for (let i = 0; i < 5; i++) await page.mouse.wheel(10, 6);
await sleep(30);
v1 = await view();
await page.goto(`${BASE}/#/b/${big}`);
await page.waitForSelector('.world [data-card-id]');
await page.goBack();
await page.waitForSelector(`[data-card-id="${note.id}"]`);
await sleep(300);
check(moved(v1, await view(), 0, 0), 'opening another board right after a pan, then coming back, keeps the pan', JSON.stringify([v1, await view()]));

// ---------- an idle tab never writes over a view another tab saved later ----------
// Two tabs share localStorage. Tab A (page) sits still; tab B pans afterwards. Then A switches board,
// reloads and is closed: each of those used to write A's older view over B's.
await sleep(700); // A's own last save is done
const vA = await view();
const sameXY = (a, b) => !!a && !!b && near(a.x, b.x, 0.01) && near(a.y, b.y, 0.01);
const panB = async (tab, dx, dy) => {
  await tab.mouse.move(700, 700);
  for (let i = 0; i < 6; i++) await tab.mouse.wheel(dx, dy);
  await sleep(700);
  return tab.evaluate(() => {
    const m = new DOMMatrix(document.querySelector('.world').style.transform);
    return { x: m.e, y: m.f, s: m.a };
  });
};
const tabB = await context.newPage();
tabB.on('pageerror', (e) => errors.push(e.message));
await tabB.goto(`${BASE}/#/b/${small}`);
await tabB.waitForSelector(`[data-card-id="${note.id}"]`);
await sleep(400);
let vB = await panB(tabB, -20, -15);
check(!sameXY(vB, vA) && sameXY(await saved(small), vB), 'two tabs: tab B pans and its view is saved', JSON.stringify([vA, vB]));
await page.goto(`${BASE}/#/b/${big}`);
await page.waitForSelector('.world [data-card-id]');
check(sameXY(await saved(small), vB), "two tabs: idle tab A opening another board leaves B's saved view", JSON.stringify([await saved(small), vB]));
await page.goBack();
await page.waitForSelector(`[data-card-id="${note.id}"]`);
await sleep(400);
check(moved(vB, await view(), 0, 0), "two tabs: back on the board, tab A opens at B's view");
vB = await panB(tabB, 15, 10); // B moves again; A, idle, now holds an older view
await page.reload();
await page.waitForSelector(`[data-card-id="${note.id}"]`);
await sleep(400);
check(sameXY(await saved(small), vB) && moved(vB, await view(), 0, 0), "two tabs: reloading idle tab A keeps B's newer view, and A opens there", JSON.stringify([await saved(small), vB, await view()]));
vB = await panB(tabB, -10, 10);
const tabC = await context.newPage(); // an idle third tab, closed
await tabC.goto(`${BASE}/#/b/${small}`);
await tabC.waitForSelector(`[data-card-id="${note.id}"]`);
await sleep(400);
vB = await panB(tabB, 10, -10);
await tabC.close({ runBeforeUnload: true });
await sleep(300);
check(sameXY(await saved(small), vB), "two tabs: closing an idle tab keeps B's newer view", JSON.stringify([await saved(small), vB]));
await tabB.close();
await open(small);

// ---------- a zoom in the middle of a pan ----------
v0 = await view();
const c = await box('.canvas');
const at = { x: 700 - c.x, y: 700 - c.y };
await page.mouse.wheel(50, 20);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -100);
await page.keyboard.up('Control');
await page.mouse.wheel(30, 10);
await sleep(500);
v1 = await view();
const k = v1.s / v0.s;
check(k > 1.1 && near(v1.x, at.x - (at.x - (v0.x - 50)) * k - 30) && near(v1.y, at.y - (at.y - (v0.y - 20)) * k - 10) && (await dotsFit()), 'pan, zoom, pan in one go adds up', JSON.stringify([v0, v1]));
await page.keyboard.press('0');
await sleep(700);

// The sharp redraw after a zoom (will-change dropped for a moment) waits while the wheel still pans.
await page.evaluate(() => {
  window.redraws = 0;
  new MutationObserver(() => document.querySelector('.world').style.willChange === 'auto' && window.redraws++).observe(document.querySelector('.world'), { attributes: true, attributeFilter: ['style'] });
});
await page.keyboard.down('Control');
await page.mouse.wheel(0, 100);
await page.keyboard.up('Control');
await page.evaluate(async () => {
  const el = document.querySelector('.canvas');
  const t0 = performance.now();
  for (let d = 2; performance.now() - t0 < 900; d = -d) {
    el.dispatchEvent(new WheelEvent('wheel', { deltaX: d, bubbles: true, cancelable: true }));
    await new Promise((r) => requestAnimationFrame(r));
  }
});
check((await page.evaluate(() => window.redraws)) === 0, 'no layer redraw while panning right after a zoom');
await sleep(900);
check((await page.evaluate(() => window.redraws)) >= 1, 'the layer is redrawn once the pan is over');
await page.keyboard.press('0');
await sleep(600);

// ---------- things that float over the board ----------
const follows = async (name, sel) => {
  const a = await box(sel);
  const p0 = await box(`[data-card-id="${note.id}"]`);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(8, 4);
  await frames();
  const b = await box(sel);
  const p1 = await box(`[data-card-id="${note.id}"]`);
  check(near(p1.x - p0.x, -40) && near(b.x - a.x, -40) && near(b.y - a.y, -20), `${name} follows during the pan`, JSON.stringify([a, b]));
};
await page.locator(`[data-card-id="${note.id}"]`).dblclick();
await page.waitForSelector('.format-bar');
await page.mouse.move(700, 700);
await follows('format bar', '.format-bar');
await page.keyboard.press('Escape');
await page.locator(`[data-card-id="${note.id}"]`).click();
await page.mouse.move(700, 700);
await follows('selection frame', '.sel-frame');
await page.keyboard.press('Escape');
await page.locator(`[data-card-id="${sub.id}"]`).click();
await page.getByRole('button', { name: 'Cover', exact: false }).first().click();
await page.waitForSelector('.cover-anchor');
await page.mouse.move(400, 750);
await follows('cover picker', '.cover-anchor');

// ---------- cards coming into view on a big board ----------
await open(big);
const onScreen = () =>
  page.evaluate(() => {
    const c = document.querySelector('.canvas').getBoundingClientRect();
    const m = new DOMMatrix(document.querySelector('.world').style.transform);
    const have = new Set([...document.querySelectorAll('.world [data-card-id]')].map((e) => `${parseFloat(e.style.left)},${parseFloat(e.style.top)}`));
    let missing = 0;
    let want = 0;
    for (let i = 0; i < 900; i++) {
      const [x, y] = [(i % 30) * 280, Math.floor(i / 30) * 200];
      const [px, py] = [x * m.a + m.e, y * m.a + m.f];
      if (px > c.width || py > c.height || px + 240 * m.a < 0 || py + 40 * m.a < 0) continue;
      want++;
      if (!have.has(`${x},${y}`)) missing++;
    }
    return { want, missing, drawn: [...have] };
  });
await page.mouse.move(700, 500);
let worst = 0;
for (let i = 0; i < 40; i++) {
  await page.mouse.wheel(110, 70);
  await frames();
  const o = await onScreen();
  worst = Math.max(worst, o.want ? o.missing : 999);
}
check(worst === 0, 'cards are there as they come into view during a pan', `${worst} missing`);
await sleep(700);
const a = await onScreen();
v1 = await view();
await page.reload();
await page.waitForSelector('.world [data-card-id]');
await sleep(600);
const b = await onScreen();
check(moved(v1, await view(), 0, 0), 'reload opens the board where the pan ended');
// A reload may draw one more row: cards it hasn't measured yet count as taller than they are.
check(a.drawn.length < 400 && a.drawn.every((c) => b.drawn.includes(c)), 'no cards from along the way are left drawn', `${a.drawn.length}, then ${b.drawn.length}`);

// ---------- one finger (CDP touch, tablet size) ----------
{
  const tctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await tctx.addInitScript(countCommits);
  const tp = await tctx.newPage();
  tp.on('pageerror', (e) => errors.push(e.message));
  await tp.goto(BASE + '/');
  await tp.fill('input[type=password]', 'testpw');
  await tp.click('button[type=submit]');
  await tp.waitForSelector('.canvas');
  await tp.goto(`${BASE}/#/b/${small}`);
  await tp.reload();
  await tp.waitForSelector(`[data-card-id="${note.id}"]`);
  await sleep(600);
  const cdp = await tctx.newCDPSession(tp);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const tview = () => tp.evaluate(() => {
    const m = new DOMMatrix(document.querySelector('.world').style.transform);
    return { x: m.e, y: m.f, s: m.a };
  });
  const tcommits = () => tp.evaluate(() => window.__commits);
  // A quick swipe (well under the 280 ms hold that would pick the card up) from a point.
  const swipe = async (from, dx, dy) => {
    const v0 = await tview();
    await touch('touchStart', [{ x: from.x, y: from.y, id: 0 }]);
    await touch('touchMove', [{ x: from.x + dx / 10, y: from.y + dy / 10, id: 0 }]);
    const c0 = await tcommits();
    for (let i = 2; i <= 10; i++) await touch('touchMove', [{ x: from.x + (dx * i) / 10, y: from.y + (dy * i) / 10, id: 0 }]);
    // The fast path paints on the next animation frame; still well inside PAN_IDLE, finger down.
    await tp.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const v1 = await tview();
    const during = (await tcommits()) - c0;
    await touch('touchEnd', []);
    await sleep(400);
    return { v0, v1, during, v2: await tview() };
  };
  const cv = await tp.locator('.canvas').boundingBox();
  const nb = await tp.locator(`[data-card-id="${note.id}"]`).boundingBox();
  // Empty board: below the note, away from the bars.
  const emptyPt = { x: nb.x + nb.width / 2, y: Math.min(nb.y + nb.height + 150, cv.y + cv.height - 200) };
  let r = await swipe(emptyPt, 60, 80);
  check(moved(r.v0, r.v1, 60, 80) && moved(r.v1, r.v2, 0, 0), 'one finger on empty board pans, and the board stays there', JSON.stringify(r));
  check(r.during === 0, 'one-finger pan from empty board: no React commit while it pans', `${r.during} commits`);
  check(!(await tp.locator('.ctx-menu').count()) && !(await tp.locator('.card.selected').count()), 'and nothing is opened or selected');
  const nb2 = await tp.locator(`[data-card-id="${note.id}"]`).boundingBox();
  const noteX = (await api('GET', `/api/boards/${small}`)).cards.find((x) => x.id === note.id).x;
  r = await swipe({ x: nb2.x + 30, y: nb2.y + 15 }, -70, 40);
  check(moved(r.v0, r.v1, -70, 40) && moved(r.v1, r.v2, 0, 0), 'a quick one-finger swipe that starts on a card pans the board', JSON.stringify(r));
  check(r.during === 0, 'one-finger pan from a card: no React commit while it pans', `${r.during} commits`);
  const nb3 = await tp.locator(`[data-card-id="${note.id}"]`).boundingBox();
  check(near(nb3.x - nb2.x, -70) && (await api('GET', `/api/boards/${small}`)).cards.find((x) => x.id === note.id).x === noteX && !(await tp.locator('.card.selected').count()), 'and the card rides along, not moved or selected');
  await tctx.close();
}

check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
