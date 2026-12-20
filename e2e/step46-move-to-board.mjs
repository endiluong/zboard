// The "Move to board" window: opens from the toolbar and the right-click menu, boards fold and unfold, a click
// picks without moving, Cancel, Esc and a click outside change nothing, Move lands the cards below what is on the
// other board, one undo puts everything back. Also: out of a column, dropped on a board card and a breadcrumb,
// board cards (not into themselves), search, keyboard, an assistant, a visitor, a phone, 70 boards.
// Needs a server on ZB_URL started from an empty data dir. SHOT_DIR (optional) gets screenshots.
import { api, BASE, center, check, done, drag, launch, login, sleep, solidPng } from './lib.mjs';

const LONG = 'A board with a very long name that goes on and on, far past the edge of any window it is shown in';
const text = (n) => `<p>${'Some words to fill the card. '.repeat(n)}</p>`;
const add = async (board, cards) => (await api('POST', `/api/boards/${board}/cards`, { cards })).cards;
const board = async (title, parent = 'root', x = 60, y = 60) => (await add(parent, [{ type: 'board', title, x, y }]))[0];
const cardsOf = async (id) => (await api('GET', `/api/boards/${id}`)).cards;
const arrowsOf = async (id) => (await api('GET', `/api/boards/${id}`)).arrows;
const boardOf = (c) => c.data.boardId;
const place = (list, ids) => JSON.stringify(ids.map((id) => list.find((c) => c.id === id)).map((c) => c && [c.id, c.x, c.y, c.column_id, c.sort]));

