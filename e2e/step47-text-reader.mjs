// Markdown and text files: the card shows a rendered preview of the beginning, the menus say Read, and
// Read opens a full-screen reader (lazy-loaded parser and highlighter) with tables, task lists and
// coloured code; on a phone too. A hostile file does nothing (no script, no handler, no javascript:
// link, no frame, no request to another site). A .txt is wrapped plain text; a file over 2 MB shows a
// message and Download. Needs a server on ZB_URL.
import { api, BASE, check, done, guideMd, launch, login, sleep, solidPng, upload } from './lib.mjs';

const SHOTS = process.env.SHOT_DIR || '.';
await api('GET', '/api/me');
const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'Guides', x: 40, y: 40 }] })).cards[0].data.boardId;
const swatch = await upload('grey.png', 'image/png', solidPng(320, 120, [110, 116, 124]));
const guide = await upload('Knight guide.md', 'text/markdown', guideMd(`${BASE}/files/${swatch.id}/thumb`));
const hostile = await upload('hostile.md', 'text/markdown', [
  '# Looks harmless',
  '<script>window.__pwned = 1; fetch("http://attacker.test/script")</script>',
  '<img src="x" onerror="window.__pwned = 2; fetch(\'http://attacker.test/img\')">',
  '<img src="javascript:alert(1)">',
  '[click me](javascript:alert(3))',
  '<a href="javascript:alert(4)">raw link</a> <a href="https://example.com/" onclick="alert(5)">ok link</a>',
  '<iframe src="http://attacker.test/frame"></iframe>',
  '<svg><script>alert(6)</script><circle onload="alert(7)" r="5"/></svg>',
  '<div style="position:fixed;inset:0;background:red" class="pdf-reader scrolls" data-card-id="x" id="root">overlay</div>',
  '<form action="http://attacker.test/form"><input name="a" value="b"><button>Send</button></form>',
  '<object data="http://attacker.test/obj"></object><embed src="http://attacker.test/embed">',
  '<details open><summary onclick="alert(8)">More</summary>Hidden text</details>',
  '',
  '- [ ] a task <input type="text" value="typed">',
].join('\n'));
const txt = await upload('Brush care.txt', 'text/plain', 'Brush care\n\nRinse the brush after every colour.\n    Keep the tip pointed.\n' + 'A long line that has to wrap: '.repeat(20) + '\n\nDry it flat.');
const big = await upload('Huge log.md', 'text/markdown', '# Paint log\n\n' + '- Mixed two drops of grey with one of water, then waited.\n'.repeat(45000));
check(big.size > 2 * 1024 * 1024, 'the big file is over 2 MB', big.size);
const cards = (
  await api('POST', `/api/boards/${board}/cards`, {
    cards: [
      { type: 'file', x: 60, y: 60, w: 260, data: { fileId: guide.id } },
      { type: 'file', x: 360, y: 60, w: 240, data: { fileId: hostile.id } },
      { type: 'file', x: 640, y: 60, w: 240, data: { fileId: txt.id } },
      { type: 'file', x: 920, y: 60, w: 240, data: { fileId: big.id } },
    ],
  })
).cards;
const [gCard, hCard, tCard, bCard] = cards;

const browser = await launch();
const { page, context } = await login(browser, { width: 1280, height: 860 });
const errors = [];
const dialogs = [];
const requests = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => {
  dialogs.push(d.message());
  d.dismiss().catch(() => {});
});
page.on('request', (r) => requests.push(r.url()));
await context.route(/attacker\.test/, (r) => r.abort());

// 0. The parser isn't part of the app's first download.
await page.waitForSelector('.canvas');
await sleep(400);
check(!requests.some((u) => /\/markdown-[\w-]+\.js/.test(u)), 'the Markdown parser is not downloaded before a text file is shown');

// 1. The card shows a rendered preview of the beginning.
await page.goto(`${BASE}/#/b/${board}`);
const card = (c) => page.locator(`[data-card-id="${c.id}"]`);
await card(gCard).locator('.text-preview h1').waitFor({ timeout: 15000 });
check((await card(gCard).locator('.text-preview h1').innerText()) === 'Painting a 28 mm knight', 'the md card shows its heading, rendered');
check((await card(gCard).locator('.text-preview table').count()) === 1, 'and the table below it');
check(!(await card(gCard).locator('.file-ext').count()), 'instead of only a type tile');
check(/MD · /.test(await card(gCard).locator('.file-facts').innerText()), 'the strip still says MD and the size', await card(gCard).locator('.file-facts').innerText());
check(requests.some((u) => /\/markdown-[\w-]+\.js/.test(u)), 'the parser loads once a text file is shown');
const preview = requests.filter((u) => u.includes(`/files/${big.id}`));
check(preview.length >= 1, 'the big file still shows its beginning');
await card(bCard).locator('.text-preview h1').waitFor({ timeout: 15000 });
await page.screenshot({ path: `${SHOTS}/step47-cards.png` });

