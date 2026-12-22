// Engine extract, step 1 (docs/engine-extract-plan.md, section 7): lock down how the board answers the mouse,
// the wheel and fingers today, so moving that code out of Board.jsx can't silently change it. Each check
// names the Board.jsx lines (at 175e1fd; the plan's numbers are a few lines off) it holds in place. Needs a server on ZB_URL.
//
// Already covered elsewhere, so not repeated here: right-drag pans and right-click opens the menu (step5:26-38),
// Shift-click through a handle (step35:132-137), double-click a board title renames (step10:75), double-click
// an arrow edits its label (step11:94-95), double tap edits a note (step3:98-105), the wheel scrolls the
// in-card reader without panning the board (step48:80-91), pinch zooms (step3:53-72).
// step3, step35 and step48 are linked as checks of boards-and-cards.md next to this script; step5, step10
// and step11 are not (each has a failure of its own on this branch), so what they hold is not guarded on
// canvas changes until they are fixed and linked.
import { api, BASE, PASSWORD, check, done, guideMd, launch, login, sleep, upload } from './lib.mjs';

await api('GET', '/api/me');
const md = await upload('Lockdown guide.md', 'text/markdown', guideMd() + '\n## More\n\n' + 'Let each layer dry before the next one.\n\n'.repeat(40));
const lines = Array.from({ length: 80 }, (_, i) => `line ${i + 1}`).join('<br>');
const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Lockdown', x: 40, y: 40 }] })).cards[0].data.boardId;
const [a, b, link, file, long, col] = (
  await api('POST', `/api/boards/${board}/cards`, {
    cards: [
      { type: 'note', x: 40, y: 40, w: 200, data: { html: '<p>Alpha</p>' } },
      { type: 'note', x: 280, y: 40, w: 200, data: { html: '<p>Bravo</p>' } },
      { type: 'link', x: 520, y: 40, w: 240, data: { url: 'https://example.com/', title: 'Example page', site: 'example.com' } },
      { type: 'file', x: 800, y: 40, w: 300, data: { fileId: md.id } },
      { type: 'note', x: 40, y: 300, w: 260, data: { html: `<p>${lines}</p>` } },
      { type: 'column', x: 380, y: 300, w: 260, data: { title: 'Inbox' } },
    ],
  })
).cards;
const [k1, k2] = (
  await api('POST', `/api/boards/${board}/cards`, {
    cards: [
      { type: 'note', x: 0, y: 0, column_id: col.id, sort: 1, data: { html: '<p>first kid</p>' } },
      { type: 'note', x: 0, y: 0, w: 400, column_id: col.id, sort: 2, data: { html: '<p>second kid</p>' } },
    ],
  })
).cards;
const server = async () => Object.fromEntries((await api('GET', `/api/boards/${board}`)).cards.map((c) => [c.id, c]));

const browser = await launch();
const errors = [];

// The view as numbers, from .world's transform: translate(Xpx, Ypx) scale(S).
const view = async (page) => {
  const t = await page.locator('.world').evaluate((e) => e.style.transform);
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)(?: scale\(([\d.]+)\))?/.exec(t);
  return m ? { x: +m[1], y: +m[2], s: m[3] ? +m[3] : 1 } : { x: NaN, y: NaN, s: NaN, t };
};
const fmt = (v) => `${v.x},${v.y}@${v.s}`;
const moved = (v0, v1, dx, dy) => Math.abs(v1.x - v0.x - dx) < 2 && Math.abs(v1.y - v0.y - dy) < 2 && v1.s === v0.s;
const menuOpen = async (page) => (await page.locator('.ctx-menu').count()) === 1;
const selected = async (page, id) => (await page.locator(`[data-card-id="${id}"]`).getAttribute('class')).includes('selected');
// A press, a drag of (dx, dy) in small steps, and a release, with any mouse button. Returns how many
// selection boxes were drawn while the button was still down: releasing always clears the box (the 'box'
// branch of up() calls setBox(null)), so counting after the release would prove nothing.
async function dragWith(page, from, dx, dy, button = 'left') {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button });
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + (dx * i) / 10, from.y + (dy * i) / 10);
  await sleep(50);
  const boxes = await page.locator('.box-select').count();
  await page.mouse.up({ button });
  await sleep(250);
  return boxes;
}
// Log in in a fresh context whose navigator.platform is faked before the app's code runs, because IS_MAC
// is read once at load (Board.jsx:52). Both sections set it, so the result does not depend on the host.
async function loginAs(platform, userAgent) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent });
  await context.addInitScript((p) => Object.defineProperty(Navigator.prototype, 'platform', { get: () => p }), platform);
  const page = await context.newPage();
  await page.goto(BASE + '/');
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForSelector('.canvas');
  return { context, page };
}
async function open(page) {
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/#/b/${board}`);
  await page.waitForSelector(`[data-card-id="${k2.id}"]`);
  await page.locator(`[data-card-id="${file.id}"] .file-read`).waitFor({ timeout: 15000 });
  await sleep(500);
}
const card = (page, id) => page.locator(`[data-card-id="${id}"]`);
const box = (page, id) => card(page, id).boundingBox();
const mid = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
async function reset(page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await sleep(200);
}