await api('GET', '/api/me');
const upload = async (w, h) => {
  const fd = new FormData();
  fd.append('file', new Blob([solidPng(w, h, [90, 140, 200])], { type: 'image/png' }), 'plain.png');
  return (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file.id;
};
const tall = await upload(300, 700);
const wide = await upload(800, 400);

// ---------- boards ----------
const source = await board('Source');
const src = boardOf(source);
const target = await board('Target', 'root', 300);
const tgt = boardOf(target);
const empty = boardOf(await board('Empty one', 'root', 540));
const work = boardOf(await board('Work', 'root', 780));
const plans = boardOf(await board('Plans', work));
const deep = boardOf(await board('Café deep inside', plans));
await board(LONG, work, 300);
const crowded = boardOf(await board('Crowded', 'root', 960));
await add(crowded, Array.from({ length: 200 }, (_, i) => ({ type: 'note', x: (i % 10) * 300, y: Math.floor(i / 10) * 200, data: { html: 'Note ' + i } })));
await add('root', Array.from({ length: 62 }, (_, i) => ({ type: 'board', title: `Board ${String(i + 1).padStart(2, '0')}`, x: 60 + (i % 10) * 180, y: 300 + Math.floor(i / 10) * 180 })));
const nested = await board('Nested', src, 60, 700);
const inner = boardOf(await board('Inside nested', boardOf(nested)));
await api('PATCH', `/api/boards/${boardOf(nested)}`, { data: { cover: { kind: 'image', fileId: wide } } });

// On the target: one of each kind, several of them reaching lower than a guess of 200 px.
const [tcol] = await add(tgt, [{ type: 'column', x: 1500, y: 60, w: 280, data: { title: 'Tall column' } }]);
await add(tgt, [
  { type: 'note', x: 200, y: 900, w: 200, data: { html: text(30) } },
  { type: 'todo', x: 460, y: 900, data: { title: 'List', items: Array.from({ length: 30 }, (_, i) => ({ id: 'i' + i, text: 'Item ' + i, done: false })) } },
  { type: 'image', x: 760, y: 900, w: 420, data: { fileId: tall, caption: 'A caption that takes more than one line under this picture. '.repeat(4) } },
  { type: 'link', x: 1220, y: 900, data: { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'A video' } },
  { type: 'color', x: 1800, y: 900, data: { hex: '#336699', labels: ['one', 'two', 'three'] } },
  ...Array.from({ length: 9 }, (_, i) => ({ type: 'note', column_id: tcol.id, sort: i, data: { html: text(i + 2) } })),
]);

// On the source: overlapping and loose cards, arrows, a column.
const [a, b, stays, col] = await add(src, [
  { type: 'note', x: 100, y: 100, w: 240, data: { html: 'First card' } },
  { type: 'note', x: 420, y: 130, w: 320, data: { html: text(4) } },
  { type: 'note', x: 900, y: 120, data: { html: 'Stays here' } },
  { type: 'column', x: 420, y: 420, w: 260, data: { title: 'Column' } },
]);
const [k1, k2, k3] = await add(src, [
  { type: 'image', column_id: col.id, sort: 1, w: 600, data: { fileId: tall } },
  { type: 'note', column_id: col.id, sort: 2, w: 500, data: { html: 'Second in the column' } },
  { type: 'note', column_id: col.id, sort: 3, data: { html: 'Third in the column' } },
]);
const arrow = async (from, to) => (await api('POST', `/api/boards/${src}/arrows`, { from_card: from.id, to_card: to.id, label: 'why' })).arrow;
const together = await arrow(a, b);
const crossing = await arrow(b, stays);

// ---------- desktop ----------
const browser = await launch();
const { page } = await login(browser);
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const patches = [];
page.on('request', (r) => r.method() === 'PATCH' && r.url().endsWith('/api/cards') && patches.push(r.postDataJSON().cards));
const shot = (p, name) => process.env.SHOT_DIR && p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
const on = (p) => {
  const card = (id) => p.locator(`.world .card[data-card-id="${id}"]`);
  return {
    card,
    row: (id) => p.locator(`.move-row[data-board="${id}"]`),
    open: async () => (await p.locator('.move-panel').count()) === 1,
    go: async (id, wait) => {
      await p.goto(`${BASE}/#/b/${id}`);
      if (wait) await p.waitForSelector(`[data-card-id="${wait}"]`);
      await sleep(700);
    },
    select: async (...ids) => {
      await p.keyboard.press('Escape');
      await p.keyboard.press('Escape');
      for (const [i, id] of ids.entries()) await card(id).click({ modifiers: i ? ['Shift'] : [], position: { x: 12, y: 8 } });
      await sleep(450);
    },
  };
};
const { card, row, open, go, select } = on(page);
const moveTool = page.locator('.item-actions [aria-label="Move to board"]');
const goButton = page.locator('.move-go');
// Do it and wait until the server has answered and the page shows so (an older message may still be up).
const saving = async (doIt, p = page) => {
  await Promise.all([p.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith('/api/cards')), doIt()]);
  await sleep(200);
};
const toast = () => page.locator('.toast').textContent();
// Each card as drawn, in board units.
const drawn = (p = page) =>
  p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.world > .card')].map((el) => [el.dataset.cardId, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }])));
const apart = (p, q) => Math.max(q.x - (p.x + p.w), p.x - (q.x + q.w), q.y - (p.y + p.h), p.y - (q.y + q.h));
// The moved cards lie clear of everything that was there, with a gap but not miles away.
const landed = async (id, ids, name, p = page) => {
  await on(p).go(id, ids[0]);
  const all = await drawn(p);
  const mine = ids.map((i) => all[i]);
  const others = Object.entries(all).filter(([i]) => !ids.includes(i)).map(([, r]) => r);
  const bottom = Math.max(...others.map((r) => r.y + r.h));
  const gap = Math.min(...mine.map((r) => r.y)) - bottom;
  check(mine.every(Boolean) && gap >= 40 && gap < 500, `${name}: below everything on the board, with a gap`, `${Math.round(gap)} px`);
  return mine;
};

