// Stacking: clicking or selecting a card never changes its layer. A PDF partly under an image stays
// under it when clicked; its outline and handles are drawn above everything, so it can still be resized.
// Bring to front changes the layer. Cards with the same z always stack the same way (newer on top), also
// in the zoomed-out snapshot. Needs a server on ZB_URL.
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
const notePoint = await el(noteId).boundingBox();
const z0 = { pdf: await zOf(pdfId), img: await zOf(imgId) };
await page.mouse.click(pb0.x + 30, pb0.y + 30); // a part of the PDF nothing covers
await sleep(400);
const pb1 = await el(pdfId).boundingBox();
check(Math.abs(pb1.x - pb0.x) < 1 && Math.abs(pb1.y - pb0.y) < 1, 'clicking the PDF does not move it', JSON.stringify([pb0, pb1]));
check((await el(pdfId).getAttribute('class')).includes('selected'), 'the PDF is selected');
check((await top(overlap.x, overlap.y)) === imgId, 'and stays under the image while selected');
const frame = page.locator(`[data-handle-for="${pdfId}"]`);
const fb = await frame.boundingBox();
check(fb && Math.abs(fb.x - pb1.x) < 1 && Math.abs(fb.width - pb1.width) < 1 && Math.abs(fb.height - pb1.height) < 1, 'its outline is drawn round the whole card, over the image', JSON.stringify([fb, pb1]));
const rh = await frame.locator('[data-handle="resize"]').boundingBox();
const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-handle]')?.dataset.handle, [rh.x + rh.width / 2, rh.y + rh.height / 2]);
check(hit === 'resize', 'its resize handle can be grabbed even where the image covers the card', String(hit));
await page.screenshot({ path: `${SHOTS}/2-clicked.png` });

await page.mouse.click(notePoint.x + 20, notePoint.y + 15); // select something else
await sleep(500);
check((await top(overlap.x, overlap.y)) === imgId, 'the image is still on top once something else is selected');
check((await zOf(pdfId)) === z0.pdf && (await zOf(imgId)) === z0.img, 'no layer was saved by the clicks');
await page.screenshot({ path: `${SHOTS}/3-after.png` });

// Resize the covered PDF from its handle: it gets wider and stays under the image.
await page.mouse.click(pb0.x + 30, pb0.y + 30);
await sleep(300);
const rh2 = await page.locator(`[data-handle-for="${pdfId}"] [data-handle="resize"]`).boundingBox();
await page.mouse.move(rh2.x + rh2.width / 2, rh2.y + rh2.height / 2);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(rh2.x + rh2.width / 2 + i * 5, rh2.y + rh2.height / 2);
await page.mouse.up();
await sleep(500);
const pb2 = await el(pdfId).boundingBox();
check(pb2.width > pb1.width + 30, 'dragging the handle widens the covered PDF', `${pb1.width} -> ${pb2.width}`);
check((await top(overlap.x, overlap.y)) === imgId && (await zOf(pdfId)) === z0.pdf, 'and it stays under the image');

// Bring to front is still how a card changes layer.
await page.mouse.click(pb0.x + 30, pb0.y + 30, { button: 'right' });
await page.getByText('Bring to front', { exact: true }).first().click();
await sleep(500);
check((await top(overlap.x, overlap.y)) === pdfId, 'Bring to front puts the PDF over the image');

await page.reload();
await page.waitForSelector('.canvas');
await sleep(800);
check((await top(overlap.x, overlap.y)) === pdfId, 'and that is saved');

// Right-click on a selected card's handle opens that card's menu (Bring to front lives there).
await page.mouse.click(pb0.x + 30, pb0.y + 30);
await sleep(300);
const nh = await page.locator(`[data-handle-for="${pdfId}"] [data-handle="arrow"]`).boundingBox(); // the resize corner is off screen
await page.mouse.click(nh.x + nh.width / 2, nh.y + nh.height / 2, { button: 'right' });
await sleep(300);
check(await page.locator('.ctx-menu').getByText('Bring to front', { exact: true }).isVisible(), 'right-click on a handle opens the card menu', JSON.stringify(nh));
await page.keyboard.press('Escape');
await sleep(200);