// ---------------------------------------------------------------- mouse, not a Mac (faked Windows)
{
  const { page, context } = await loginAs('Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');
  await open(page);
  check((await page.evaluate(() => navigator.platform)) === 'Win32', 'not a Mac: the page sees Windows');
  const canvas = await page.locator('.canvas').boundingBox();
  const empty = { x: canvas.x + canvas.width - 200, y: canvas.y + canvas.height - 150 };

  // Left-drag on empty board draws a box and selects the cards it touches, live, and only those; Shift adds
  // to what was selected (Board.jsx:1721-1728, 1813-1825). Counting the box here also shows that .box-select
  // matches something, which the "draws no selection box" checks below rely on.
  const chosen = () => page.locator('.card.selected').evaluateAll((els) => els.map((e) => e.dataset.cardId).sort().join(','));
  const ids = (...cs) => cs.map((c) => c.id).sort().join(',');
  const boxView = await view(page);
  const [ra, rb1, rl] = [await box(page, a.id), await box(page, b.id), await box(page, link.id)];
  const gapBL = { x: (rb1.x + rb1.width + rl.x) / 2, y: ra.y - 12 }; // above the row, between Bravo and the link card
  const drawn = await dragWith(page, gapBL, ra.x + 30 - gapBL.x, 40);
  check(drawn === 1, 'left-drag on empty board draws a selection box', `boxes ${drawn}`);
  check((await chosen()) === ids(a, b), 'and selects exactly the two cards it touches, not the link card beside it', await chosen());
  check((await page.locator('.box-select').count()) === 0 && fmt(await view(page)) === fmt(boxView), 'the box is gone after the release and the board has not moved');
  await page.keyboard.down('Shift');
  await dragWith(page, gapBL, rl.x + 30 - gapBL.x, 40);
  await page.keyboard.up('Shift');
  check((await chosen()) === ids(a, b, link), 'Shift+drag of a box over the link card adds it to the two, and nothing else', await chosen());
  await dragWith(page, gapBL, rl.x + 30 - gapBL.x, 40);
  check((await chosen()) === ids(link), 'without Shift a new box replaces the selection', await chosen());
  await reset(page);
  check((await chosen()) === '', 'Escape clears it', await chosen());

  // Shift+wheel pans sideways: a vertical wheel step becomes a horizontal one (Board.jsx:459-460).
  // The event is watched too: if a browser swaps the axes itself, the app's own swap is not what is tested.
  await page.evaluate(() => addEventListener('wheel', (e) => (window.__wheel = { dx: e.deltaX, dy: e.deltaY, shift: e.shiftKey }), { capture: true, once: true, passive: true }));
  const sw0 = await view(page);
  await page.mouse.move(empty.x, empty.y);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 120);
  await page.keyboard.up('Shift');
  await sleep(400);
  const sw1 = await view(page);
  const wheelSeen = await page.evaluate(() => window.__wheel);
  check(wheelSeen?.shift && wheelSeen.dx === 0 && wheelSeen.dy === 120, 'Shift+wheel reaches the page as a vertical step with Shift held', JSON.stringify(wheelSeen));
  check(moved(sw0, sw1, -120, 0), 'Shift+wheel pans the board sideways, not up or down', `${fmt(sw0)} → ${fmt(sw1)}`);
  // Back again, for what follows.
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Shift');
  await sleep(400);

  // Middle button pans from anywhere, before any card or button is looked at (Board.jsx:1681-1684).
  let v0 = await view(page);
  const midBoxes = await dragWith(page, empty, -80, -40, 'middle');
  let v1 = await view(page);
  check(moved(v0, v1, -80, -40), 'middle-drag on empty space pans the board', `${fmt(v0)} → ${fmt(v1)}`);
  check(!(await menuOpen(page)) && midBoxes === 0, 'and opens no menu, draws no selection box while dragging', `boxes ${midBoxes}`);
  const ab0 = await box(page, a.id);
  v0 = await view(page);
  await dragWith(page, mid(ab0), 60, 30, 'middle');
  v1 = await view(page);
  const ab1 = await box(page, a.id);
  check(moved(v0, v1, 60, 30), 'middle-drag starting on a card pans the board', `${fmt(v0)} → ${fmt(v1)}`);
  check(Math.abs(ab1.x - ab0.x - 60) < 2 && !(await selected(page, a.id)) && (await server())[a.id].x === 40, 'the card rides along with the board and is not moved or selected');

  // Right-drag pans even when it starts on a button or a link card: the pan check comes before the
  // "is it a button / input / link" check (Board.jsx:1681-1684, then 1699).
  const readBtn = mid(await card(page, file.id).locator('.file-read').boundingBox());
  v0 = await view(page);
  await dragWith(page, readBtn, 70, 20, 'right');
  v1 = await view(page);
  check(moved(v0, v1, 70, 20), 'right-drag starting on a button in a card (Read here) pans', `${fmt(v0)} → ${fmt(v1)}`);
  // (The reader opens on a click and a link card on a double-click or the menu's Open, which a right
  // button press and release never fire; the pan and no-menu checks are what guard these two.)
  check(!(await menuOpen(page)), 'and opens no menu');
  v0 = await view(page);
  await dragWith(page, mid(await box(page, link.id)), -50, 40, 'right');
  v1 = await view(page);
  check(moved(v0, v1, -50, 40), 'right-drag starting on a link card pans', `${fmt(v0)} → ${fmt(v1)}`);
  check(!(await menuOpen(page)) && (await server())[link.id].x === 520, 'and opens no menu, moves no card');
  // A right-click in place on that link card still opens its card menu (Board.jsx:1899-1900).
  await page.mouse.click(mid(await box(page, link.id)).x, mid(await box(page, link.id)).y, { button: 'right' });
  await sleep(250);
  const linkMenu = await page.locator('.ctx-menu .ctx-label').allTextContents();
  check(linkMenu.includes('Open') && linkMenu.includes('Copy'), 'a right-click in place on the link card opens its card menu', linkMenu.join(','));
  await reset(page);

  // Space+drag pans from anywhere too, a card included (Board.jsx:1682, Space at 2185-2188).
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.click(empty.x, empty.y); // focus the board, nothing selected
  await sleep(150);
  const bb0 = await box(page, b.id);
  v0 = await view(page);
  await page.keyboard.down(' ');
  await dragWith(page, mid(bb0), -40, 50);
  await page.keyboard.up(' ');
  v1 = await view(page);
  check(moved(v0, v1, -40, 50), 'Space+drag starting on a card pans the board', `${fmt(v0)} → ${fmt(v1)}`);
  check((await server())[b.id].x === 280 && !(await selected(page, b.id)), 'and does not move or select the card');

  // Off a Mac, Ctrl+click on a card adds it to the selection, like Shift (Board.jsx:1713-1717), with no menu.
  await card(page, b.id).click({ position: { x: 20, y: 10 } });
  await card(page, a.id).click({ position: { x: 20, y: 10 }, modifiers: ['Control'] });
  await sleep(200);
  check((await selected(page, a.id)) && (await selected(page, b.id)) && !(await menuOpen(page)), 'off a Mac, Ctrl+click adds a card to the selection and opens no menu');
  await card(page, a.id).click({ position: { x: 20, y: 10 }, modifiers: ['Control'] });
  await sleep(200);
  check(!(await selected(page, a.id)) && (await selected(page, b.id)), 'and a second Ctrl+click takes it out again');
  await reset(page);

  // Ctrl+wheel inside the in-card reader zooms the board and leaves the reader where it was (Board.jsx:453).
  await card(page, file.id).locator('.file-read').click();
  const reader = card(page, file.id).locator('.card-reader-scroll');
  await reader.locator('h1').waitFor({ timeout: 15000 });
  await sleep(400);
  const rb = mid(await reader.boundingBox());
  await page.mouse.move(rb.x, rb.y);
  await page.mouse.wheel(0, 200);
  await sleep(400);
  const rTop = await reader.evaluate((e) => e.scrollTop);
  v0 = await view(page);
  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 100), await sleep(60);
  await page.keyboard.up('Control');
  await sleep(400);
  v1 = await view(page);
  check(rTop > 50 && v1.s < v0.s * 0.8, 'Ctrl+wheel inside the in-card reader zooms the board out', `${rTop}; ${fmt(v0)} → ${fmt(v1)}`);
  check((await reader.evaluate((e) => e.scrollTop)) === rTop, 'and does not scroll the reader');
  // Back to where it was, for what follows.
  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100), await sleep(60);
  await page.keyboard.up('Control');
  await page.keyboard.press('Escape');
  await sleep(400);

  // The wheel inside a note being edited scrolls the note (.card.editing .note-body is capped at 60vh,
  // styles.css:1314-1318); Ctrl+wheel there zooms the board (Board.jsx:453-456).
  await card(page, long.id).dblclick({ position: { x: 30, y: 20 } });
  const body = card(page, long.id).locator('.note-body[contenteditable="true"]');
  await body.waitFor();
  await sleep(300);
  const nb = mid(await body.boundingBox());
  check((await body.evaluate((e) => e.scrollHeight > e.clientHeight + 100)), 'the long note is taller than its editor, so it can scroll');
  await body.evaluate((e) => (e.scrollTop = 0));
  v0 = await view(page);
  await page.mouse.move(nb.x, nb.y);
  await page.mouse.wheel(0, 300);
  await sleep(400);
  const top1 = await body.evaluate((e) => e.scrollTop);
  v1 = await view(page);
  check(top1 > 50, 'the wheel scrolls inside a note being edited', top1);
  check(fmt(v1) === fmt(v0), 'and the board does not move', `${fmt(v0)} → ${fmt(v1)}`);
  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100), await sleep(60);
  await page.keyboard.up('Control');
  await sleep(400);
  const v2 = await view(page);
  check(v2.s > v1.s * 1.3, 'Ctrl+wheel over that note zooms the board in', `${fmt(v1)} → ${fmt(v2)}`);
  check((await body.evaluate((e) => e.scrollTop)) === top1, 'and does not scroll the note');
  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 100), await sleep(60);
  await page.keyboard.up('Control');
  await page.keyboard.press('Escape');
  await sleep(300);
  // A note that is not being edited is not a scroll box: the wheel over it pans the board (Board.jsx:453, 457-462).
  const nb2 = mid(await box(page, long.id));
  v0 = await view(page);
  await page.mouse.move(nb2.x, Math.min(nb2.y, canvas.y + canvas.height - 100));
  await page.mouse.wheel(0, 120);
  await sleep(400);
  v1 = await view(page);
  check(Math.abs(v1.y - (v0.y - 120)) < 2 && v1.s === v0.s, 'the wheel over a note that is not being edited pans the board', `${fmt(v0)} → ${fmt(v1)}`);

  // Dragging a column takes the cards in it along: they are drawn inside the column, so they ride with it.
  // A card dragged out of a column alone is lifted out where it is drawn (1846-1848) and lands where it is dropped.
  await reset(page);
  const head = mid(await card(page, col.id).locator('.col-head').boundingBox());
  const kb0 = await box(page, k1.id);
  const sc = (await view(page)).s;
  await dragWith(page, head, 120, 60);
  await sleep(400);
  const kb1 = await box(page, k1.id);
  let s = await server();
  check(Math.abs(kb1.x - kb0.x - 120) < 2 && Math.abs(kb1.y - kb0.y - 60) < 2, 'dragging a column moves the cards in it along');
  check(s[k1.id].column_id === col.id && s[k2.id].column_id === col.id && Math.abs(s[col.id].x - (380 + 120 / sc)) < 2, 'they stay in the column, and the column is saved at its new place', JSON.stringify({ x: s[col.id].x, sc }));
  // A column dragged together with one of its own cards: the card is dropped from the drag list, because
  // its column is being dragged too (Board.jsx:1836), so it stays in the column instead of being lifted out.
  await reset(page);
  await card(page, col.id).locator('.col-head').click({ position: { x: 10, y: 8 } });
  await card(page, k1.id).click({ position: { x: 20, y: 10 }, modifiers: ['Shift'] });
  await sleep(150);
  check((await selected(page, col.id)) && (await selected(page, k1.id)), 'a column and one of its cards can be selected together');
  const colX0 = (await server())[col.id].x;
  const kc0 = await box(page, k1.id);
  const sc2 = (await view(page)).s;
  await dragWith(page, mid(await card(page, col.id).locator('.col-head').boundingBox()), -60, 40);
  await sleep(400);
  const kc1 = await box(page, k1.id);
  s = await server();
  check(s[k1.id].column_id === col.id && (await card(page, col.id).locator(`[data-card-id="${k1.id}"]`).count()) === 1 && s[k1.id].sort === 1, 'dragging a column with one of its cards selected keeps that card in the column, in its place', JSON.stringify({ column_id: s[k1.id].column_id, sort: s[k1.id].sort }));
  check(Math.abs(kc1.x - kc0.x + 60) < 2 && Math.abs(kc1.y - kc0.y - 40) < 2 && Math.abs(s[col.id].x - (colX0 - 60 / sc2)) < 2, 'and the card moves once, with the column', JSON.stringify({ kc0, kc1 }));
  await reset(page);
  const kd0 = await box(page, k2.id);
  const sd = (await view(page)).s;
  const from = { x: kd0.x + kd0.width / 2, y: kd0.y + 15 };
  const to = { x: from.x + 40, y: canvas.y + canvas.height - 120 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
  await sleep(150);
  const kdDrag = await box(page, k2.id);
  await page.mouse.up();
  await sleep(800);
  const kd1 = await box(page, k2.id);
  s = await server();
  check(s[k2.id].column_id === null && (await card(page, col.id).locator(`[data-card-id="${k2.id}"]`).count()) === 0, 'a card dragged out of a column alone leaves it');
  check(Math.abs(kd1.x - kd0.x - (to.x - from.x)) < 3 && Math.abs(kd1.y - kd0.y - (to.y - from.y)) < 3, 'it lands where it was dropped, counted from where it was drawn in the column', JSON.stringify({ kd0, kd1 }));
  // Its own w is 400; the column draws it narrower. While dragged it keeps the drawn width (lifted with
  // the measured rect, Board.jsx:1848); once the server answers the drop it is back at its own w
  // (the drop patch has no w, Board.jsx:1930-1931, and the reply replaces the card, 593-594).
  check(kd0.width / sd < 300 && Math.abs(kdDrag.width - kd0.width) / sd < 6, 'while dragged out it keeps the width it was drawn at in the column', `${(kd0.width / sd).toFixed(1)} → ${(kdDrag.width / sd).toFixed(1)}`);
  check(Math.abs(kd1.width / sd - 400) < 3 && s[k2.id].w === 400, 'once dropped, it is drawn at its own width again', `${(kd1.width / sd).toFixed(1)}, w ${s[k2.id].w}`);
  check(s[k1.id].column_id === col.id, 'the other card stays in the column');
  await context.close();
}

