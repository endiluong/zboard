// How it works: a browser that is new to a screen gets its short films once, one at a time; Menu, Help has them all.
// Needs a server on ZB_URL. SHOT_DIR=<folder> also saves pictures.
import { api, BASE, check, done, launch, login, makePdf, sleep, solidPng, upload } from './lib.mjs';

const [home] = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', x: 3000, y: 2400, title: 'How to' }] })).cards;
const board = home.data.boardId;
const png = await upload('how.png', 'image/png', solidPng(400, 300, [90, 140, 160]));
const pdf = await upload('how.pdf', 'application/pdf', makePdf(2));
const [image, file] = (
  await api('POST', `/api/boards/${board}/cards`, {
    cards: [
      { type: 'image', x: 40, y: 40, w: 260, data: { fileId: png.id } },
      { type: 'file', x: 340, y: 40, w: 240, data: { fileId: pdf.id } },
      { type: 'note', x: 40, y: 330, w: 240, data: { html: 'Words' } },
    ],
  })
).cards;

const browser = await launch({ howto: true });
const errors = [];
const start = async (viewport, extra) => {
  const { page, context } = await login(browser, viewport, extra);
  page.on('pageerror', (e) => errors.push(e.message));
  return { page, context, win: page.locator('dialog.howto'), title: () => page.locator('dialog.howto .howto-words h2').innerText() };
};
const shot = (page, name) => process.env.SHOT_DIR && page.screenshot({ path: `${process.env.SHOT_DIR}/step66-${name}.png` });
const go = (page) =>
  page.evaluate((id) => {
    localStorage.setItem(`zb:view:${id}`, JSON.stringify({ x: 90, y: 20, s: 1 }));
    location.hash = `#/b/${id}`;
  }, board);
const films = (page) => page.evaluate(() => [...document.querySelectorAll('dialog.howto img')].every((i) => i.complete && i.naturalWidth > 100));

// ---------- the first visit, with a mouse ----------
{
  const { page, win, title } = await start({ width: 1280, height: 800 }, { deviceScaleFactor: 2 });
  await win.waitFor();
  check((await title()) === 'Add a card' && (await win.innerText()).includes('1 of 6'), 'the first board opens with the first of six films');
  await sleep(500);
  check(await films(page), 'its film is there');
  await shot(page, 'first');
  const cards = async () => (await api('GET', '/api/boards/root')).cards.length;
  const before = await cards();
  await page.keyboard.press('Control+k');
  check((await page.locator('.search-panel').count()) === 0, 'the board gets no keys meanwhile');
  const seen = [await title()];
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Next' }).click();
    seen.push(await title());
  }
  check(new Set(seen).size === 6 && (await page.getByRole('button', { name: 'Next' }).count()) === 0, 'Next goes through six different ones', seen.join(', '));
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  check((await title()) === seen[4], 'Back goes to the one before');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.locator('.howto-film').click();
  check(await page.getByRole('button', { name: 'Play the film' }).isVisible(), 'a click stops the film');
  await page.getByRole('button', { name: 'Got it' }).click();
  await sleep(200);
  check((await win.count()) === 0 && (await cards()) === before, 'Got it closes it, and nothing was changed');
  await page.reload();
  await page.waitForSelector('.canvas');
  await sleep(1200);
  check((await win.count()) === 0, 'it does not come back');

  // ---------- the other screens ----------
  await go(page);
  await page.locator(`[data-card-id="${image.id}"] img`).first().dblclick();
  await win.waitFor();
  check((await title()) === 'Draw on a picture' && !(await win.innerText()).includes(' of '), 'the first picture opened shows its one film');
  await shot(page, 'picture');
  await page.keyboard.press('Escape');
  await sleep(200);
  check((await win.count()) === 0 && (await page.locator('.iv-bar').count()) === 1, 'Escape closes the window, not the picture');
  await page.getByRole('button', { name: 'Draw on image' }).last().click();
  await sleep(900);
  check((await win.count()) === 0, 'drawing on it shows nothing again');
  await page.keyboard.press('Escape');
  await page.locator('.iv-bar').getByRole('button', { name: 'Close' }).click();

  await page.locator(`[data-card-id="${file.id}"]`).dblclick({ position: { x: 100, y: 60 } });
  await win.waitFor({ timeout: 15000 });
  check((await title()) === 'Draw on a PDF', 'the first PDF shows its film');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.locator('.pdf-reader').getByRole('button', { name: 'Close' }).click();

  await page.locator(`[data-card-id="${image.id}"]`).click({ position: { x: 100, y: 60 } });
  await page.getByRole('button', { name: 'Edit image' }).click();
  await win.waitFor();
  check((await title()) === 'Crop or turn a picture', 'the first crop shows its film');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.locator('.img-edit').getByRole('button', { name: 'Cancel' }).click();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  await win.waitFor();
  check((await title()) === 'Draw on the board', 'the first drawing shows its film');
  await page.mouse.click(8, 8);
  await sleep(200);
  check((await win.count()) === 0 && (await page.locator('.draw-bar').count()) === 1, 'a click beside the window closes it, and draws nothing');
  await page.locator('.draw-bar').getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'History' }).first().click();
  await win.waitFor();
  check((await title()) === 'See what changed', 'the first look at History shows its film');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.keyboard.press('Escape');

  // ---------- Help ----------
  const help = async () => {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'How everything works' }).click();
    await win.waitFor();
  };
  await help();
  const tiles = win.locator('.howto-tiles button');
  check((await tiles.count()) === 24, 'Help has all 24', String(await tiles.count()));
  await sleep(500);
  await shot(page, 'help');
  await tiles.filter({ hasText: 'Draw an arrow' }).click();
  await sleep(500);
  check((await title()) === 'Draw an arrow' && (await films(page)), 'one of them opens with its film');
  await shot(page, 'help-film');
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  check((await tiles.count()) === 24, 'and Help goes back to the list');
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  await shot(page, 'help-dark');
  await page.keyboard.press('Escape');
  await sleep(200);
  check((await win.count()) === 0, 'Escape closes Help');
}