await go(src, a.id);
const before = await cardsOf(src);
const start = await drawn();
check((await moveTool.count()) === 0 || !(await moveTool.isVisible()), 'nothing selected: no Move to board button');
await select(a.id, b.id);
check(await moveTool.isVisible(), 'cards selected: the toolbar has Move to board');
await moveTool.click();
check(await open(), 'it opens the window');
check(/Move 2 cards/.test(await page.textContent('#move-title')), 'the title says how many cards');
const names = () => page.locator('.move-row .move-name').allTextContents();
await page.waitForFunction(() => document.querySelectorAll('.move-row').length > 60);
let list = await names();
check(list[0] === 'Home' && list.includes('Source') && list.includes('Nested') && list.includes('Board 62'), 'Home on top, the path to this board unfolded, all boards in the list');
check(!list.includes('Plans') && !list.includes('Inside nested'), 'the rest is folded');
check((await row(src).getAttribute('aria-disabled')) === 'true' && /You are here/.test(await row(src).textContent()), 'the board you are on is marked and off');
check(await goButton.isDisabled(), 'Move is off until a board is picked');
const inView = (p, id) => p.evaluate((i) => {
  const l = document.querySelector('.move-list').getBoundingClientRect();
  const r = document.querySelector(`.move-row[data-board="${i}"]`).getBoundingClientRect();
  return r.top >= l.top - 1 && r.bottom <= l.bottom + 1;
}, id);
check((await page.evaluate(() => { const l = document.querySelector('.move-list'); return l.scrollHeight > l.clientHeight; })) && (await inView(page, src)), 'the list scrolls, and starts at this board');

// picking and folding
await row(src).click({ force: true }); // off, so a plain click would wait for it
check(await goButton.isDisabled(), 'this board can\'t be picked');
await row(work).click();
list = await names();
check((await row(work).getAttribute('aria-selected')) === 'true' && list.includes('Plans') && list.includes(LONG), 'a click highlights a board and unfolds it');
check(!list.includes('Café deep inside') && !patches.length && (await open()), 'one level only, and nothing has moved');
await sleep(200);
check((await inView(page, plans)) && (await inView(page, work)), 'what is inside scrolls into view');
const widths = await page.evaluate(() => { const l = document.querySelector('.move-list'); return l.scrollWidth - l.clientWidth; });
check(widths <= 0, 'a long name is cut off, not pushed out of the window', `${widths}`);
await shot(page, 'move-desktop');
await row(work).locator('.move-fold').click();
check(!(await names()).includes('Plans') && (await row(work).getAttribute('aria-selected')) === 'true', 'the arrow folds it again');
await row(work).locator('.move-fold').click();
await row(plans).click();
check((await names()).includes('Café deep inside') && (await page.textContent('.move-to')) === 'To Plans', 'the next level opens the same way, and the foot says where to');
await row(work).locator('.move-fold').click();
check(await goButton.isDisabled(), 'folding a picked board away un-picks it');

// closing changes nothing
await row(tgt).click();
await page.click('.move-foot >> text=Cancel');
check(!(await open()), 'Cancel closes it');
await moveTool.click();
await row(tgt).click();
await page.keyboard.press('Escape');
check(!(await open()) && (await page.locator('.sel-frame').count()) === 2, 'Esc closes it, the cards stay selected');
await moveTool.click();
await row(tgt).click();
await page.mouse.click(20, 400);
check(!(await open()) && (await page.locator('.sel-frame').count()) === 2, 'a click outside closes it');
await sleep(300);
check(!patches.length && place(await cardsOf(src), before.map((c) => c.id)) === place(before, before.map((c) => c.id)), 'and nothing moved');

// search
await moveTool.click();
await page.keyboard.type('CAFE');
await sleep(100);
list = await page.locator('.move-row').allTextContents();
check(list.length === 1 && /Café deep inside/.test(list[0]) && /Home \/ Work \/ Plans/.test(list[0]), 'search goes by name, without accents or capitals, and shows where the board sits', list.join('|'));
await shot(page, 'move-search');
await row(deep).click();
check(!(await goButton.isDisabled()), 'a match can be picked');
await page.fill('[aria-label="Find a board"]', 'zzz');
check(/No board with that name/.test(await page.textContent('.move-list')) && (await goButton.isDisabled()), 'no match says so, and nothing stays picked');
await page.fill('[aria-label="Find a board"]', 'source');
await row(src).click({ force: true }); // off, so a plain click would wait for it
check(await goButton.isDisabled(), 'this board can\'t be picked from a search either');
await page.keyboard.press('Escape');

