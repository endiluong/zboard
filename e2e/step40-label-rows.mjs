// Label chips on cards take at most two rows: a board or note with many labels shows wider (up to a cap;
// a picture or file card keeps its width), and labels that still don't fit show as a "+N" chip. Chips on
// a picture board keep space around them. On file cards they cover neither the text nor "Read here".
// A PDF card's labels are hidden until its labels button is pressed, and again after leaving the board.
// Needs a server on ZB_URL started from an empty data dir. SHOT_DIR (optional) gets screenshots.
import { api, BASE, check, done, launch, login, makePdf, noisePng, sleep } from './lib.mjs';

async function upload(name, buf, type = 'image/png') {
  await api('GET', '/api/me');
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  return (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file;
}
const many = ['Chewie', 'PDF Tutorials', 'Video Tutorials', 'Krieg / Astra Militarum', 'cloth', 'face', 'OSL: Object Source Light', 'atmosphere', 'global illumination'];
const two = ['Chewie', 'Metal'];

const pic = await upload('wide.png', noisePng(480, 270, 7));
const made = await api('POST', '/api/boards/root/cards', {
  cards: [
    { type: 'board', x: 40, y: 40, title: 'Picture post', data: { labels: many } },
    { type: 'board', x: 40, y: 600, title: 'Few labels', data: { labels: two } },
    { type: 'board', x: 600, y: 40, title: 'Plain board', data: { labels: many } },
    { type: 'note', x: 600, y: 400, w: 240, data: { html: 'A note', labels: many } },
    { type: 'image', x: 1000, y: 40, w: 240, data: { fileId: pic.id, labels: many } },
    { type: 'note', x: 1000, y: 500, w: 240, data: { html: 'Two labels', labels: two } },
  ],
});
const [post, few, plain, note, image, noteTwo] = made.cards;
await api('POST', `/api/boards/${post.child.id}/cards`, { cards: [{ type: 'image', x: 60, y: 60, w: 240, data: { fileId: pic.id } }] });
await api('GET', '/api/me');
await fetch(`${BASE}/api/boards/${post.child.id}`, { method: 'PATCH', headers: { cookie: api.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ data: { cover: { kind: 'image', fileId: pic.id } } }) });

const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}/#/b/root`);
await page.waitForSelector('.card-board');
await sleep(900);

// Rows of chips: distinct top positions.
const rows = (c) =>
  page.evaluate((id) => {
    const tops = [...document.querySelectorAll(`[data-card-id="${id}"] .card-labels .label-chip`)].map((e) => Math.round(e.getBoundingClientRect().top));
    return new Set(tops).size;
  }, c.id);
const width = (c) => page.evaluate((id) => document.querySelector(`[data-card-id="${id}"]`).getBoundingClientRect().width, c.id);
const zoom = await page.evaluate(() => {
  const el = document.querySelector('.card');
  return el.getBoundingClientRect().width / el.offsetWidth;
});

for (const [c, name] of [[post, 'picture board'], [plain, 'plain board'], [note, 'note'], [image, 'image']]) {
  const r = await rows(c);
  check(r <= 2, `a ${name} with 9 labels shows them in at most 2 rows`, r);
}
check((await width(post)) / zoom > 140, 'the picture board card grew wider than its 140 px', (await width(post)) / zoom);
check(Math.abs((await width(few)) / zoom - 140) < 1, 'a board with 2 labels keeps its width', (await width(few)) / zoom);
check(Math.abs((await width(noteTwo)) / zoom - 240) < 1, 'a note with 2 labels keeps its width', (await width(noteTwo)) / zoom);
check(Math.abs((await width(image)) / zoom - 240) < 1, 'a picture card never grows for its labels', (await width(image)) / zoom);
const more = await page.locator(`[data-card-id="${image.id}"] .label-more`);
check((await more.count()) === 1 && /^\+\d+$/.test((await more.textContent()).trim()), 'labels that don\'t fit show as a "+N" chip');
const shownN = await page.locator(`[data-card-id="${image.id}"] .label-chip.tag-chip`).count();
const restN = Number((await more.textContent()).trim().slice(1));
check(shownN + restN === many.length && (await more.getAttribute('title')).split(', ').length === restN, 'the "+N" chip counts and lists the hidden labels', `${shownN}+${restN}`);

