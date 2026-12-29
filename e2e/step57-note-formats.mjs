// The format bar over a note that is being typed in: every button works with a mouse and with a finger, after old
// text is deleted and new text is typed and made bold; and heading and bullets keep the cursor and undo each other.
import { api, check, done, launch, login, sleep } from './lib.mjs';

const browser = await launch();
const SHOTS = process.env.SHOT_DIR;
const HTML = '<div><b>Base coat</b></div><div><br></div><div>Step 1: prime black</div><div>Step 2: purple all over</div>';
const NOTE = '.card-note .note-body';

async function openNote(options) {
  const { cards } = await api('GET', '/api/boards/root');
  if (cards.length) await api('POST', '/api/cards/delete', { ids: cards.map((c) => c.id) });
  const made = await api('POST', '/api/boards/root/cards', { cards: [{ type: 'note', x: 40, y: 240, w: 320, data: { html: HTML } }] });
  const id = made.cards[0].id;
  const { context, page } = await login(browser, options?.viewport, options?.extra);
  const body = page.locator(`[data-card-id="${id}"] .note-body`);
  await body.waitFor();
  return { context, page, body, id };
}
const savedHtml = async (id) => (await api('GET', '/api/boards/root')).cards.find((c) => c.id === id).data.html;
const press = (page, name) => page.locator('.format-bar').getByRole('button', { name, exact: true }).click();
const htmlOf = (body) => body.evaluate((el) => el.innerHTML);

// --- mouse: delete the old title, type a new one, bold, then every other format ---
{
  const { context, page, body, id } = await openNote();
  await body.dblclick();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('New line');
  await page.keyboard.press('Shift+Home');
  const wants = [
    ['Bold', 'b'],
    ['Italic', 'i'],
    ['Underline', 'u'],
    ['Strikethrough', 'strike'],
    ['Heading', 'h3'],
  ];
  for (const [name, tag] of wants) {
    await press(page, name);
    const has = await body.locator(tag, { hasText: 'New line' }).count();
    check(has === 1, `${name} works on the new text`, await htmlOf(body));
  }
  check((await page.evaluate(() => String(getSelection()))) === 'New line', 'the text stays selected through all of them');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/formats.png` });
  await press(page, 'Bullets');
  check((await body.locator('li', { hasText: 'New line' }).count()) === 1 && (await body.locator('h3').count()) === 0, 'a heading becomes a bullet', await htmlOf(body));
  await press(page, 'Heading');
  check((await body.locator('h3', { hasText: 'New line' }).count()) === 1 && (await body.locator('li').count()) === 0, 'a bullet becomes a heading', await htmlOf(body));
  await press(page, 'Heading');
  check((await body.locator('h3').count()) === 0, 'Heading again makes it a plain line', await htmlOf(body));
  await press(page, 'Italic');
  check((await body.locator('i').count()) === 0, 'Italic again takes italic off', await htmlOf(body));
  await page.keyboard.press('Escape');
  await sleep(600);
  const html = await savedHtml(id);
  check(/<b>/.test(html) && /<u>/.test(html) && /<strike>/.test(html) && !/<i>/.test(html) && html.includes('New line'), 'the formats are saved', html);
  await context.close();
}

// --- the cursor stays where it was ---
{
  const { context, page, body } = await openNote();
  await body.dblclick();
  await press(page, 'Bullets');
  await page.keyboard.type('!');
  check((await body.locator('li').textContent()) === 'Step 2: purple all over!', 'typing goes on at the end after Bullets', await htmlOf(body));
  await page.keyboard.press('Control+a');
  await press(page, 'Bold');
  await press(page, 'Heading');
  await press(page, 'Italic');
  check((await body.locator('i').count()) > 0, 'all text: Bold, Heading, then Italic still works', await htmlOf(body));
  await context.close();
}

// --- a finger ---
{
  const { context, page, body } = await openNote({ viewport: { width: 390, height: 844 }, extra: { hasTouch: true, isMobile: true } });
  const b = await body.boundingBox();
  await page.touchscreen.tap(b.x + 60, b.y + 20);
  await page.touchscreen.tap(b.x + 60, b.y + 20);
  await page.waitForSelector(`${NOTE}[contenteditable="true"]`);
  await page.keyboard.press('Control+a');
  await page.locator('.format-bar').getByRole('button', { name: 'Italic' }).tap();
  check((await body.locator('i').count()) > 0, 'a tap on Italic works', await htmlOf(body));
  check((await page.locator(`${NOTE}[contenteditable="true"]`).count()) === 1, 'the note is still open after it');
  await context.close();
}

await browser.close();
done();
