// Stacking: a PDF card partly under an image comes to the front when clicked, stays there after
// something else is selected, and does not move. A click on a card nothing covers changes no z.
// Cards with the same z always stack the same way (newer on top). Needs a server on ZB_URL.
import { api, BASE, check, done, launch, login, makePdf, sleep, solidPng } from './lib.mjs';

await api('GET', '/api/me');
const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Stacking', x: 40, y: 40 }] })).cards[0].data.boardId;
const upload = async (buf, type, name) => {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  return (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file;
};
const pdf = await upload(makePdf(10), 'application/pdf', 'Gold NMM.pdf');
const img = await upload(solidPng(400, 440, [60, 60, 70]), 'image/png', 'handle.png');
const { cards } = await api('POST', `/api/boards/${board}/cards`, {
  cards: [
    { type: 'file', x: 200, y: 120, w: 300, z: 1, data: { fileId: pdf.id, caption: '' } },
    { type: 'image', x: 380, y: 260, w: 220, z: 2, data: { fileId: img.id, caption: '' } },
    { type: 'note', x: 700, y: 120, z: 3, data: { html: '<p>Somewhere else</p>' } },
  ],
});
const [pdfId, imgId, noteId] = cards.map((c) => c.id);

const SHOTS = process.env.SHOT_DIR || '/tmp';
const browser = await launch();
const { page } = await login(browser, { width: 1000, height: 700 });
await page.goto(`${BASE}/#/b/${board}`);
await page.waitForSelector(`[data-card-id="${pdfId}"] img, [data-card-id="${pdfId}"] canvas`, { timeout: 10000 }).catch(() => {});
await sleep(1200);
const el = (id) => page.locator(`[data-card-id="${id}"]`);
const top = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-card-id]')?.dataset.cardId, [x, y]);
const zOf = async (id) => (await api('GET', `/api/boards/${board}`)).cards.find((c) => c.id === id).z;

const ib = await el(imgId).boundingBox();
const overlap = { x: ib.x + 40, y: ib.y + 20 }; // inside both cards
check((await top(overlap.x, overlap.y)) === imgId, 'at first the image is above the PDF where they overlap');
await page.screenshot({ path: `${SHOTS}/1-before.png` });

const pb0 = await el(pdfId).boundingBox();
await page.evaluate((id) => {
  const node = document.querySelector(`[data-card-id="${id}"]`);
  window.zvMoved = 0;
  new MutationObserver((ms) => ms.forEach((m) => m.removedNodes.forEach((n) => n === node && window.zvMoved++))).observe(node.parentNode, { childList: true });
}, pdfId);
const notePoint = await el(noteId).boundingBox();
await page.mouse.click(pb0.x + pb0.width - 30, pb0.y + 30); // a part of the PDF nothing covers
await sleep(300);
const pb1 = await el(pdfId).boundingBox();
check(Math.abs(pb1.x - pb0.x) < 1 && Math.abs(pb1.y - pb0.y) < 1, 'clicking the PDF does not move it', JSON.stringify([pb0, pb1]));
check((await top(overlap.x, overlap.y)) === pdfId, 'the clicked PDF is in front');
// Moving a card's node in the DOM reloads any iframe in it (a playing video would restart).
check((await page.evaluate(() => window.zvMoved)) === 0, 'the raised card stays where it is in the DOM');
await page.screenshot({ path: `${SHOTS}/2-clicked.png` });

await page.mouse.click(notePoint.x + 20, notePoint.y + 15); // select something else
await sleep(500);
check((await top(overlap.x, overlap.y)) === pdfId, 'and stays in front once something else is selected');
check((await zOf(pdfId)) > (await zOf(imgId)), 'the new order is saved');
await page.screenshot({ path: `${SHOTS}/3-after.png` });

const noteZ = await zOf(noteId);
await page.mouse.click(notePoint.x + 20, notePoint.y + 15);
await sleep(400);
check((await zOf(noteId)) === noteZ, 'a click on a card nothing covers leaves its z alone');

await page.reload();
await page.waitForSelector('.canvas');
await sleep(800);
check((await top(overlap.x, overlap.y)) === pdfId, 'after a reload the PDF is still in front');