// ---------- on a phone ----------
for (const [name, viewport] of [['phone', { width: 360, height: 640 }], ['small phone', { width: 320, height: 568 }], ['sideways', { width: 740, height: 360 }]]) {
  const { page, context, win, title } = await start(viewport, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await win.waitFor();
  await sleep(500);
  await shot(page, name.replace(' ', '-'));
  const fits = await win.evaluate((w) => {
    const box = w.getBoundingClientRect();
    const inside = (r) => r.left >= box.left - 1 && r.top >= box.top - 1 && r.right <= box.right + 1 && r.bottom <= box.bottom + 1;
    return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && [...w.querySelectorAll('button, h2, p')].every((e) => inside(e.getBoundingClientRect()));
  });
  check(fits, `${name}: everything is on the screen`);
  const small = await win.evaluate((w) => [...w.querySelectorAll('button')].map((b) => b.getBoundingClientRect()).filter((r) => r.width < 40 || r.height < 40).length);
  check(small === 0, `${name}: the buttons are big enough for a finger`, String(small));
  await page.getByRole('button', { name: 'Next' }).tap();
  await page.getByRole('button', { name: 'Next' }).tap();
  await page.getByRole('button', { name: 'Next' }).tap();
  check((await win.innerText()).includes('tap Arrow'), `${name}: the words are for a finger`, await title());
  await page.getByRole('button', { name: 'Skip' }).tap();
  await sleep(200);
  check((await win.count()) === 0, `${name}: Skip closes it`);
  if (name === 'phone') {
    await page.getByRole('button', { name: 'Menu', exact: true }).tap();
    await page.getByRole('button', { name: 'How everything works' }).tap();
    await win.waitFor();
    await sleep(500);
    await shot(page, 'phone-help');
  }
  await context.close();
}

// ---------- somebody who may only look ----------
{
  const password = `only-looking-${Date.now()}`;
  const { key } = await api('POST', '/api/keys', { role: 'visitor', password });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(BASE + '/');
  await page.fill('input[type=password]', password);
  await page.click('button[type=submit]');
  const win = page.locator('dialog.howto');
  await win.waitFor();
  check((await win.locator('h2').innerText()) === 'Look around' && !(await win.innerText()).includes(' of '), 'a visitor sees only how to look around');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'How everything works' }).click();
  check((await win.locator('.howto-tiles button').count()) === 2, 'and in Help what a visitor can do');
  await api('DELETE', `/api/keys/${key.id}`);
}

await api('POST', '/api/cards/delete', { ids: [home.id] });
check(!errors.length, 'no errors on the pages', errors.join(' | '));
await browser.close();
done();