// 2. The menus say Read (and keep Download).
await card(gCard).click({ button: 'right' });
const menu = page.locator('.ctx-menu');
check(await menu.getByRole('menuitem', { name: /^Read(?! here)/ }).isVisible(), 'the context menu says Read');
check(await menu.getByRole('menuitem', { name: 'Read here' }).isVisible(), 'and Read here');
check(await menu.getByRole('menuitem', { name: 'Download' }).isVisible(), 'and keeps Download');
await page.keyboard.press('Escape');
await card(gCard).locator('.file-name').click();
const bar = page.locator('.toolbar.show-actions');
await bar.waitFor();
check(await bar.getByRole('button', { name: 'Read', exact: true }).isVisible(), 'the selection bar says Read');
check(!(await bar.getByRole('button', { name: 'Download', exact: true }).count()), 'not Download');
await bar.getByRole('button', { name: 'More actions' }).click();
check(await page.locator('.pop-menu').getByText('Download', { exact: true }).isVisible(), 'More still has Download');
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');

// 3. Read opens the full reader.
await card(gCard).locator('.file-name').dblclick();
const reader = page.locator('.text-reader');
await reader.locator('.text-paper h1').waitFor({ timeout: 15000 });
check((await reader.locator('.text-title').innerText()) === 'Knight guide.md', 'the reader shows the name');
check((await reader.locator('table th').count()) === 3 && (await reader.locator('table tbody tr').count()) === 4, 'a table with its header and rows');
check(/right/.test(await reader.locator('td').nth(2).evaluate((el) => getComputedStyle(el).textAlign)), 'and its column alignment');
const ticks = await reader.locator('li > input[type=checkbox]').evaluateAll((els) => els.map((e) => [e.checked, e.disabled]));
check(ticks.length === 4 && ticks.filter((t) => t[0]).length === 2 && ticks.every((t) => t[1]), 'a task list: 2 of 4 ticked, not clickable', JSON.stringify(ticks));
check((await reader.locator('pre code.language-js .hljs-keyword').count()) >= 2 && (await reader.locator('pre code.language-js .hljs-comment').count()) >= 1, 'JavaScript code in colour');
const kw = await reader.locator('pre code .hljs-keyword').first().evaluate((e) => getComputedStyle(e).color);
check(kw !== (await reader.locator('pre code').first().evaluate((e) => getComputedStyle(e).color)), 'keywords coloured differently from the text', kw);
check((await reader.locator('pre code.language-yaml .hljs-attr').count()) >= 1, 'YAML too');
check((await reader.locator('blockquote').count()) === 1 && (await reader.locator('hr').count()) === 1, 'a quote and a rule');
const link = reader.locator('a', { hasText: 'thinning paint' });
check((await link.getAttribute('target')) === '_blank' && /noopener/.test(await link.getAttribute('rel')), 'links open in a new tab, without the opener');
await reader.locator('img').waitFor();
await page.waitForFunction(() => document.querySelector('.text-reader img')?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => {});
check((await reader.locator('img').evaluate((i) => i.naturalWidth)) > 0 && (await reader.locator('img').getAttribute('referrerpolicy')) === 'no-referrer', 'a picture by URL shows, without a referrer');
const font = await reader.locator('.text-paper p').first().evaluate((e) => getComputedStyle(e).fontFamily);
check(!/mono/i.test(font), 'the text is in the reading font', font);
await page.screenshot({ path: `${SHOTS}/step47-reader-desktop.png` });
await page.keyboard.press('Escape');
await sleep(200);
check(!(await reader.count()), 'Escape closes it');
check((await card(gCard).count()) === 1, 'back on the board');

