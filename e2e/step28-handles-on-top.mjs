// Touch screens: a selected card's Arrow button and resize circle stay on top of a neighbour that sits
// higher in the stack (they are drawn in the selection frame, above every card), while the card itself
// stays under that neighbour, selected or not.
// Needs a server on ZB_URL.
import { api, BASE, check, done, launch, sleep, PASSWORD } from './lib.mjs';

await api('GET', '/api/me');
const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Handles on top', x: 40, y: 40 }] })).cards[0].data.boardId;
// B is made second (higher in the stack) and sits just above A, where A's Arrow button appears.
const [a, b] = (
  await api('POST', `/api/boards/${board}/cards`, {
    cards: [
      { type: 'note', x: 100, y: 260, w: 200, data: { html: '<p>Lower card A</p>' } },
      { type: 'note', x: 100, y: 205, w: 200, data: { html: '<p>Upper card B</p>' } },
    ],
  })
).cards.map((c) => c.id);

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(BASE + '/');
await page.fill('input[type=password]', PASSWORD);
await page.click('button[type=submit]');
await page.waitForSelector('.canvas');
await page.goto(`${BASE}/#/b/${board}`);
await page.waitForSelector(`[data-card-id="${a}"]`);
await sleep(500);

const cardA = page.locator(`[data-card-id="${a}"]`);
const box = await cardA.boundingBox();
await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForSelector(`[data-handle-for="${a}"] .handle-pill`);
await sleep(500);
const hitAt = async (sel) => {
  const r = await page.locator(sel).boundingBox();
  return page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    return el?.closest('[data-handle]')?.dataset.handle || el?.closest('.card')?.innerText || String(el?.className);
  }, [r.x + r.width / 2, r.y + r.height / 2]);
};
let hit = await hitAt(`[data-handle-for="${a}"] .pill-arrow`);
check(hit === 'arrow', 'the Arrow button is on top of the card above', hit);
hit = await hitAt(`[data-handle-for="${a}"] .handle-resize-touch`);
check(hit === 'resize', 'the resize circle is on top too', hit);
// A tap on the Arrow button (it lies over B) starts an arrow; lifting there makes none.
const arrowsBefore = ((await api('GET', `/api/boards/${board}`)).arrows || []).length;
const pb = await page.locator(`[data-handle-for="${a}"] .pill-arrow`).boundingBox();
await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
await sleep(500);
const arrowsAfter = ((await api('GET', `/api/boards/${board}`)).arrows || []).length;
check(arrowsAfter === arrowsBefore, 'a tap on the Arrow button makes no arrow', `${arrowsBefore} -> ${arrowsAfter}`);
if (!(await page.locator(`[data-handle-for="${a}"]`).count())) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
await sleep(400);
await page.screenshot({ path: `${process.env.SHOT_DIR || '.'}/step28-handles.png` });
const z = (id) => page.locator(`[data-card-id="${id}"]`).evaluate((el) => +getComputedStyle(el).zIndex);
check((await z(a)) < (await z(b)), 'selected, A stays under the card above');

// Holding the selected card: its frame (and handles) swell with it.
const hold = await cardA.boundingBox();
const cdp = await ctx.newCDPSession(page);
const tp = [{ x: hold.x + 30, y: hold.y + hold.height - 8 }];
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp });
await sleep(800);
const lifted = await page.evaluate((id) => ({ card: document.querySelector(`[data-card-id="${id}"]`).dataset.lift, frame: document.querySelector(`.sel-frame[data-handle-for="${id}"]`)?.dataset.lift }), a);
check(lifted.card === 'pop' && lifted.frame === 'pop', 'held, the frame is lifted with the card', JSON.stringify(lifted));
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(400);

await page.touchscreen.tap(30, 700);
await sleep(300);
const [za, zb] = [await z(a), await z(b)];
check(za < zb, 'deselected, it is back under the card above', `${za} vs ${zb}`);
check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
