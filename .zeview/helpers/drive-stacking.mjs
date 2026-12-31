// Zeview live drive for "stacking": clicking, tapping or selecting a card never changes its layer; the
// selected card's frame and handles sit above every card, so a covered card can still be resized and
// connected. Covers notes, a colour card, a cut-out PNG, a column and a card in it, multi-select, editing,
// zoom, touch, Bring to front and drag. Uses the repo's e2e/lib.mjs. Usage, from the checkout's e2e dir:
//   PW=$PWD/node_modules/playwright-core ZB_URL=$URL OUT=$RUN_DIR/stacking node --require $H/zv-pw-wsl.cjs $H/drive-stacking.mjs
import fs from 'node:fs';
const { api, BASE, check, cutoutPng, done, launch, login, sleep } = await import(new URL('../../e2e/lib.mjs', import.meta.url));
const OUT = process.env.OUT || '.';
fs.mkdirSync(OUT, { recursive: true });

await api('GET', '/api/me');
const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Zeview stay behind', x: 40, y: 40 }] })).cards[0].data.boardId;
const fd = new FormData();
fd.append('file', new Blob([cutoutPng(300, 360, [60, 140, 60])], { type: 'image/png' }), 'cut.png');
const cut = (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file;
const note = (x, y, z, t, extra = {}) => ({ type: 'note', x, y, w: 220, z, data: { html: `<p>${t}</p>` }, ...extra });
const tall = (t) => Array(4).fill(t).join('<br>');
const { cards } = await api('POST', `/api/boards/${board}/cards`, {
  cards: [
    note(80, 80, 1, tall('A under B')),
    note(200, 130, 2, tall('B on top')),
    { type: 'color', x: 560, y: 80, w: 200, z: 1, data: { hex: '#3b82f6' } },
    note(640, 140, 2, tall('F over colour')),
    { type: 'image', x: 80, y: 380, w: 200, z: 1, data: { fileId: cut.id, caption: '' } },
    note(200, 430, 2, tall('G over cutout')),
    { type: 'column', x: 560, y: 380, w: 240, z: 1, data: { title: 'Col' } },
    note(700, 420, 2, tall('H over column')),
  ],
});
const [A, B, K, F, P, G, COL, H] = cards.map((c) => c.id);
await api('POST', `/api/boards/${board}/cards`, { cards: [note(0, 0, 0, 'in column', { column_id: COL })] });
const getBoard = async () => api('GET', `/api/boards/${board}`);
const zs = async () => Object.fromEntries((await getBoard()).cards.map((c) => [c.id, c.z]));

const browser = await launch();
async function open(viewport, extra) {
  const { page } = await login(browser, viewport, extra);
  page.on('pageerror', () => { check(false, 'page error'); });
  await page.goto(`${BASE}/#/b/${board}`);
  await page.waitForSelector(`[data-card-id="${A}"]`);
  await sleep(900);
  return page;
}
const page = await open({ width: 1100, height: 800 });
const el = (id) => page.locator(`[data-card-id="${id}"]`);
const box = (id) => el(id).boundingBox();
const topAt = (p, x, y) => p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-card-id]')?.dataset.cardId, [x, y]);
const handleAt = (p, x, y) => p.evaluate(([x, y]) => { const h = document.elementFromPoint(x, y)?.closest('[data-handle]'); return h ? `${h.dataset.handle}:${h.closest('[data-handle-for]')?.dataset.handleFor}` : null; }, [x, y]);
const mid = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const z0 = await zs();
const bb = await box(B);
const ovAB = { x: bb.x + 15, y: bb.y + 15 };
check((await topAt(page, ovAB.x, ovAB.y)) === B, 'B covers A at first');
await page.screenshot({ path: `${OUT}/1-before.png` });

// 1. Click the visible part of A: selected, stays under B, frame fits A, handles reachable.
let ab = await box(A);
await page.mouse.click(ab.x + 20, ab.y + 15);
await sleep(400);
check((await el(A).getAttribute('class')).includes('selected'), 'click selects A');
check((await topAt(page, ovAB.x, ovAB.y)) === B, 'A stays under B when selected');
const fr = await page.locator(`.sel-frame[data-handle-for="${A}"]`).boundingBox();
check(fr && Math.abs(fr.x - ab.x) < 1.5 && Math.abs(fr.y - ab.y) < 1.5 && Math.abs(fr.width - ab.width) < 1.5 && Math.abs(fr.height - ab.height) < 1.5, 'frame matches A', JSON.stringify([fr, ab]));
const rz = mid(await page.locator(`[data-handle-for="${A}"] [data-handle="resize"]`).boundingBox());
const ar = mid(await page.locator(`[data-handle-for="${A}"] [data-handle="arrow"]`).boundingBox());
check((await handleAt(page, rz.x, rz.y)) === `resize:${A}`, 'A resize handle is on top (under B)');
check((await handleAt(page, ar.x, ar.y)) === `arrow:${A}`, 'A arrow handle is on top');
await page.screenshot({ path: `${OUT}/2-A-selected.png` });