// Space under the chips and between their rows.
const gaps = await page.evaluate((id) => {
  const card = document.querySelector(`[data-card-id="${id}"]`).getBoundingClientRect();
  const chips = [...document.querySelectorAll(`[data-card-id="${id}"] .card-labels .label-chip`)].map((e) => e.getBoundingClientRect());
  const bottom = Math.max(...chips.map((r) => r.bottom));
  const tops = [...new Set(chips.map((r) => Math.round(r.top)))].sort((a, b) => a - b);
  const firstRowBottom = Math.max(...chips.filter((r) => Math.round(r.top) === tops[0]).map((r) => r.bottom));
  return { below: card.bottom - bottom, between: tops[1] != null ? tops[1] - firstRowBottom : null, left: Math.min(...chips.map((r) => r.left)) - card.left };
}, post.id);
check(gaps.below / zoom >= 8, 'the picture board keeps space under its chips', gaps.below / zoom);
check(gaps.between == null || gaps.between / zoom >= 3, 'wrapped chip rows have a gap between them', gaps.between);
check(gaps.left / zoom >= 8, 'chips on a picture board are not flush with its edge', gaps.left / zoom);

// The selection frame follows the wider card.
await page.locator(`[data-card-id="${post.id}"] .board-title`).click({ position: { x: 5, y: 5 } }).catch(() => {});
await page.mouse.click(5, 5);
await page.locator(`[data-card-id="${post.id}"]`).click({ position: { x: 20, y: 20 } });
await sleep(300);
const frame = await page.locator(`[data-handle-for="${post.id}"]`).boundingBox().catch(() => null);
const cardBox = await page.locator(`[data-card-id="${post.id}"]`).boundingBox();
check(frame && Math.abs(frame.width - cardBox.width) < 4, 'the selection frame matches the wider card', frame && `${frame.width} vs ${cardBox.width}`);
await page.mouse.click(5, 880);
await sleep(200);