// Same z: newer card on top, every time.
const same = await api('POST', `/api/boards/${board}/cards`, {
  cards: [
    { type: 'note', x: 200, y: 520, z: 50, data: { html: '<p>older</p>' } },
  ],
});
await sleep(20);
const same2 = await api('POST', `/api/boards/${board}/cards`, { cards: [{ type: 'note', x: 230, y: 540, z: 50, data: { html: '<p>newer</p>' } }] });
await page.reload();
await page.waitForSelector('.canvas');
await sleep(800);
const ob = await el(same.cards[0].id).boundingBox();
check((await top(ob.x + 40, ob.y + 30)) === same2.cards[0].id, 'two cards with the same z: the newer one is on top');
const newer = same2.cards[0].id;
const nb = await el(newer).boundingBox();
await page.mouse.click(nb.x + nb.width - 15, nb.y + nb.height - 10); // the newer card, which nothing covers
await sleep(400);
check((await zOf(newer)) === 50, 'a click on the newer of two same-z cards leaves its z alone', String(await zOf(newer)));


// A card inside a column that another card covers: the click brings the column forward.
const col = (await api('POST', `/api/boards/${board}/cards`, { cards: [{ type: 'column', x: 640, y: 300, z: 60, data: { title: 'Col' } }] })).cards[0];
const kid = (await api('POST', `/api/boards/${board}/cards`, { cards: [{ type: 'note', x: 0, y: 0, column_id: col.id, sort: 1, data: { html: '<p>in the column</p>' } }] })).cards[0];
const cover = (await api('POST', `/api/boards/${board}/cards`, { cards: [{ type: 'note', x: 700, y: 330, z: 61, data: { html: '<p>cover<br>cover<br>cover</p>' } }] })).cards[0];
await page.reload();
await page.waitForSelector('.canvas');
await sleep(800);
const kb = await el(kid.id).boundingBox();
const cb = await el(cover.id).boundingBox();
const kidOverlap = { x: Math.max(kb.x, cb.x) + 10, y: Math.max(kb.y, cb.y) + 10 };
check((await top(kidOverlap.x, kidOverlap.y)) === cover.id, 'at first a note covers the card in the column');
await page.mouse.click(kb.x + 8, kb.y + 8);
await sleep(300);
await page.mouse.click(nb.x + nb.width - 15, nb.y + nb.height - 10); // select something else
await sleep(500);
check((await zOf(col.id)) > (await zOf(cover.id)), 'clicking the card in the column brings its column forward', String(await zOf(col.id)));
check((await top(kidOverlap.x, kidOverlap.y)) === kid.id, 'and the card in the column is now in front');

// Far out on a big board (over 150 cards) the board is painted as one picture, which can't use zIndex:
// an older card with the higher z must still be painted over a newer one.
const big = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Big', x: 300, y: 40 }] })).cards[0].data.boardId;
const tall = (t) => `<p>${Array(8).fill(t).join('<br>')}</p>`;
const [older] = (await api('POST', `/api/boards/${big}/cards`, { cards: [{ type: 'note', x: 0, y: 0, w: 300, z: 500, color: '#ff0000', data: { html: tall('older, high z') } }] })).cards;
await sleep(5);
await api('POST', `/api/boards/${big}/cards`, { cards: [{ type: 'note', x: 150, y: 60, w: 300, z: 10, color: '#0000ff', data: { html: tall('newer, low z') } }] });
await api('POST', `/api/boards/${big}/cards`, { cards: Array.from({ length: 160 }, (_, i) => ({ type: 'note', x: 2000 + (i % 16) * 300, y: Math.floor(i / 16) * 300, w: 240, z: 20, data: { html: `<p>f${i}</p>` } })) });
await page.goto(`${BASE}/#/b/${big}`);
await page.waitForSelector(`[data-card-id="${older.id}"]`);
await sleep(800);
const obb = await el(older.id).boundingBox();
await page.mouse.move(obb.x + 200, obb.y + 100);
await page.keyboard.down('Control');
for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 200); await sleep(60); }
await page.keyboard.up('Control');
await sleep(1500);
const px = await page.evaluate(() => {
  const cv = [...document.querySelectorAll('.world canvas')].find((c) => c.width > 0 && c.style.left !== '');
  if (!cv) return null;
  const x1 = parseFloat(cv.style.left), y1 = parseFloat(cv.style.top), k = cv.width / parseFloat(cv.style.width);
  return [...cv.getContext('2d').getImageData(Math.round((200 - x1) * k), Math.round((100 - y1) * k), 1, 1).data];
});
check(px && px[0] > 200 && px[2] < 80, 'far out on a big board, the card with the higher z is painted on top', JSON.stringify(px));
await page.screenshot({ path: `${SHOTS}/4-far.png` });

await browser.close();
done();
