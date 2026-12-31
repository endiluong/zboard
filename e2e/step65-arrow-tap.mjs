// Touch: an arrow starts in the bar with the card's actions and goes to the next card that is tapped, also when that
// tap lands on a checkbox or link, or after moving the board. A tap on empty board, Cancel or Escape makes none.
// Needs a server on ZB_URL. SHOT_DIR=<folder> also saves pictures.
import { api, BASE, check, done, launch, login, makePdf, sleep, solidPng } from './lib.mjs';

const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', x: 3000, y: 2000, title: 'Arrow tap' }] })).cards[0].data.boardId;
const [a, todo, far, own] = (
  await api('POST', `/api/boards/${board}/cards`, {
    cards: [
      { type: 'note', x: 40, y: 60, w: 200, data: { html: 'From' } },
      { type: 'todo', x: 40, y: 260, w: 200, data: { title: 'List', items: [{ id: 'i1', text: 'Tiles', done: false }] } },
      { type: 'note', x: 40, y: 1000, w: 200, data: { html: 'Far' } },
      { type: 'board', x: 40, y: 480, title: 'Inside' },
    ],
  })
).cards;
const saved = () => api('GET', `/api/boards/${board}`);
const pairs = async () => (await saved()).arrows.map((x) => `${x.from_card} ${x.to_card}`);

const browser = await launch();
const { page, context } = await login(browser, { width: 360, height: 740 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.evaluate((id) => {
  localStorage.setItem(`zb:view:${id}`, JSON.stringify({ x: 0, y: 0, s: 1 }));
  location.hash = `#/b/${id}`;
}, board);
const card = (c) => page.locator(`[data-card-id="${c.id}"]`);
const arrow = page.getByRole('button', { name: 'Connect with an arrow' });
const say = page.locator('.tb-say');
const shot = (name) => process.env.SHOT_DIR && page.screenshot({ path: `${process.env.SHOT_DIR}/step65-${name}.png` });
const pick = async (c) => {
  await card(c).tap({ position: { x: 100, y: 12 } });
  await arrow.waitFor();
  await sleep(500);
};
await card(a).waitFor();
await sleep(500);

await pick(a);
check((await page.locator('[data-handle="arrow"]').count()) === 0 && (await page.locator('[data-handle="resize"]').isVisible()), 'a selected card has the resize grip and no arrow button on it');
const fits = (bar = '.tb-actions') => page.evaluate((bar) => [...document.querySelectorAll(`${bar} .tool`)].filter((b) => b.offsetWidth).every((b) => { const r = b.getBoundingClientRect(); return r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.width >= 44 && r.height >= 40; }), bar);
check(await fits(), 'all its actions fit in the bar at 360 px, each at least 44 px wide');
await shot('selected');
await arrow.tap();
await say.waitFor();
check((await page.locator('[data-handle="resize"]').count()) === 0, 'while the arrow waits, the grip is gone');
await shot('waiting');

await card(todo).locator('input[type=checkbox]').tap({ force: true });
await sleep(700);
let now = await saved();
check((await pairs()).join() === `${a.id} ${todo.id}`, 'the next card tapped gets the arrow', JSON.stringify(now.arrows));
check(now.cards.find((c) => c.id === todo.id).data.items[0].done === false, 'and its checkbox under the finger stays as it was');
check((await say.count()) === 0 && (await page.locator('.sel-frame').getAttribute('data-handle-for')) === a.id, 'then the first card is selected again');
await shot('connected');

await arrow.tap();
await card(own).tap();
await sleep(700);
check((await pairs()).length === 2 && (await page.evaluate(() => location.hash)) === `#/b/${board}`, 'a board can be the other end too, and stays closed');

// To a card that is off the screen: the board can be moved first.
await arrow.tap();
const cdp = await context.newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
for (let n = 0; n < 2; n++) {
  await touch('touchStart', [[320, 600]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[320, 600 - i * 45]]);
  await touch('touchEnd', []);
  await sleep(300);
}
check(await say.isVisible(), 'moving the board keeps the arrow waiting');
const to = await card(far).boundingBox();
await touch('touchStart', [[to.x + 100, to.y + 12]]);
await sleep(600);
await touch('touchEnd', []);
await sleep(700);
check((await pairs()).includes(`${a.id} ${far.id}`), 'and it goes to a card that was off the screen, also when the finger rests on it', JSON.stringify(await pairs()));

// A pen or mouse on a touch screen: its press on the other card is that tap.
await page.evaluate((id) => localStorage.setItem(`zb:view:${id}`, JSON.stringify({ x: 0, y: 0, s: 1 })), board);
await page.reload();
await card(own).waitFor();
await sleep(700);
for (const [pointerType, from, to] of [['pen', own, todo], ['mouse', own, a]]) {
  await pick(from);
  await arrow.tap();
  const at = await (to === todo ? card(to).locator('input[type=checkbox]') : card(to)).boundingBox();
  const press = { x: at.x + at.width / 2, y: at.y + at.height / 2, button: 'left', clickCount: 1, pointerType };
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...press });
  await page.keyboard.press('Escape');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...press });
  await sleep(500);
  const n = (await pairs()).length;
  if (!(await arrow.count())) await pick(from);
  await arrow.tap();
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...press });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...press });
  await sleep(700);
  check((await pairs()).length === n + 1 && (await pairs()).at(-1) === `${from.id} ${to.id}` && (await say.count()) === 0, `a ${pointerType} makes the arrow too, once: not when Escape comes before it is lifted`, JSON.stringify(await pairs()));
}
check((await saved()).cards.find((c) => c.id === todo.id).data.items[0].done === false, 'and presses no checkbox');