if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/labels.png`, clip: { x: 0, y: 0, width: 1440, height: 900 } });
// File cards: the chips cover neither the file's text nor its "Read here" button nor its big extension,
// none is cut off, and the card stays the size it has without labels (what doesn't fit goes behind "+N").
// On a card of the usual width, a narrow one, and in a column.
const files = [
  await upload('care.txt', Buffer.from('Rinse the brush.\nDry it flat.'), 'text/plain'),
  await upload('long.txt', Buffer.from('Thin the paint, two coats.\n'.repeat(80)), 'text/plain'),
  await upload('guide.pdf', makePdf(1), 'application/pdf'),
  await upload('wide.pdf', makePdf(1, 380), 'application/pdf'), // landscape
  await upload('slide.pdf', makePdf(1, 344), 'application/pdf'), // 16:9
  await upload('banner.pdf', makePdf(1, 122), 'application/pdf'),
  await upload('parts.zip', Buffer.from('PK'), 'application/zip'),
];
const TILE = [5 / 4, 5 / 4, 792 / 612, 380 / 612, 344 / 612, 122 / 612, 3 / 4]; // each file's height for its width
const MIN_PAGE = 40; // a page is never lower than this (styles.css, .img-wrap)
const NARROW = 120;
const boardOf = async (title, cards) => {
  const id = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title, x: 40, y: 1100 }] })).cards[0].data.boardId;
  return { id, cards: (await api('POST', `/api/boards/${id}/cards`, { cards })).cards };
};
const fileCard = (f, i, w, labels) => ({ type: 'file', x: 40 + i * 260, y: 40, w, data: { fileId: f.id, labels } });
const fileBoards = [
  { kind: 'usual width', ...(await boardOf('Files', files.map((f, i) => fileCard(f, i, 220, many)))) },
  { kind: 'narrow', ...(await boardOf('Narrow files', files.map((f, i) => fileCard(f, i, NARROW, many)))) },
  { kind: 'narrow, two labels', ...(await boardOf('Narrow files, two labels', files.map((f, i) => fileCard(f, i, NARROW, two)))) },
];
const twelve = [...many, 'metal', 'varnish', 'skin'];
fileBoards.push({ kind: '170 px, twelve labels', ...(await boardOf('Files, twelve labels', files.map((f, i) => fileCard(f, i, 170, twelve)))) });
for (const [kind, w] of [['in a column', 260], ['in a narrow column', NARROW]]) {
  const colBoard = await boardOf(`Files ${kind}`, [{ type: 'column', x: 40, y: 40, w, data: { title: 'Files' } }]);
  fileBoards.push({
    kind,
    id: colBoard.id,
    cards: (await api('POST', `/api/boards/${colBoard.id}/cards`, { cards: files.map((f, i) => ({ ...fileCard(f, 0, 240, many), column_id: colBoard.cards[0].id, sort: i + 1 })) })).cards,
  });
}
// Tall or wide enough that every card is on the screen, as only those are drawn.
for (const [size, viewport, extra] of [['desktop', { width: 2100, height: 3000 }, {}], ['phone', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }]]) {
  const { page: p, context } = await login(browser, viewport, extra);
  p.on('pageerror', (e) => errors.push(`${size}: ${e.message}`));
  for (const fb of fileBoards) {
    await p.goto(`${BASE}/#/b/${fb.id}`);
    for (const [i, c] of fb.cards.entries()) {
      const card = p.locator(`[data-card-id="${c.id}"]`);
      if (size === 'phone' && i > 0) {
        // The other cards may be off a phone's screen: go to each by its own address.
        await p.goto(`${BASE}/#/b/${fb.id}?focus=${c.id}`);
      }
      const name = `${size}, ${fb.kind}, ${files[i].name}:`;
      if (/pdf$/.test(files[i].name)) {
        await card.locator('.file-page img[data-img="loaded"]').waitFor({ timeout: 20000 }).catch(() => {});
        const btn = card.locator('.file-labels-btn');
        const at = await btn.boundingBox().catch(() => null);
        const readAt = await card.locator('.file-read').boundingBox().catch(() => null);
        check(at && !(await card.locator('.card-labels').count()) && (await btn.textContent()).trim() === String(c.data.labels.length), `${name} the labels start hidden, the button counts them`);
        check(at && readAt && at.x + at.width <= readAt.x + 0.5, `${name} the labels button and "Read here" are side by side`, JSON.stringify([at, readAt]));
        await (size === 'phone' ? btn.tap() : btn.click());
      }
      const shown = await card.locator('.card-labels .label-chip').first().waitFor({ timeout: 8000 }).then(() => true, () => false);
      if (!shown) {
        check(false, `${name} the card is on the screen`);
        continue;
      }
      if (i < 2) await card.locator('.text-preview .txt-body').waitFor({ timeout: 15000 });
      if (/pdf$/.test(files[i].name)) await card.locator('.file-page img[data-img="loaded"]').waitFor({ timeout: 20000 });
      await sleep(150);
      const r = await card.evaluate((el) => {
        const z = el.getBoundingClientRect().width / el.offsetWidth;
        const box = (e) => e && e.getBoundingClientRect();
        const hit = (a, b) => !!a && !!b && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
        const chips = [...el.querySelectorAll('.card-labels .label-chip')].map(box);
        const tile = box(el.querySelector('.file-tile, .file-page'));
        const over = (sel) => chips.some((b) => hit(b, box(el.querySelector(sel))));
        return {
          text: over('.text-preview'), read: over('.file-read') || over('.file-labels-btn'), ext: over('.file-ext'),
          inside: chips.every((b) => b.top >= tile.top - 0.5 && b.bottom <= tile.bottom + 0.5 && b.left >= tile.left - 0.5 && b.right <= tile.right + 0.5),
          textHeight: box(el.querySelector('.text-preview'))?.height / z,
          ratio: tile.height / tile.width,
          width: tile.width / z,
          out: tile.right - box(el).right,
          shown: el.querySelectorAll('.card-labels .tag-chip').length,
          more: Number(el.querySelector('.label-more')?.textContent.trim().slice(1) || 0),
          total: Number(el.querySelector('.file-labels-btn')?.textContent.trim() || 0),
        };
      });
      check(!r.text && !r.read && !r.ext && r.inside && r.out <= 0.5, `${name} the labels cover nothing and none is cut off`, JSON.stringify(r));
      const ratio = /pdf$/.test(files[i].name) ? Math.max(TILE[i], MIN_PAGE / r.width) : TILE[i];
      check(Math.abs(r.ratio - ratio) < 0.02, `${name} the labels don't change its size`, `${r.ratio} vs ${ratio}`);
      const all = c.data.labels.length;
      check(r.shown >= 1 && (r.shown + r.more === all || (!r.more && r.total === all)), `${name} a name shows, and the rest are counted`, JSON.stringify(r));
      if (i < 2) check(r.textHeight >= 45, `${name} the text keeps its room`, r.textHeight);
    }
    if (process.env.SHOT_DIR) await p.screenshot({ path: `${process.env.SHOT_DIR}/labels-${size}-${fb.kind.replace(/\W+/g, '-')}.png` });
    if (fb.kind === 'usual width') {
      // (Not on the phone: it got here by ?focus=, which selects the card.)
      if (size === 'desktop') check((await p.locator('.sel-frame').count()) === 0, 'the labels button doesn\'t select its card');
      const pdfCard = p.locator(`[data-card-id="${fb.cards[2].id}"]`);
      await p.goto(`${BASE}/#/b/${fb.id}?focus=${fb.cards[2].id}`);
      await pdfCard.locator('.card-labels').waitFor({ timeout: 8000 }).catch(() => {});
      check((await pdfCard.locator('.card-labels').count()) === 1, `${size}: shown labels stay while you are on the board`);
      const press = async (l) => (size === 'phone' ? l.tap() : l.click());
      await press(pdfCard.locator('.file-labels-btn'));
      check((await pdfCard.locator('.card-labels').count()) === 0, `${size}: a second press hides them`);
      await press(pdfCard.locator('.file-labels-btn'));
      check((await pdfCard.locator('.card-labels').count()) === 1, `${size}: and a third shows them`);
      await p.evaluate(() => (location.hash = '#/b/root'));
      await p.locator('.card-board').first().waitFor({ timeout: 8000 });
      await p.evaluate((h) => (location.hash = h), `#/b/${fb.id}?focus=${fb.cards[2].id}`);
      await pdfCard.locator('.file-labels-btn').waitFor({ timeout: 8000 });
      check((await pdfCard.locator('.card-labels').count()) === 0, `${size}: leaving the board and coming back hides them`);
    }
  }
  await context.close();
}
// A PDF whose labels show, moved to another board: they are hidden when that board opens.
{
  const from = await boardOf('Move from', [fileCard(files[2], 0, 220, many)]);
  const to = await boardOf('Move to', []);
  const { page: p, context } = await login(browser);
  await p.goto(`${BASE}/#/b/${from.id}`);
  const card = p.locator(`[data-card-id="${from.cards[0].id}"]`);
  await card.locator('.file-labels-btn').click();
  check((await card.locator('.card-labels').count()) === 1, 'the labels show before the move');
  await api('PATCH', '/api/cards', { cards: [{ id: from.cards[0].id, board_id: to.id }] });
  await card.waitFor({ state: 'detached', timeout: 8000 });
  await p.evaluate((id) => (location.hash = `#/b/${id}`), to.id);
  await card.locator('.file-labels-btn').waitFor({ timeout: 8000 });
  check((await card.locator('.card-labels').count()) === 0, 'a PDF moved to another board starts with its labels hidden there');
  await context.close();
}
check(errors.length === 0, 'no page errors', errors.join('; '));
await browser.close();
done();
