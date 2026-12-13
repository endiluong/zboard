// Picture covers for boards: one of the board's own pictures as its cover. The board card then looks like
// a picture card, with a files icon and the number of cards inside in its bottom-left corner.
// Needs a server on ZB_URL started from an empty data dir. SHOT_DIR (optional) gets screenshots.
import { api, BASE, check, done, launch, login, noisePng, sleep } from './lib.mjs';

async function upload(name, buf, type = 'image/png') {
  await api('GET', '/api/me');
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  return (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file;
}
const patchBoard = async (id, cover) => {
  await api('GET', '/api/me');
  const r = await fetch(`${BASE}/api/boards/${id}`, { method: 'PATCH', headers: { cookie: api.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ data: { cover } }) });
  return { status: r.status, body: await r.json() };
};

// ---------- server ----------
const wide = await upload('wide.png', noisePng(480, 270, 7));
const tall = await upload('tall.png', noisePng(300, 400, 11));
const doc = await upload('notes.txt', Buffer.from('not a picture'), 'text/plain');

const made = await api('POST', '/api/boards/root/cards', {
  cards: [
    { type: 'board', x: 60, y: 60, title: 'Workshop post' },
    { type: 'board', x: 260, y: 60, title: 'Plain board' },
    { type: 'column', x: 700, y: 60, data: { title: 'Column' } },
  ],
});
const [post, plain, column] = made.cards;
const postId = post.child.id;
await api('POST', `/api/boards/${postId}/cards`, {
  cards: [
    { type: 'image', x: 60, y: 60, w: 240, data: { fileId: wide.id } },
    { type: 'image', x: 320, y: 60, w: 240, data: { fileId: tall.id } },
    { type: 'note', x: 60, y: 400, data: { html: 'Hello' } },
  ],
});
const inCol = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', column_id: column.id, title: 'In a column' }] })).cards[0];

let r = await patchBoard(postId, { kind: 'image', fileId: wide.id, bg: '#ff0000', value: 'x' });
check(r.status === 200 && r.body.board.data.cover.kind === 'image' && r.body.board.data.cover.fileId === wide.id && r.body.board.data.cover.bg === null, 'a picture cover is saved (colour and text dropped)');
r = await patchBoard(plain.child.id, { kind: 'image', fileId: doc.id });
check(r.status === 400, 'a file that is not a picture is refused as a cover', r.status);
r = await patchBoard(plain.child.id, { kind: 'image', fileId: 'nosuchfile123' });
check(r.status === 400, 'an unknown file is refused as a cover', r.status);
check((await api('GET', `/api/boards/${plain.child.id}`)).board.data.cover == null, 'a refused cover changes nothing');
await patchBoard(inCol.child.id, { kind: 'image', fileId: tall.id });

const root = await api('GET', '/api/boards/root?files=1');
const rootPost = root.cards.find((c) => c.id === post.id);
check(rootPost.child.cover?.kind === 'image' && rootPost.child.count === 3, 'the board card carries the picture cover and its card count');
check(!!root.files[wide.id] && !!root.files[tall.id], 'the board listing sends the cover pictures’ files');

// ---------- browser ----------
const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}/#/b/root`);
await page.waitForSelector('.card-board');
await sleep(600);
const card = (c) => page.locator(`[data-card-id="${c.id}"]`);

const pic = card(post).locator('.board-picture img');
check((await pic.count()) === 1, 'the board card shows its picture');
await page.waitForFunction((id) => document.querySelector(`[data-card-id="${id}"] .board-picture img`)?.naturalWidth > 0, post.id, { timeout: 5000 }).catch(() => {});
check(await pic.evaluate((e) => e.naturalWidth > 0), 'the picture loads');
const badge = card(post).locator('.board-badge');
check((await badge.textContent()).trim() === '3' && (await badge.locator('svg').count()) === 1, 'the badge shows a files icon and the number of cards (3)');
const box = await card(post).boundingBox();
const bb = await badge.boundingBox();
check(bb.x - box.x < 20 && box.y + box.height - (bb.y + bb.height) < 60, 'the badge sits in the bottom-left corner of the picture');
const wrap = await card(post).locator('.board-picture').boundingBox();
check(Math.abs(wrap.width / wrap.height - 480 / 270) < 0.05, 'the picture keeps its shape (16:9)', `${wrap.width}x${wrap.height}`);
check((await card(post).locator('.board-title').textContent()) === 'Workshop post', 'the board title shows under the picture');
check((await card(post).locator('.board-count').count()) === 0, 'no separate "3 cards" line under a picture cover');
check((await card(inCol).locator('.board-icon.has-picture img').count()) === 1, 'a board in a column shows its picture in the small tile');
if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/after-board.png`, clip: { x: 0, y: 0, width: 1100, height: 520 } });

// Picking a picture in the cover picker.
await card(plain).locator('.board-icon').click();
await page.click('.item-actions [aria-label="Cover"]');
await page.waitForSelector('.cover-pop');
await page.click('.cover-tabs button:has-text("Picture")');
await page.waitForSelector('.cover-note:has-text("no pictures")', { timeout: 5000 }).catch(() => {});
check((await page.locator('.cover-note').textContent()).includes('no pictures'), 'a board with no pictures says so in the Picture tab');
await page.click('.cover-close');

// The post board: reset it, then pick its tall picture by hand.
await patchBoard(postId, null);
await page.reload();
await page.waitForSelector('.card-board');
await sleep(500);
check((await card(post).locator('.board-picture').count()) === 0, 'a reset cover goes back to the plain board');
const before = (await card(post).boundingBox()).width;
await card(post).locator('.board-icon').click();
await page.click('.item-actions [aria-label="Cover"]');
await page.click('.cover-tabs button:has-text("Picture")');
await page.waitForSelector('.cover-pics button');
check((await page.locator('.cover-pics button').count()) === 2, 'the Picture tab lists the board’s two pictures');
if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/after-picker.png`, clip: { x: 0, y: 0, width: 1100, height: 620 } });
await page.click('.cover-pics button >> nth=1');
await sleep(500);
check((await card(post).locator('.board-picture img').getAttribute('src'))?.includes(tall.id), 'picking a picture shows it on the board card');
const after = (await card(post).boundingBox()).width;
check(before < 200 && after >= 238, 'a small board card grows to a picture card’s width', `${before} -> ${after}`);
check((await api('GET', `/api/boards/${postId}`)).board.data.cover?.fileId === tall.id, 'the picked cover is saved on the server');
check((await page.locator('.cover-pics button.on').count()) === 1, 'the picked picture is marked in the picker');
await page.click('.cover-tabs button:has-text("Icon")');
check((await page.locator('.cover-swatches').count()) === 2, 'colours show again on the Icon tab');
await page.click('.cover-close');
await page.keyboard.press('Control+z');
await sleep(600);
check((await card(post).locator('.board-picture').count()) === 0 && Math.abs((await card(post).boundingBox()).width - before) < 2, 'undo puts the plain cover and the old width back');
await patchBoard(postId, { kind: 'image', fileId: tall.id });
await page.reload();
await page.waitForSelector('.board-picture img');
check((await card(post).locator('.board-picture img').count()) === 1, 'a picture cover survives a reload');

// Zoomed far out, picture boards are painted like picture cards (FarSnapshot), with no errors.
await page.mouse.move(500, 400);
for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400), await sleep(40);
await sleep(1500);
check(errors.length === 0, 'no page errors', errors.join('; '));
await browser.close();
done();