const count = (await pairs()).length;
await pick(far);
await arrow.tap();
await page.touchscreen.tap(320, 300);
await sleep(500);
check((await say.count()) === 0, 'a tap on empty board takes it back');
await arrow.tap();
await touch('touchStart', [[320, 300]]);
await sleep(700);
await touch('touchEnd', []);
await page.locator('.ctx-menu').waitFor();
check((await say.count()) === 0, 'so does a finger that rests there, for the menu');
await page.keyboard.press('Escape');
if (!(await arrow.count())) await pick(far);
await arrow.tap();
await page.locator('.tb-actions').getByRole('button', { name: 'Cancel' }).tap();
check((await say.count()) === 0 && (await arrow.isVisible()), 'so does Cancel');
await arrow.tap();
await page.keyboard.press('Escape');
await sleep(200);
check((await say.count()) === 0 && (await arrow.isVisible()), 'so does Escape, and the card stays selected');
await arrow.tap();
await card(far).tap();
await sleep(500);
check(await say.isVisible(), 'a tap on the card itself changes nothing');
check((await pairs()).length === count, 'none of these made an arrow');

// The kinds of card with the most actions: Arrow is in the bar, and what gave way is under More.
const upload = async (buf, type, name) => {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  return (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file.id;
};
const [picture, pdf] = (
  await api('POST', `/api/boards/${board}/cards`, {
    cards: [
      { type: 'image', x: 40, y: 1200, w: 200, data: { fileId: await upload(solidPng(300, 200, [120, 90, 70]), 'image/png', 'a.png') } },
      { type: 'file', x: 40, y: 1500, w: 200, data: { fileId: await upload(makePdf(1), 'application/pdf', 'a.pdf') } },
    ],
  })
).cards;
for (const [name, c, y] of [['picture', picture, 1100], ['PDF', pdf, 1400], ['board', own, 400]]) {
  await page.evaluate(([id, y]) => localStorage.setItem(`zb:view:${id}`, JSON.stringify({ x: 0, y: -y, s: 1 })), [board, y]);
  await page.goto('about:blank');
  await page.goto(`${BASE}/#/b/${board}`);
  await card(c).waitFor();
  await sleep(700);
  await card(c).tap();
  await arrow.waitFor();
  await sleep(500);
  check(await fits(), `the actions of a ${name} fit too`);
  await shot(name);
  await page.getByRole('button', { name: 'More actions' }).tap();
  const rows = await page.locator('.action-pop .pop-row:visible').allInnerTexts();
  check(rows[0].startsWith('Move to board') && (c === own || rows[1].startsWith('Caption')), 'with the rest under More', rows.join(', '));
}

// Held sideways the bar is on the left, and short.
const inView = (sel) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; });
for (const [width, height] of [[844, 390], [740, 360]]) {
  await page.setViewportSize({ width, height });
  for (const [name, c, y] of [['note', a, 0], ['picture', picture, 1150], ['PDF', pdf, 1450], ['board', own, 430]]) {
    await page.evaluate(([id, y]) => localStorage.setItem(`zb:view:${id}`, JSON.stringify({ x: 0, y: -y, s: 1 })), [board, y]);
    await page.goto('about:blank');
    await page.goto(`${BASE}/#/b/${board}`);
    await card(c).waitFor();
    await sleep(700);
    if (c === a) {
      check(await fits('.tb-tools'), `${width}x${height}: what can be added fits in the bar`);
      const n = (await saved()).cards.length;
      const { x, y: top } = await page.locator('.tb-tools').getByRole('button', { name: 'Note', exact: true }).boundingBox();
      await touch('touchStart', [[x + 30, top + 20]]);
      for (let i = 1; i <= 8; i++) await touch('touchMove', [[x + 30 + i * 35, top + 20 + i * 25]]);
      await touch('touchEnd', []);
      await sleep(900);
      check((await saved()).cards.length === n + 1, 'a tool can be dragged down out of it');
      await page.reload();
      await card(c).waitFor();
      await sleep(700);
    }
    await card(c).tap({ position: { x: 100, y: 12 } });
    await arrow.waitFor();
    await sleep(500);
    check(await fits(), `${width}x${height}: the actions of a ${name} fit`);
    await page.getByRole('button', { name: 'More actions' }).tap();
    await page.locator('.action-pop .danger').scrollIntoViewIfNeeded();
    check((await inView('.action-pop')) && (await inView('.action-pop .danger')), 'and More opens on the screen, down to Delete');
    await shot(`${width}-${name}`);
  }
}