// ---------------------------------------------------------------- mouse on a Mac (faked platform)
{
  const { page, context } = await loginAs('MacIntel', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');
  await open(page);
  check((await page.evaluate(() => navigator.platform)) === 'MacIntel', 'Mac: the page sees a Mac');
  const canvas = await page.locator('.canvas').boundingBox();
  const empty = { x: canvas.x + canvas.width - 200, y: canvas.y + canvas.height - 150 };

  // Ctrl+click is the menu click on a Mac (Board.jsx:1681): on empty board it opens the add menu …
  await page.keyboard.down('Control');
  await page.mouse.click(empty.x, empty.y);
  await page.keyboard.up('Control');
  await sleep(300);
  const items = await page.locator('.ctx-menu .ctx-label').allTextContents();
  check(items.includes('Select all') && items.includes('Note') && !items.includes('Copy'), 'Mac: Ctrl+click on empty board opens the add menu', items.join(','));
  await reset(page);

  // … on a card it opens that card's menu and selects only it, instead of adding it (Board.jsx:1574, 1681, 1713).
  await card(page, b.id).click({ position: { x: 20, y: 10 } });
  await sleep(150);
  const at = await box(page, a.id);
  await page.keyboard.down('Control');
  await page.mouse.click(at.x + 20, at.y + 10);
  await page.keyboard.up('Control');
  await sleep(300);
  const cardItems = await page.locator('.ctx-menu .ctx-label').allTextContents();
  check(cardItems.includes('Copy') && cardItems.includes('Edit'), 'Mac: Ctrl+click on a card opens its card menu', cardItems.join(','));
  check((await selected(page, a.id)) && !(await selected(page, b.id)), 'Mac: and selects just that card (Ctrl does not add to the selection)');
  await reset(page);

  // Ctrl+drag pans like a right-drag, with no menu (Board.jsx:1681-1684, 1899).
  let v0 = await view(page);
  await page.keyboard.down('Control');
  const macBoxes = await dragWith(page, empty, -60, -30);
  await page.keyboard.up('Control');
  let v1 = await view(page);
  check(moved(v0, v1, -60, -30) && !(await menuOpen(page)), 'Mac: Ctrl+drag pans without opening the menu', `${fmt(v0)} → ${fmt(v1)}`);
  check(macBoxes === 0, 'Mac: and draws no selection box while dragging', `boxes ${macBoxes}`);

  // Cmd+click adds to the selection, as Ctrl+click does elsewhere (Board.jsx:1713).
  await card(page, b.id).click({ position: { x: 20, y: 10 } });
  await card(page, a.id).click({ position: { x: 20, y: 10 }, modifiers: ['Meta'] });
  await sleep(200);
  check((await selected(page, a.id)) && (await selected(page, b.id)) && !(await menuOpen(page)), 'Mac: Cmd+click adds a card to the selection');
  // A plain right-click still opens the menu on a Mac as well.
  await reset(page);
  await page.mouse.click(empty.x, empty.y, { button: 'right' });
  await sleep(250);
  check(await menuOpen(page), 'Mac: a right-click still opens the menu');
  await context.close();
}

// ---------------------------------------------------------------- fingers
{
  const { page, context } = await login(browser, { width: 820, height: 1180 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await open(page);
  const cdp = await context.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const canvas = await page.locator('.canvas').boundingBox();
  const c = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height - 300 };

  // Pinch, then lift one finger: the other one carries on as a pan, from where it is (Board.jsx:2066-2072).
  const v0 = await view(page);
  await touch('touchStart', [{ x: c.x - 40, y: c.y, id: 0 }, { x: c.x + 40, y: c.y, id: 1 }]);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [{ x: c.x - 40 - i * 8, y: c.y, id: 0 }, { x: c.x + 40 + i * 8, y: c.y, id: 1 }]);
    await sleep(16);
  }
  const v1 = await view(page);
  check(v1.s > v0.s * 1.5, 'pinch zooms in', `${fmt(v0)} → ${fmt(v1)}`);
  // Finger 1 lifts (CDP releases the fingers a touchEnd names); finger 0 stays down.
  const f0 = { x: c.x - 120, y: c.y };
  await touch('touchEnd', [{ x: c.x + 120, y: c.y, id: 1 }]);
  await sleep(50);
  const v2 = await view(page);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [{ x: f0.x + i * 6, y: f0.y - i * 9, id: 0 }]);
    await sleep(16);
  }
  const v3 = await view(page);
  check(moved(v2, v3, 60, -90), 'after lifting one finger of a pinch, the other one keeps panning', `${fmt(v2)} → ${fmt(v3)}`);
  check(v3.s === v2.s, 'and no longer zooms');
  await touch('touchEnd', []);
  await sleep(300);
  check(!(await menuOpen(page)) && !(await page.locator('.card.selected').count()), 'and when it lifts too, nothing is opened or selected');
  await context.close();
}

check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