// keyboard only; the keys never reach the board behind
await moveTool.click();
const focusInside = () => page.evaluate(() => !!document.activeElement.closest('.move-panel'));
for (let i = 0; i < 7; i++) await page.keyboard.press('Tab');
check(await focusInside(), 'Tab stays inside');
for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab');
check(await focusInside(), 'Shift+Tab too');
await page.focus('.move-list');
for (const k of ['Delete', 'Control+a', 'Control+d', 'Control+x', 'Control+v']) await page.keyboard.press(k);
await sleep(400);
check((await cardsOf(src)).length === before.length && (await open()) && (await page.locator('.card.cut').count()) === 0, 'Delete, Ctrl+A, D, X and V do nothing to the board behind');
await page.fill('[aria-label="Find a board"]', 'work');
await page.keyboard.press('ArrowDown');
check((await row(work).getAttribute('aria-selected')) === 'true', 'an arrow key picks a match');
await page.fill('[aria-label="Find a board"]', '');
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowRight');
check((await row(work).getAttribute('aria-expanded')) === 'true' && (await page.locator('.move-row.picked .move-name').textContent()) === LONG, 'right unfolds, and goes in');
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowLeft');
check((await row(work).getAttribute('aria-expanded')) === 'false' && (await row(work).getAttribute('aria-selected')) === 'true', 'left goes back out, and folds');
await page.fill('[aria-label="Find a board"]', 'empty');
await page.keyboard.press('ArrowDown');
await saving(() => page.keyboard.press('Enter'));
check(!(await open()) && /Moved 2 cards to “Empty one”/.test(await toast()), 'Enter moves, and a message says how many and where to', await toast());
let moved = await cardsOf(empty);
const A = () => moved.find((c) => c.id === a.id);
const B = () => moved.find((c) => c.id === b.id);
check(A().x === 40 && A().y === 40 && B().x === 360 && B().y === 70, 'an empty board: top left, arranged as before', JSON.stringify([A().x, A().y, B().x, B().y]));
check((await arrowsOf(empty)).length === 1, 'the arrow between them went along');
await page.keyboard.press('Control+z');
await page.waitForSelector(`[data-card-id="${a.id}"]`);
await sleep(600);
check(place(await cardsOf(src), before.map((c) => c.id)) === place(before, before.map((c) => c.id)), 'one undo puts both back');
const arrows = (await arrowsOf(src)).map((x) => x.id + x.label).sort().join();
check(arrows === [together, crossing].map((x) => x.id + 'why').sort().join(), 'with the arrow between them and the one to a card that stayed', arrows);
check((await page.locator('[data-arrow-id]').count()) === 2, 'both are on the screen again');

// ---------- right-click, onto a full board ----------
const tBefore = await cardsOf(tgt);
await select(a.id, b.id);
await card(a.id).click({ button: 'right', position: { x: 12, y: 8 } });
await page.locator('.ctx-item', { hasText: 'Move to board' }).click();
check((await open()) && (await page.locator('.ctx-menu').count()) === 0, 'right-click, Move to board opens the same window');
await row(tgt).click();
await saving(() => goButton.click());
moved = await cardsOf(tgt);
check(B().x - A().x === 320 && B().y - A().y === 30, 'they keep their places next to each other');
await page.click('.toast-action');
await page.waitForSelector(`.sel-frame[data-handle-for="${a.id}"]`);
check(page.url().includes(tgt) && (await card(a.id).isVisible()), 'Open goes to that board and shows the card');
await landed(tgt, [a.id, b.id], 'two cards');
check(tBefore.every((c) => JSON.stringify([c.x, c.y]) === JSON.stringify([moved.find((m) => m.id === c.id).x, moved.find((m) => m.id === c.id).y])), 'what was there stayed put');
await page.keyboard.press('Shift+1');
await sleep(600);
await shot(page, 'landed');
await api('PATCH', '/api/cards', { cards: before.filter((c) => [a.id, b.id].includes(c.id)).map((c) => ({ id: c.id, board_id: src, x: c.x, y: c.y })) });