// A card inside a column that another card covers: a click selects it and changes no layer.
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
await sleep(400);
check((await el(kid.id).getAttribute('class')).includes('selected') && (await top(kidOverlap.x, kidOverlap.y)) === cover.id, 'clicking the card in the column selects it; the note still covers it');
check((await zOf(col.id)) === 60 && (await zOf(cover.id)) === 61, 'and no layer was saved');
await page.keyboard.press('Escape');

// A plain click (and a double-click) on the arrow handle makes no arrow, even where the handle lies over
// another card: the handle belongs to its own card.
const [ax, ay] = (await api('POST', `/api/boards/${board}/cards`, { cards: [{ type: 'note', x: 60, y: 430, w: 200, z: 70, data: { html: '<p>arrow from</p>' } }, { type: 'note', x: 250, y: 400, w: 200, z: 71, data: { html: '<p>next<br>next<br>next</p>' } }] })).cards;
await page.reload();
await page.waitForSelector('.canvas');
await sleep(800);
const axb = await el(ax.id).boundingBox();
await page.mouse.click(axb.x + 15, axb.y + 10);
await sleep(300);
const ah = await page.locator(`[data-handle-for="${ax.id}"] [data-handle="arrow"]`).boundingBox();
const under = await page.evaluate(([x, y]) => document.elementsFromPoint(x, y).map((e) => e.closest('[data-card-id]')?.dataset.cardId).find(Boolean), [ah.x + ah.width / 2, ah.y + ah.height / 2]);
const arrowCount = async () => ((await api('GET', `/api/boards/${board}`)).arrows || []).length;
const a0 = await arrowCount();
await page.mouse.click(ah.x + ah.width / 2, ah.y + ah.height / 2);
await sleep(300);
await page.mouse.dblclick(ah.x + ah.width / 2, ah.y + ah.height / 2);
await sleep(500);
check(under === ay.id && (await arrowCount()) === a0, 'a click on the arrow handle over another card makes no arrow', JSON.stringify({ under, a0, a1: await arrowCount() }));
// Shift-press on another card where the handle lies over it adds that card to the selection.
await page.keyboard.down('Shift');
await page.mouse.click(ah.x + ah.width / 2, ah.y + ah.height / 2);
await page.keyboard.up('Shift');
await sleep(300);
check((await el(ay.id).getAttribute('class')).includes('selected') && (await el(ax.id).getAttribute('class')).includes('selected'), 'Shift-click through a handle adds the card under it');
await page.keyboard.press('Escape');
await sleep(200);

// On a board of their own: Shift-drag on a card's own resize handle (nothing under it) still resizes, and a
// card being typed in shows the accent edge (its frame is hidden while editing).
const solo = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Solo', x: 600, y: 40 }] })).cards[0].data.boardId;
const [sn] = (await api('POST', `/api/boards/${solo}/cards`, { cards: [{ type: 'note', x: 100, y: 100, w: 220, data: { html: '<p>solo note</p>' } }] })).cards;
await page.goto(`${BASE}/#/b/${solo}`);
await page.waitForSelector(`[data-card-id="${sn.id}"]`);
await sleep(800);
const snb = await el(sn.id).boundingBox();
await page.mouse.click(snb.x + 20, snb.y + 10);
await sleep(300);
const srh = await page.locator(`[data-handle-for="${sn.id}"] [data-handle="resize"]`).boundingBox();
await page.keyboard.down('Shift');
await page.mouse.move(srh.x + srh.width / 2, srh.y + srh.height / 2);
await page.mouse.down();
for (let i = 1; i <= 8; i++) { await page.mouse.move(srh.x + srh.width / 2 + i * 6, srh.y + srh.height / 2); await sleep(16); }
await page.mouse.up();
await page.keyboard.up('Shift');
await sleep(500);
const snb2 = await el(sn.id).boundingBox();
check(snb2.width > snb.width + 30, 'Shift-drag on its own resize handle resizes the card', `${snb.width} -> ${snb2.width}`);
await page.mouse.dblclick(snb2.x + 20, snb2.y + 10);
await sleep(500);
const editLook = await el(sn.id).evaluate((e) => ({ editing: e.classList.contains('editing'), border: getComputedStyle(e).borderTopColor }));
const accent = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--accent)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
check(editLook.editing && editLook.border === accent, 'a card being typed in shows the accent edge', JSON.stringify({ ...editLook, accent }));
await page.keyboard.press('Escape');
await sleep(300);
await page.goto(`${BASE}/#/b/${board}`);
await page.waitForSelector('.canvas');
await sleep(600);

