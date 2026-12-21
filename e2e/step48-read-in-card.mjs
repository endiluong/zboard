// Reading inside the card, like a video playing in its card: "Read here" on a Markdown or PDF card opens
// a scrollable reader in the card itself, on a computer, an iPad and a phone. Scrolling it (wheel,
// finger, keys) doesn't pan the board; the board elsewhere still pans and pinches; Escape and ✕ close
// it; Full screen opens the full reader at the same page (PDF) or place (Markdown); one at a time;
// double-click still opens full screen. Needs a server on ZB_URL.
import { api, BASE, check, done, guideMd, launch, login, makePdf, sleep, upload } from './lib.mjs';

const SHOTS = process.env.SHOT_DIR || '.';
await api('GET', '/api/me');
const md = await upload('Knight guide.md', 'text/markdown', guideMd() + '\n## Notes\n\n' + 'Let each layer dry before the next one; a hair dryer on cold helps.\n\n'.repeat(30));
const pdf = await upload('Varnish guide.pdf', 'application/pdf', makePdf(3));
const boardWith = async (title, cards) => {
  const b = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title, x: 40, y: 40 }] })).cards[0].data.boardId;
  const made = (await api('POST', `/api/boards/${b}/cards`, { cards })).cards;
  return { b, made };
};
const mdBoard = await boardWith('Markdown', [{ type: 'file', x: 30, y: 30, w: 300, data: { fileId: md.id } }]);
const pdfBoard = await boardWith('PDF', [{ type: 'file', x: 30, y: 30, w: 300, data: { fileId: pdf.id } }]);
const both = await boardWith('Both', [
  { type: 'file', x: 30, y: 30, w: 300, data: { fileId: md.id } },
  { type: 'file', x: 380, y: 30, w: 300, data: { fileId: pdf.id } },
]);

const browser = await launch();
const errors = [];
const world = (page) => page.evaluate(() => document.querySelector('.world').style.transform);
const mid = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