// ---------- out of a column, with a loose card; and a column with its cards ----------
await go(src, a.id);
await select(k1.id, k2.id, stays.id);
await moveTool.click();
await row(tgt).click();
await saving(() => goButton.click());
let now = await cardsOf(tgt);
check([k1, k2].every((k) => now.find((c) => c.id === k.id).column_id === null), 'cards out of a column land loose');
await page.keyboard.press('Control+z');
await page.waitForSelector(`[data-card-id="${k1.id}"]`);
await sleep(600);
check(place(await cardsOf(src), before.map((c) => c.id)) === place(before, before.map((c) => c.id)), 'undo puts them back in the column, in the same order');
await select(k1.id, k2.id, stays.id);
await moveTool.click();
await row(tgt).click();
await saving(() => goButton.click());
const out = await landed(tgt, [k1.id, k2.id, stays.id], 'out of a column');
check(apart(out[0], out[1]) >= 0 && apart(out[0], out[2]) >= 0 && apart(out[1], out[2]) >= 0, 'and not over each other, though they are wider and taller outside it', JSON.stringify(out));
check(out[1].y > out[0].y && out[2].x > out[0].x, 'in the order they had');
await api('PATCH', '/api/cards', { cards: before.filter((c) => [k1.id, k2.id, stays.id].includes(c.id)).map((c) => ({ id: c.id, board_id: src, x: c.x, y: c.y, column_id: c.column_id, sort: c.sort })) });
await go(src, col.id);
await select(col.id);
await moveTool.click();
await row(tgt).click();
await saving(() => goButton.click());
check(/Moved 1 card to/.test(await toast()), 'a column counts as one card', await toast());
now = await cardsOf(tgt);
check([k1, k2, k3].every((k) => now.find((c) => c.id === k.id)?.column_id === col.id), 'a column takes its cards along');
await page.keyboard.press('Control+z');
await page.waitForSelector(`[data-card-id="${k1.id}"]`);
await sleep(600);
check(place(await cardsOf(src), before.map((c) => c.id)) === place(before, before.map((c) => c.id)), 'and undo brings it all back');

// ---------- dropped on a board card and on a breadcrumb ----------
await select(a.id, b.id);
await saving(async () => drag(page, { x: (await card(a.id).boundingBox()).x + 12, y: (await card(a.id).boundingBox()).y + 8 }, await center(card(nested.id))));
check(/Moved 2 cards to “Nested”/.test(await toast()), 'dropped on a board card: the same message', await toast());
moved = await cardsOf(boardOf(nested));
check(B().x - A().x === 320 && B().y - A().y === 30, 'and the same arrangement');
await page.keyboard.press('Control+z');
await page.waitForSelector(`[data-card-id="${a.id}"]`);
await sleep(500);
check(place(await cardsOf(src), [a.id, b.id]) === place(before, [a.id, b.id]), 'undone');
await page.keyboard.press('Escape');
await page.keyboard.press('Shift+1');
await sleep(600);
const kid = await card(k2.id).boundingBox();
await saving(async () => drag(page, { x: kid.x + 12, y: kid.y + 8 }, await center(page.locator('.crumb[data-drop-board="root"]'))));
await landed('root', [k2.id], 'from a column onto a breadcrumb');
check((await cardsOf('root')).find((c) => c.id === k2.id).w === 500, 'with its own width');
await api('PATCH', '/api/cards', { cards: before.filter((c) => c.id === k2.id).map((c) => ({ id: c.id, board_id: src, x: c.x, y: c.y, column_id: c.column_id, sort: c.sort })) });
await go(src, a.id);