// 2. Double-click a handle must not create a card or do anything odd.
const n0 = (await getBoard()).cards.length;
await page.mouse.dblclick(rz.x, rz.y);
await sleep(600);
const n1 = (await getBoard()).cards.length;
check(n1 === n0, 'double-click on the resize handle creates no card', `${n0} -> ${n1}`);
await page.keyboard.press('Escape');
await sleep(300);

// 3. Resize covered A from its handle.
await page.mouse.click(ab.x + 20, ab.y + 15);
await sleep(300);
const rz2 = mid(await page.locator(`[data-handle-for="${A}"] [data-handle="resize"]`).boundingBox());
await page.mouse.move(rz2.x, rz2.y); await page.mouse.down();
for (let i = 1; i <= 10; i++) { await page.mouse.move(rz2.x + i * 6, rz2.y); await sleep(16); }
await page.mouse.up();
await sleep(500);
const ab2 = await box(A);
check(ab2.width > ab.width + 40, 'resize handle widens covered A', `${ab.width} -> ${ab2.width}`);
const fr2 = await page.locator(`.sel-frame[data-handle-for="${A}"]`).boundingBox();
check(fr2 && Math.abs(fr2.width - ab2.width) < 1.5, 'frame follows the new size', JSON.stringify([fr2, ab2]));
check((await topAt(page, ovAB.x, ovAB.y)) === B, 'A still under B after resize');

// 4. Arrow from covered A to K.
const arrows0 = (await getBoard()).arrows?.length ?? 0;
const ar2 = mid(await page.locator(`[data-handle-for="${A}"] [data-handle="arrow"]`).boundingBox());
const kb = await box(K);
await page.mouse.move(ar2.x, ar2.y); await page.mouse.down();
for (let i = 1; i <= 12; i++) { await page.mouse.move(ar2.x + ((kb.x + 30 - ar2.x) * i) / 12, ar2.y + ((kb.y + 30 - ar2.y) * i) / 12); await sleep(16); }
await page.mouse.up();
await sleep(600);
const arrows1 = (await getBoard()).arrows ?? [];
check(arrows1.length === arrows0 + 1 && arrows1.some((a) => (a.from_card ?? a.from) === A), 'arrow handle on covered A connects to K', JSON.stringify(arrows1).slice(0, 200));

// 5. Multi-select A + B: two frames, nothing raised.
await page.keyboard.press('Escape'); await sleep(200);
ab = await box(A);
await page.mouse.click(ab.x + 20, ab.y + 15);
await sleep(300);
await page.keyboard.down('Shift');
await page.mouse.click(bb.x + bb.width - 20, bb.y + bb.height - 15);
await page.keyboard.up('Shift');
await sleep(400);
const selIds = await page.evaluate(() => [...document.querySelectorAll('.card.selected')].map((e) => e.dataset.cardId));
check((await page.locator('.sel-frame').count()) === 2, 'shift-click: two frames', JSON.stringify({ frames: await page.locator('.sel-frame').count(), selIds, A, B }));
check((await topAt(page, ovAB.x, ovAB.y)) === B, 'multi-select changes no layer');
await page.screenshot({ path: `${OUT}/3-multi.png` });
await page.keyboard.press('Escape'); await sleep(200);

// 6. Colour card, cutout PNG, column: selected, stay under, frame present.
for (const [id, over, name, pt] of [[K, F, 'colour card', (b) => ({ x: b.x + 15, y: b.y + 15 })], [P, G, 'cutout PNG', (b) => ({ x: b.x + 60, y: b.y + 120 })], [COL, H, 'column', (b) => ({ x: b.x + 20, y: b.y + 12 })]]) {
  const b = await box(id);
  const p = pt(b);
  await page.mouse.click(p.x, p.y);
  await sleep(400);
  const ob = await box(over);
  const ov = { x: ob.x + 10, y: ob.y + 10 };
  check((await el(id).getAttribute('class')).includes('selected'), `${name}: selected`);
  check((await page.locator(`.sel-frame[data-handle-for="${id}"]`).count()) === 1, `${name}: has a frame`);
  check((await topAt(page, ov.x, ov.y)) === over, `${name}: stays under the note`);
  await page.screenshot({ path: `${OUT}/4-${name.replace(/ /g, '-')}.png` });
  await page.keyboard.press('Escape'); await sleep(200);
}
// Card inside a column: selected, no frame of its own (columns own their kids), nothing raised.
const kid = page.locator(`[data-card-id="${COL}"] [data-card-id]`).first();
if (await kid.count()) {
  const kb2 = await kid.boundingBox();
  await page.mouse.click(kb2.x + 10, kb2.y + 8);
  await sleep(400);
  check((await page.locator('.sel-frame').count()) === 0, 'card in a column: no separate frame');
  await page.keyboard.press('Escape'); await sleep(200);
} else check(false, 'column child rendered');