// Double-clicking a selected note's handle starts editing that note, as a double-click on the card does.
const dn = (await api('POST', `/api/boards/${board}/cards`, { cards: [{ type: 'note', x: 20, y: 120, w: 140, data: { html: '<p>double</p>' } }] })).cards[0].id;
await page.reload();
await page.waitForSelector(`[data-card-id="${dn}"]`);
await sleep(600);
const nb0 = await el(dn).boundingBox();
await page.mouse.click(nb0.x + 20, nb0.y + 15);
await sleep(300);
const nrh = await page.locator(`[data-handle-for="${dn}"] [data-handle="resize"]`).boundingBox();
await page.mouse.dblclick(nrh.x + nrh.width / 2, nrh.y + nrh.height / 2);
await sleep(400);
const ncls = await el(dn).getAttribute('class');
check(ncls.includes('editing'), 'double-clicking a handle starts editing its card', ncls + ' ' + JSON.stringify(nrh));
await page.keyboard.press('Escape');
await page.mouse.click(5, 300);
await sleep(300);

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
// Far out on a big board (over 150 cards) the board is painted as one picture, which can't use zIndex:
// an older card with the higher z must still be painted over a newer one.
const big = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Big', x: 300, y: 40 }] })).cards[0].data.boardId;
const tall = (t) => `<p>${Array(8).fill(t).join('<br>')}</p>`;
const [older] = (await api('POST', `/api/boards/${big}/cards`, { cards: [{ type: 'note', x: 0, y: 0, w: 300, z: 500, color: '#ff0000', data: { html: tall('older, high z') } }] })).cards;
await sleep(5);
const [newer] = (await api('POST', `/api/boards/${big}/cards`, { cards: [{ type: 'note', x: 150, y: 60, w: 300, z: 10, color: '#0000ff', data: { html: tall('newer, low z') } }] })).cards;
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
// Selecting the covered (blue) card there keeps it in the picture, under the red one; only its frame is live.
const nbb = await el(newer.id).boundingBox();
await page.mouse.click(nbb.x + nbb.width - 3, nbb.y + nbb.height / 2); // its part the red card doesn't cover
await sleep(800);
const farSel = await page.evaluate((id) => {
  const c = document.querySelector(`[data-card-id="${id}"]`);
  return { selected: c.classList.contains('selected'), live: getComputedStyle(c).opacity !== '0', frame: !!document.querySelector(`.sel-frame[data-handle-for="${id}"]`) };
}, newer.id);
check(farSel.selected && !farSel.live && farSel.frame, 'far out, a selected covered card stays in the picture under its cover, with its frame on top', JSON.stringify(farSel));
await page.screenshot({ path: `${SHOTS}/5-far-selected.png` });
// Resizing it there shows the card live while the handle is pulled, not just a growing outline.
const frh = await page.locator(`[data-handle-for="${newer.id}"] [data-handle="resize"]`).boundingBox();
await page.mouse.move(frh.x + frh.width / 2, frh.y + frh.height / 2);
await page.mouse.down();
for (let i = 1; i <= 6; i++) { await page.mouse.move(frh.x + frh.width / 2 + i * 4, frh.y + frh.height / 2); await sleep(30); }
const midResize = await page.evaluate((id) => getComputedStyle(document.querySelector(`[data-card-id="${id}"]`)).opacity, newer.id);
await page.mouse.up();
await sleep(800);
check(midResize !== '0', 'far out, a card being resized is shown live', midResize);
const backIn = await page.evaluate((id) => getComputedStyle(document.querySelector(`[data-card-id="${id}"]`)).opacity, newer.id);
check(backIn === '0', 'and goes back into the picture after', backIn);
// Pressing and holding the resize handle without moving: the card is shown live at once, never hidden.
const frh2 = await page.locator(`[data-handle-for="${newer.id}"] [data-handle="resize"]`).boundingBox();
await page.mouse.move(frh2.x + frh2.width / 2, frh2.y + frh2.height / 2);
await page.mouse.down();
await sleep(400);
const held = await page.evaluate((id) => getComputedStyle(document.querySelector(`[data-card-id="${id}"]`)).opacity, newer.id);
await page.mouse.up();
await sleep(600);
check(held !== '0', 'far out, holding the resize handle without moving keeps the card shown', held);

await browser.close();
done();