// two moves right after each other don't land on each other
for (const c of [a, b]) {
  await select(c.id);
  await moveTool.click();
  await page.fill('[aria-label="Find a board"]', 'empty');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
}
await sleep(800);
await go(empty, a.id);
const two = await drawn();
check(apart(two[a.id], two[b.id]) >= 40, 'two quick moves land under each other');
await api('PATCH', '/api/cards', { cards: before.filter((c) => [a.id, b.id].includes(c.id)).map((c) => ({ id: c.id, board_id: src, x: c.x, y: c.y })) });

// a board with so many cards that only those near the screen are drawn
await go(src, a.id);
await select(a.id);
await moveTool.click();
await row(crowded).click();
await saving(() => goButton.click());
await page.click('.toast-action');
await page.waitForSelector(`.sel-frame[data-handle-for="${a.id}"]`).catch(() => {});
check(await card(a.id).isVisible(), 'Open finds the card on a board of 200');
check((await cardsOf(crowded)).find((c) => c.id === a.id).y > 19 * 200 + 40, 'it landed below them all');
await api('PATCH', '/api/cards', { cards: before.filter((c) => c.id === a.id).map((c) => ({ id: c.id, board_id: src, x: c.x, y: c.y })) });

// ---------- a board card ----------
await go(src, nested.id);
await select(nested.id);
await moveTool.click();
await page.waitForFunction(() => document.querySelectorAll('.move-row').length > 60);
check(/Being moved/.test(await row(boardOf(nested)).textContent()), 'a board being moved is marked');
await row(boardOf(nested)).click({ force: true }); // off, so a plain click would wait for it
check(await goButton.isDisabled(), "and can't be picked");
await row(inner).click({ force: true }); // off, so a plain click would wait for it
check((await row(inner).getAttribute('aria-disabled')) === 'true' && (await goButton.isDisabled()), 'nor can a board inside it');
await row(deep).count().then((n) => check(n === 0, 'other branches stay folded'));
await row(work).click();
await saving(() => goButton.click());
const parent = async () => (await api('GET', '/api/boards')).boards.find((x) => x.id === boardOf(nested)).parent_id;
check((await parent()) === work, 'a board moves with what is inside it');
await page.keyboard.press('Control+z');
await sleep(700);
check((await parent()) === src, 'and comes back');