// 7. Editing A brings it forward while editing; Esc puts it back, z unchanged.
ab = await box(A);
await page.mouse.dblclick(ab.x + 20, ab.y + 15);
await sleep(500);
check((await topAt(page, ovAB.x, ovAB.y)) === A, 'editing A brings it forward');
await page.keyboard.press('Escape');
await sleep(300);
await page.mouse.click(1000, 760);
await sleep(400);
check((await topAt(page, ovAB.x, ovAB.y)) === B, 'after editing A is back under B');

// 8. Zoom in: frame still matches A.
await page.mouse.move(400, 300);
await page.keyboard.down('Control');
for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -200); await sleep(80); }
await page.keyboard.up('Control');
await sleep(900);
ab = await box(A);
await page.mouse.click(ab.x + 15, ab.y + 12);
await sleep(400);
const fz = await page.locator(`.sel-frame[data-handle-for="${A}"]`).boundingBox();
check(fz && Math.abs(fz.x - ab.x) < 2 && Math.abs(fz.width - ab.width) < 2 && Math.abs(fz.height - ab.height) < 2, 'zoomed in: frame matches A', JSON.stringify([fz, ab]));
await page.screenshot({ path: `${OUT}/5-zoomed.png` });
await page.keyboard.press('Escape');
await page.mouse.move(400, 300);
await page.keyboard.down('Control');
for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 200); await sleep(80); }
await page.keyboard.up('Control');
await sleep(600);

// No layer changed so far.
const z1 = await zs();
const changed = Object.keys(z0).filter((id) => z0[id] !== z1[id]);
check(changed.length === 0, 'no z was saved by clicks, selection, resize, arrow, edit', JSON.stringify(changed));

// 9. Touch: tap covered A; the resize grip is above B, and an arrow starts in the bar.
const tp = await open({ width: 820, height: 1100 }, { isMobile: true, hasTouch: true });
const tbA = await tp.locator(`[data-card-id="${A}"]`).boundingBox();
const tbB = await tp.locator(`[data-card-id="${B}"]`).boundingBox();
await tp.touchscreen.tap(tbA.x + 15, tbA.y + 12);
await sleep(600);
check((await tp.locator(`[data-card-id="${A}"]`).getAttribute('class')).includes('selected'), 'touch: tap selects A');
check((await topAt(tp, tbB.x + 15, tbB.y + 15)) === B, 'touch: A stays under B');
const tr = await tp.locator(`[data-handle-for="${A}"] .handle-resize-touch`).boundingBox();
check(tr && (await handleAt(tp, mid(tr).x, mid(tr).y)) === `resize:${A}`, 'touch: resize circle reachable over B');
await tp.screenshot({ path: `${OUT}/6-touch.png` });
await tp.getByRole('button', { name: 'Connect with an arrow' }).tap();
await tp.touchscreen.tap(tbB.x + tbB.width - 15, tbB.y + tbB.height - 15);
await sleep(600);
check((await getBoard()).arrows.some((r) => r.from_card === A && r.to_card === B), 'touch: Arrow in the bar connects A to B');
const z2 = await zs();
check(Object.keys(z0).every((id) => z0[id] === z2[id]), 'touch: no z saved');

// 10. Bring to front still works; drag still raises.
await page.bringToFront();
await page.reload(); await page.waitForSelector(`[data-card-id="${K}"]`); await sleep(900);
const kb3 = await box(K);
await page.mouse.click(kb3.x + 15, kb3.y + 15, { button: 'right' });
await sleep(300);
await page.locator('.ctx-menu').getByText('Bring to front', { exact: true }).click();
await sleep(500);
const fb = await box(F);
check((await topAt(page, fb.x + 10, fb.y + 10)) === K, 'Bring to front puts the colour card over F');
const pb = await box(P);
await page.mouse.move(pb.x + 60, pb.y + 120); await page.mouse.down();
for (let i = 1; i <= 8; i++) { await page.mouse.move(pb.x + 60 + i * 3, pb.y + 120 + i); await sleep(16); }
await page.mouse.up();
await sleep(600);
const gb = await box(G);
check((await topAt(page, gb.x + 30, gb.y + 30)) === P || (await zs())[P] > (await zs())[G], 'dragging the cutout raises it');
await page.screenshot({ path: `${OUT}/7-front-and-drag.png` });

await browser.close();
done();