// A selected arrow has the most actions: two of them are under More there.
await page.evaluate((id) => localStorage.setItem(`zb:view:${id}`, JSON.stringify({ x: 0, y: 0, s: 1 })), board);
await page.reload();
await card(a).waitFor();
await sleep(700);
const between = (await saved()).arrows.find((x) => x.from_card === a.id && x.to_card === todo.id);
const line = await page.locator(`[data-arrow-id="${between.id}"] .arrow-hit`).boundingBox();
await page.touchscreen.tap(line.x + line.width / 2, line.y + line.height / 2);
await page.getByRole('button', { name: 'Delete arrow' }).waitFor();
await sleep(500);
check(await fits(), '740x360: the actions of an arrow fit');
await page.getByRole('button', { name: 'More actions' }).tap();
await shot('740-arrow');
await page.locator('.action-pop').getByText('Dashed').tap();
await sleep(500);
check((await saved()).arrows.filter((x) => x.data.dashed).length === 1 && (await page.locator('.action-pop .on').innerText()).includes('Dashed'), 'and Dashed is under More, which shows that it is on');

// Lower still, as under a browser's address bar: a finger scrolls the bar to the last action, and none gets smaller.
await page.setViewportSize({ width: 800, height: 300 });
await sleep(500);
await page.locator('.tb-actions').getByRole('button', { name: 'Done' }).tap();
await sleep(500);
check(await fits('.tb-tools'), '800x300: what can be added fits in the bar');
await page.getByRole('button', { name: 'More things to add' }).tap();
check(await page.locator('.action-pop').getByText('Camera').isVisible(), 'with Camera under More');
await shot('800-tools');
await page.getByRole('button', { name: 'More things to add' }).tap();
const last = page.getByRole('button', { name: 'More actions' });
if (!(await last.count())) await card(own).tap({ position: { x: 100, y: 12 } });
await sleep(500);
await touch('touchStart', [[38, 250]]);
for (let i = 1; i <= 8; i++) await touch('touchMove', [[38, 250 - i * 20]]);
await touch('touchEnd', []);
await sleep(500);
check((await inView('[aria-label="More actions"]')) && (await last.evaluate((b) => b.offsetHeight >= 40 && b.querySelector('svg').getBoundingClientRect().height >= 20)), '800x300: the bar scrolls to More, with buttons of 40 px');
await shot('800-scrolled');

const { page: mouse } = await login(browser);
await mouse.goto(page.url());
await mouse.locator(`[data-card-id="${a.id}"]`).click({ position: { x: 100, y: 12 } });
await mouse.locator('.sel-frame [data-handle="arrow"]').waitFor();
check((await mouse.getByRole('button', { name: 'Connect with an arrow' }).count()) === 0, 'with a mouse the handles are as they were');
check(!errors.length, 'no page errors', errors.join(' | '));

await browser.close();
done();