// ---------- passwords ----------
await arrow(a, b); // master's; moving only one end would cut it
const keys = {};
for (const role of ['assistant', 'visitor']) {
  const password = `${role}-password-1`;
  keys[role] = { password, ...(await api('POST', '/api/keys', { role, password })).key };
}
const as = async (role) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE + '/');
  await p.fill('input[type=password]', keys[role].password);
  await p.click('button[type=submit]');
  await p.waitForSelector('.canvas');
  await on(p).go(src, a.id);
  return p;
};
const offers = async (p, id) => {
  await on(p).select(id);
  const tool = await p.locator('.item-actions [aria-label="Move to board"]').count();
  await on(p).card(id).click({ button: 'right', position: { x: 12, y: 8 } });
  const menu = await p.locator('.ctx-item', { hasText: 'Move to board' }).count();
  await p.keyboard.press('Escape');
  return `${tool}${menu}`;
};
const visitor = await as('visitor');
check((await offers(visitor, a.id)) === '00', 'a visitor is never offered it');
let bot = await as('assistant');
check((await offers(bot, a.id)) === '00', "an assistant isn't, on master's cards");
const own = await bot.evaluate(async (id) => (await (await fetch(`/api/boards/${id}/cards`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cards: [{ type: 'note', x: 900, y: 420, data: { html: 'By the assistant' } }] }) })).json()).cards[0], src);
await bot.reload();
await bot.waitForSelector(`[data-card-id="${own.id}"]`);
await sleep(500);
check((await offers(bot, own.id)) === '11', 'but on its own cards it is');
await bot.close();
await api('PATCH', `/api/keys/${keys.assistant.id}`, { arrange: true });
bot = await as('assistant');
check((await offers(bot, a.id)) === '11', "with May arrange my cards: on master's too");
await on(bot).select(a.id);
await bot.click('.item-actions [aria-label="Move to board"]');
await on(bot).row(empty).click();
await saving(() => bot.click('.move-go'), bot);
check((await cardsOf(src)).some((c) => c.id === a.id) && /somebody else's arrow/.test(await bot.textContent('.toast')), "a move that would cut somebody else's arrow is refused, with the reason", await bot.textContent('.toast'));
await bot.waitForSelector(`[data-card-id="${a.id}"]`);
await on(bot).select(k1.id, own.id);
await bot.click('.item-actions [aria-label="Move to board"]');
await on(bot).row(empty).click();
await saving(() => bot.click('.move-go'), bot);
check((await cardsOf(empty)).find((c) => c.id === k1.id)?.owner_id === null, "it can move master's card, which stays master's");
await bot.keyboard.press('Control+z');
await sleep(700);
check((await cardsOf(src)).find((c) => c.id === k1.id)?.column_id === col.id, 'and undo it, back into the column');

// ---------- phone ----------
const { page: phone } = await login(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
phone.setDefaultTimeout(8000);
phone.on('pageerror', (e) => errors.push(e.message));
const p = on(phone);
const tap = async (loc) => {
  await loc.tap();
  await sleep(150);
};
const tapCard = async (id) => {
  await tap(p.card(id));
  await sleep(700);
};
const tool = phone.locator('.item-actions [aria-label="Move to board"]');
const fits = () => phone.evaluate(() => { const e = document.querySelector('.tb-actions'); return e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth; });
await phone.evaluate(([i]) => localStorage.setItem('zb:view:' + i, JSON.stringify({ x: 0, y: 0, s: 0.4 })), [src]);
await p.go(src, a.id);
await tapCard(a.id);
check((await tool.isVisible()) && (await fits()), 'phone: the button is in the bar, and the bar fits');
await tap(tool);
check(await p.open(), 'a tap opens the window');
const box = await phone.locator('.move-panel').boundingBox();
check(box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, 'it fits the screen', JSON.stringify(box));
check(await phone.evaluate(() => document.activeElement.tagName !== 'INPUT'), "the keyboard doesn't open by itself");
check(await inView(phone, src), 'it starts at this board');
await tap(p.row(work));
check((await p.row(work).getAttribute('aria-selected')) === 'true' && (await p.row(plans).count()) === 1, 'a tap picks and unfolds');
const size = await p.row(work).locator('.move-fold').boundingBox();
check(size.width >= 40 && size.height >= 40, 'the arrow is big enough for a finger', JSON.stringify(size));
await shot(phone, 'move-phone');
await tap(p.row(work).locator('.move-fold'));
check((await p.row(plans).count()) === 0, 'the arrow folds');
await phone.touchscreen.tap(195, 24);
await sleep(400);
check(!(await p.open()) && (await cardsOf(src)).some((c) => c.id === a.id), 'a tap outside closes it');
await tap(tool);
await tap(phone.locator('[aria-label="Find a board"]'));
await phone.keyboard.type('empty');
await tap(p.row(empty));
check(await phone.evaluate(() => document.activeElement.tagName !== 'INPUT'), 'picking a match puts the keyboard away');
await saving(() => tap(phone.locator('.move-go')), phone);
check((await cardsOf(empty)).some((c) => c.id === a.id), 'Move moves');
const [pic] = await add(src, [{ type: 'image', x: 100, y: 420, w: 240, data: { fileId: wide } }]);
await phone.waitForSelector(`[data-card-id="${pic.id}"]`);
await sleep(400);
await tapCard(pic.id);
check(!(await tool.isVisible()) && (await fits()), 'a picture fills the bar with its own buttons');
await tap(phone.locator('[aria-label="More actions"]'));
check((await phone.locator('.pop-menu .pop-row').first().textContent()) === 'Move to board', 'there it is the first row under More');
await tap(phone.locator('.pop-menu .pop-row').first());
check(await p.open(), 'which opens the window');

check(!errors.length, 'no errors on any page', errors.join(' | '));
await browser.close();
done();