const SIZES = [
  { name: 'desktop', viewport: { width: 1280, height: 860 }, extra: {} },
  { name: 'iPad', viewport: { width: 820, height: 1180 }, extra: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
  { name: 'phone', viewport: { width: 390, height: 844 }, extra: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
];

for (const size of SIZES) {
  const touchy = !!size.extra.hasTouch;
  const { page, context } = await login(browser, size.viewport, size.extra);
  page.on('pageerror', (e) => errors.push(`${size.name}: ${e.message}`));
  const cdp = await context.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  // A finger drawn from one point to another (one or two fingers: [[from, to], …]).
  async function swipe(paths) {
    await touch('touchStart', paths.map(([a], i) => ({ ...a, id: i })));
    for (let k = 1; k <= 12; k++) {
      await touch('touchMove', paths.map(([a, b], i) => ({ x: a.x + ((b.x - a.x) * k) / 12, y: a.y + ((b.y - a.y) * k) / 12, id: i })));
      await sleep(16);
    }
    await touch('touchEnd', []);
    await sleep(500);
  }
  const press = async (loc) => (touchy ? loc.tap() : loc.click());

  for (const kind of ['md', 'pdf']) {
    const { b, made } = kind === 'md' ? mdBoard : pdfBoard;
    const tag = `${size.name}, ${kind === 'md' ? 'Markdown' : 'PDF'}:`;
    await page.goto(`${BASE}/#/b/${b}`);
    const card = page.locator(`[data-card-id="${made[0].id}"]`);
    await card.locator('.file-read').waitFor({ timeout: 20000 });
    if (kind === 'pdf') await card.locator('.file-page img[data-img="loaded"]').waitFor({ timeout: 20000 }).catch(() => {});
    else await card.locator('.text-preview h1').waitFor({ timeout: 15000 });
    await sleep(300);
    const before = await card.boundingBox();

    // 1. Read here.
    await press(card.locator('.file-read'));
    const reader = card.locator('.card-reader-scroll');
    if (kind === 'md') await reader.locator('h1').waitFor({ timeout: 15000 });
    else await reader.locator('.pdf-page[data-page="1"] canvas').waitFor({ timeout: 20000 });
    await sleep(400);
    check(!(await page.locator('.text-reader, .pdf-reader').count()), `${tag} Read here opens the reader inside the card, not full screen`);
    const after = await card.boundingBox();
    check(Math.abs(after.height - before.height) < 4 && Math.abs(after.width - before.width) < 1, `${tag} the card keeps its size`, `${before.height} → ${after.height}`);
    if (kind === 'md') check((await reader.locator('table').count()) === 1 && (await reader.locator('.hljs-keyword').count()) > 0, `${tag} the whole file, with its table and coloured code`);
    else check(/Page 1 of 3/.test(await card.locator('.file-facts').innerText()), `${tag} the strip counts pages`, await card.locator('.file-facts').innerText());
    if (size.name === 'iPad') await page.screenshot({ path: `${SHOTS}/step48-ipad-${kind}.png` });

    // 2. Scrolling inside doesn't pan the board.
    const w0 = await world(page);
    const r = mid(await reader.boundingBox());
    if (touchy) await swipe([[{ x: r.x, y: r.y + 80 }, { x: r.x, y: r.y - 120 }]]);
    else {
      await page.mouse.move(r.x, r.y);
      await page.mouse.wheel(0, 300);
      await sleep(400);
    }
    const top1 = await reader.evaluate((e) => e.scrollTop);
    check(top1 > 50, `${tag} ${touchy ? 'a finger' : 'the wheel'} scrolls the reader`, top1);
    check((await world(page)) === w0, `${tag} and the board doesn't move`, `${w0} → ${await world(page)}`);
    check((await card.boundingBox()).y === after.y, `${tag} nor the card`);
    if (!touchy) {
      await reader.click({ position: { x: 20, y: 20 } });
      await page.keyboard.press('PageDown');
      await sleep(300);
      check((await reader.evaluate((e) => e.scrollTop)) > top1 && (await world(page)) === w0, `${tag} Page Down scrolls it too, not the board`);
      // Dragging inside selects text; it doesn't move the card.
      await page.mouse.move(r.x - 60, r.y);
      await page.mouse.down();
      await page.mouse.move(r.x + 60, r.y + 20, { steps: 6 });
      await page.mouse.up();
      check((await card.boundingBox()).x === after.x && (await world(page)) === w0, `${tag} dragging inside the reader doesn't move the card or the board`);
    }

    // 3. Full screen from the same page or place.
    if (kind === 'pdf') {
      await reader.evaluate((e) => (e.scrollTop = e.querySelector('.pdf-page[data-page="2"]').offsetTop - 6));
      await page.waitForFunction((id) => /Page 2 of 3/.test(document.querySelector(`[data-card-id="${id}"] .file-facts`).textContent), made[0].id, { timeout: 5000 }).catch(() => {});
      check(/Page 2 of 3/.test(await card.locator('.file-facts').innerText()), `${tag} scrolled to page 2, the strip says so`);
      await press(card.getByRole('button', { name: 'Full screen' }));
      await page.waitForSelector('.pdf-reader .pdf-page[data-page="2"] canvas', { timeout: 15000 });
      await sleep(500);
      check((await page.locator('.pdf-goto').inputValue()) === '2', `${tag} Full screen opens the PDF reader at page 2`, await page.locator('.pdf-goto').inputValue());
    } else {
      await reader.evaluate((e) => {
        e.scrollTop = (e.scrollHeight - e.clientHeight) / 2;
        e.dispatchEvent(new Event('scroll'));
      });
      await sleep(200);
      await press(card.getByRole('button', { name: 'Full screen' }));
      await page.locator('.text-reader .text-paper h1').waitFor({ timeout: 10000 });
      await sleep(300);
      const at = await page.locator('.text-scroll').evaluate((e) => e.scrollTop / (e.scrollHeight - e.clientHeight));
      check(at > 0.3 && at < 0.7, `${tag} Full screen opens the reader at the same place`, at.toFixed(2));
    }
    check(!(await card.locator('.card-reader').count()), `${tag} and the card shows its picture again`);
    await page.keyboard.press('Escape');
    await sleep(300);
    check(!(await page.locator('.text-reader, .pdf-reader').count()), `${tag} Escape closes full screen`);

    // 4. Escape and ✕ close the reader in the card.
    await press(card.locator('.file-read'));
    await reader.waitFor();
    await page.keyboard.press('Escape');
    await sleep(250);
    check(!(await card.locator('.card-reader').count()) && (await card.locator('.file-read').count()) === 1, `${tag} Escape closes the reader in the card`);
    await press(card.locator('.file-read'));
    await reader.waitFor();
    await press(card.getByRole('button', { name: 'Close reader' }));
    await sleep(250);
    check(!(await card.locator('.card-reader').count()), `${tag} so does ✕`);

    // 5. The board elsewhere still pans (and pinches) with the reader open.
    await press(card.locator('.file-read'));
    await reader.waitFor();
    const cb = await card.boundingBox();
    const empty = { x: Math.min(size.viewport.width - 40, cb.x + cb.width + 30), y: Math.min(size.viewport.height - 160, cb.y + cb.height + 60) };
    const w1 = await world(page);
    if (touchy) await swipe([[empty, { x: empty.x - 30, y: empty.y - 100 }]]);
    else {
      await page.mouse.move(empty.x, empty.y);
      await page.mouse.wheel(0, 200);
      await sleep(300);
    }
    const w2 = await world(page);
    check(w2 !== w1, `${tag} the board elsewhere still pans`, `${w1} → ${w2}`);
    if (touchy) {
      const c = { x: size.viewport.width / 2, y: size.viewport.height - 220 };
      await swipe([
        [{ x: c.x - 30, y: c.y }, { x: c.x - 110, y: c.y }],
        [{ x: c.x + 30, y: c.y }, { x: c.x + 110, y: c.y }],
      ]);
      const s = Number(/scale\(([\d.]+)\)/.exec(await world(page))?.[1]);
      check(s > 1.2, `${tag} and pinches`, await world(page));
    }
    check((await card.locator('.card-reader').count()) === 1, `${tag} the reader stays open meanwhile`);
    await page.keyboard.press('Escape');

    // 6. Double-click (double-tap) on the card still opens full screen.
    if (!touchy) {
      await card.locator('.file-name').dblclick();
      await page.waitForSelector(kind === 'md' ? '.text-reader' : '.pdf-reader', { timeout: 10000 });
      check(true, `${tag} double-click still opens full screen`);
      await page.keyboard.press('Escape');
    }
  }

  // 7. One at a time.
  if (size.name === 'desktop') {
    await page.goto(`${BASE}/#/b/${both.b}`);
    const [m, p] = both.made.map((c) => page.locator(`[data-card-id="${c.id}"]`));
    await m.locator('.file-read').click();
    await m.locator('.card-reader h1').waitFor({ timeout: 10000 });
    await p.locator('.file-read').click();
    await p.locator('.card-reader').waitFor();
    check((await page.locator('.card-reader').count()) === 1 && !(await m.locator('.card-reader').count()), 'desktop: opening another closes the first (one at a time)');
  }
  await context.close();
}

check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