// 4. The hostile file does nothing.
await card(hCard).locator('.text-preview h1').waitFor({ timeout: 10000 });
await card(hCard).locator('.file-name').dblclick();
await reader.locator('.text-paper h1').waitFor({ timeout: 10000 });
await sleep(800);
const paper = reader.locator('.text-paper');
const found = await paper.evaluate((el) => ({
  scripts: el.querySelectorAll('script').length,
  frames: el.querySelectorAll('iframe, object, embed, form, svg, button, style').length,
  handlers: [...el.querySelectorAll('*')].filter((n) => [...n.attributes].some((a) => /^on/i.test(a.name))).length,
  jsLinks: [...el.querySelectorAll('[href], [src]')].filter((n) => /^\s*javascript:/i.test(n.getAttribute('href') || n.getAttribute('src') || '')).length,
  styled: el.querySelectorAll('[style], [id], [data-card-id], .pdf-reader, .scrolls').length,
  textInputs: el.querySelectorAll('input:not([type=checkbox])').length,
  pwned: window.__pwned,
}));
check(found.scripts === 0, 'no script element', JSON.stringify(found));
check(found.frames === 0, 'no frame, object, form, SVG or style');
check(found.handlers === 0, 'no event handler attributes');
check(found.jsLinks === 0, 'no javascript: links or pictures');
check(found.styled === 0, 'no inline styles, ids or ZBoard classes and data attributes');
check(found.textInputs === 0, 'no text boxes');
check(found.pwned === undefined, 'nothing ran');
await paper.getByText('click me').click();
await paper.getByText('raw link').click();
await sleep(500);
check(!dialogs.length, 'no dialog opened, even when clicking the links', dialogs.join(' | '));
check(!requests.some((u) => /attacker\.test/.test(u)), 'no request to another site', requests.filter((u) => /attacker/.test(u)).join(' '));
check((await page.locator('.text-reader').count()) === 1 && (await page.locator('.text-reader').boundingBox()).width === 1280, 'the reader is still there, unharmed');
check((await paper.locator('a[href="https://example.com/"]').count()) === 1, 'the ordinary link is kept');
await page.keyboard.press('Escape');

// 5. A .txt file: plain readable text, wrapped.
await card(tCard).locator('.text-preview .txt-body').waitFor({ timeout: 10000 });
await card(tCard).click({ button: 'right' });
await page.locator('.ctx-menu').getByRole('menuitem', { name: /^Read(?! here)/ }).click();
const body = reader.locator('.txt-body');
await body.waitFor({ timeout: 10000 });
check((await body.innerText()).startsWith('Brush care\n\nRinse the brush'), 'the text as written, line breaks kept');
check(await body.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && !/mono/i.test(getComputedStyle(e).fontFamily)), 'long lines wrap, in the reading font');
await page.keyboard.press('Escape');

// 6. Too big: a message and Download.
await card(bCard).locator('.file-name').dblclick();
const msg = reader.locator('.text-msg');
await msg.waitFor({ timeout: 10000 });
check(/too big/i.test(await msg.innerText()), 'a file over 2 MB says it is too big', await msg.innerText());
check((await msg.locator('a', { hasText: 'Download' }).getAttribute('href')) === `/files/${big.id}?original=1`, 'and offers Download');
check(!(await reader.locator('.text-paper').count()), 'without drawing it');
await page.keyboard.press('Escape');

// 7. On a phone.
const phone = await login(browser, { width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
phone.page.on('pageerror', (e) => errors.push(e.message));
await phone.page.goto(`${BASE}/#/b/${board}`);
await phone.page.locator(`[data-card-id="${gCard.id}"] .text-preview h1`).waitFor({ timeout: 15000 });
await phone.page.evaluate((id) => document.querySelector(`[data-card-id="${id}"]`).scrollIntoView(), gCard.id);
await phone.page.locator(`[data-card-id="${gCard.id}"] .file-name`).tap();
await phone.page.locator('.toolbar.show-actions, .action-bar, .item-actions').first().waitFor({ timeout: 5000 }).catch(() => {});
await phone.page.getByRole('button', { name: 'Read', exact: true }).first().tap();
const pr = phone.page.locator('.text-reader');
await pr.locator('.text-paper table').waitFor({ timeout: 15000 });
const fit = await phone.page.evaluate(() => ({ doc: document.documentElement.scrollWidth, paper: document.querySelector('.text-paper').getBoundingClientRect().width, scroll: document.querySelector('.text-scroll').scrollWidth <= document.querySelector('.text-scroll').clientWidth + 1 }));
check(fit.doc <= 390 && fit.paper <= 390 && fit.scroll, 'on a phone the page fits the screen (wide tables and code scroll on their own)', JSON.stringify(fit));
check((await pr.locator('.text-paper').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))) >= 16, 'at a readable size');
await pr.locator('pre').first().scrollIntoViewIfNeeded();
await phone.page.locator('.text-scroll').evaluate((e) => (e.scrollTop = 0));
await phone.page.screenshot({ path: `${SHOTS}/step47-reader-phone.png` });
await phone.context.close();

check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
