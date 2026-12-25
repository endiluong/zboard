// Saving over a slow connection: what is typed while an earlier save is still on its way stays on the screen
// and reaches the server, and saves of one card arrive in the order they were made (web/src/sync.js).
import { api, BASE, center, check, done, drag, launch, login, sleep } from './lib.mjs';

const home = async () => (await api('GET', '/api/boards/root')).cards;
const cardOf = async (id) => (await home()).find((c) => c.id === id);
const until = async (ok, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) if (await ok()) return true;
  return false;
};
const browser = await launch();
const { page } = await login(browser);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

// Holds requests back: `hold(method, path)` answers how long to wait before one is sent, and before its answer
// is handed over.
let hold = () => ({});
let letGo;
await page.route('**/api/**', async (route) => {
  const req = route.request();
  if (req.url().includes('/api/events')) return route.continue(); // it never ends
  const { before = 0, after = 0, fail } = hold(req.method(), new URL(req.url()).pathname) || {};
  if (before === Infinity) return new Promise((end) => (letGo = () => route.abort().catch(() => {}).then(end))); // no answer
  await sleep(before);
  if (fail) return route.abort().catch(() => {});
  const res = await route.fetch().catch(() => null);
  if (!res) return route.abort().catch(() => {});
  const body = await res.body();
  await sleep(after);
  await route.fulfill({ response: res, body }).catch(() => {});
});
const creates = (m, p) => m === 'POST' && p.endsWith('/cards');
const nth = (n, is, wait) => {
  let i = 0;
  return (m, p) => is(m, p) && i++ === n && wait;
};
const patches = (m, p) => m === 'PATCH' && p === '/api/cards';
const box = await page.locator('.canvas').boundingBox();
const at = (x, y) => ({ x: box.x + x, y: box.y + y });
const tool = (name) => page.locator('.toolbar .tool', { hasText: name }).first();
const make = async (name, x, y) => drag(page, await center(tool(name)), at(x, y));
const away = async () => page.mouse.click(at(1150, 700).x, at(1150, 700).y);

// ---------- a new to-do list, its answer comes while the first item is typed ----------
hold = (m, p) => creates(m, p) && { after: 700 };
await make('To-do', 150, 100);
await page.keyboard.type('Groceries');
await page.keyboard.press('Enter');
await sleep(100);
await page.keyboard.type('milk and eggs', { delay: 90 }); // longer than the answer takes
check(await page.evaluate(() => document.activeElement?.classList.contains('todo-text') && document.activeElement.value === 'milk and eggs'), 'new to-do list: the cursor stays in the item, with all that was typed');
await away();
check(await until(async () => (await home()).some((c) => c.type === 'todo' && c.data.title === 'Groceries' && c.data.items?.[0]?.text === 'milk and eggs')), 'and the server has the title and the item');
await sleep(300);
check((await page.locator('.card-todo .todo-title').inputValue()) === 'Groceries' && (await page.locator('.card-todo .todo-text').inputValue().catch(() => null)) === 'milk and eggs', 'and so has the screen, once every answer is in');

// ---------- a new board named before its answer ----------
await make('Board', 500, 100);
await page.keyboard.type('Minis');
await page.keyboard.press('Enter');
const names = [];
for (let i = 0; i < 12; i++) {
  names.push(await page.locator('.card-board .board-title').innerText().catch(() => ''));
  await sleep(100);
}
check(names.every((n) => n === 'Minis'), 'new board: its name stays while the server makes it', names.join());
check(await until(async () => (await home()).some((c) => c.type === 'board' && c.child?.title === 'Minis')), 'and the server has the name');

// The name is left at the very moment the answer comes, before the page has drawn it.
hold = () => ({});
await page.evaluate(() => {
  const real = window.fetch;
  window.fetch = async (url, opts) => {
    const res = await real(url, opts);
    const steps = window.leaveAfter;
    if (steps == null || opts?.method !== 'POST' || !String(url).endsWith('/cards')) return res;
    window.leaveAfter = null;
    const json = await res.json();
    res.json = async () => {
      let turn = Promise.resolve();
      for (let i = 0; i < steps; i++) turn = turn.then(() => {});
      turn.then(() => document.activeElement.blur());
      return json;
    };
    return res;
  };
});
let unnamed = 0;
for (let steps = 0; steps < 24; steps += 2) {
  await page.evaluate((n) => (window.leaveAfter = n), steps);
  hold = (m, p) => creates(m, p) && { after: 250 };
  await make('Board', 800, 100);
  await page.keyboard.type('Quick');
  await until(async () => !(await page.locator('.board-title-input').count()), 3000);
  await sleep(150);
  const quick = (await home()).filter((c) => c.type === 'board' && c.child?.title !== 'Minis');
  unnamed += quick.some((c) => c.child?.title !== 'Quick');
  await api('POST', '/api/cards/delete', { ids: quick.map((c) => c.id) });
}
check(!unnamed, 'and is never lost, however close to its answer it is typed', `${unnamed} of 12 lost`);

// The tab is hidden for a moment right after the name is typed.
const hide = (state) => page.evaluate((s) => {
  Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);
hold = (m, p) => creates(m, p) && { after: 600 };
await away(); // nothing selected, so the toolbar has its tools
await sleep(300);
await make('Board', 800, 100);
await page.keyboard.type('Holiday');
await page.keyboard.press('Enter');
await hide('hidden');
await sleep(50);
await hide('visible');
check(await until(async () => (await home()).some((c) => c.child?.title === 'Holiday')), 'a new board keeps its name when the tab is hidden before its answer', (await home()).map((c) => c.child?.title).join());
hold = () => ({});

// ---------- two saves of one card ----------
const { cards } = await api('POST', '/api/boards/root/cards', {
  cards: [
    { type: 'todo', x: 150, y: 350, data: { title: 'Steps', items: [{ id: 'a1', text: 'one', done: false }, { id: 'a2', text: 'two', done: false }] } },
    { type: 'note', x: 500, y: 350, data: { html: 'mine' } },
  ],
});
const [todo, note] = cards;
const boxes = page.locator(`[data-card-id="${todo.id}"] input[type=checkbox]`);
await boxes.first().waitFor();
const ticks = () => boxes.evaluateAll((els) => els.map((e) => +e.checked).join(''));

hold = nth(0, patches, { before: 600 }); // the first save is held up on its way to the server
await boxes.nth(0).click();
await boxes.nth(1).click();
await sleep(1500);
check((await cardOf(todo.id)).data.items.map((i) => +i.done).join('') === '11', 'two ticks: the server ends with both, though the first was slow');
check((await ticks()) === '11', 'and so does the screen', await ticks());

hold = nth(0, patches, { after: 500 }); // the answer to the first comes when the second is made
await boxes.nth(0).click();
await boxes.nth(1).click();
const seen = new Set();
for (let i = 0; i < 25; i++) {
  seen.add(await ticks());
  await sleep(50);
}
check([...seen].join() === '00', 'two ticks taken off: an older answer never brings one back', [...seen].join());

// ---------- the other tab ----------
hold = (m, p) => patches(m, p) && { before: 700 };
await boxes.nth(0).click();
await sleep(50);
await api('PATCH', '/api/cards', { cards: [{ id: todo.id, color: 'green' }] }); // another tab, meanwhile
await page.locator(`[data-card-id="${todo.id}"].c-green`).waitFor({ timeout: 3000 }).catch(() => {});
check((await ticks()) === '10' && (await page.locator(`[data-card-id="${todo.id}"].c-green`).count()) === 1, "another tab's change shows, without taking back the tick that is being saved", await ticks());
await sleep(900);
const both = await cardOf(todo.id);
check(both.color === 'green' && both.data.items[0].done, 'and the server has both');

// ---------- deleted while a save is on its way ----------
hold = nth(0, patches, { after: 600 });
await page.mouse.click(...Object.values(await center(page.locator(`[data-card-id="${note.id}"]`))));
await page.keyboard.press('Shift+ArrowRight'); // a nudge
await page.keyboard.press('Delete');
let back = 0;
for (let i = 0; i < 20; i++) {
  back += i > 1 && (await page.locator(`[data-card-id="${note.id}"]`).count());
  await sleep(60);
}
check(!back && !(await cardOf(note.id)), 'a card deleted right after a change goes at once and stays away');
await page.keyboard.press('Control+z');
await page.locator(`[data-card-id="${note.id}"]`).waitFor({ timeout: 4000 }).catch(() => {});
await sleep(500);
check((await page.locator(`[data-card-id="${note.id}"]`).count()) === 1 && !!(await cardOf(note.id)), 'undo brings it back');

// ---------- another board is opened while a save waits for its turn ----------
const minis = (await home()).find((c) => c.child?.title === 'Minis').child.id;
const open = async (id, name = 'Minis') => {
  await page.evaluate((b) => (location.hash = `#/b/${b}`), id);
  await page.waitForFunction((n) => document.querySelector('.crumb.current')?.textContent === n, id === 'root' ? 'Home' : name);
};
await api('PATCH', '/api/cards', { cards: [{ id: todo.id, data: { items: [{ id: 'a1', text: 'one', done: false }, { id: 'a2', text: 'two', done: false }] } }] });
await until(async () => (await ticks()) === '00');
hold = nth(0, patches, { before: 1200 });
await boxes.nth(0).click();
await boxes.nth(1).click();
await open(minis);
await sleep(200);
await open('root');
await boxes.first().waitFor();
await sleep(200);
check((await ticks()) === '11', 'back on a board whose saves are still on their way: it shows them', await ticks());
await boxes.nth(0).click();
await sleep(2000);
check((await cardOf(todo.id)).data.items.map((i) => +i.done).join('') === '01' && (await ticks()) === '01', 'and a change made there now is the last word', await ticks());

// ---------- a save that never answers ----------
hold = nth(0, patches, { before: Infinity });
const title = page.locator(`[data-card-id="${todo.id}"] .todo-title`);
const hung = Date.now();
await boxes.nth(0).click();
await title.fill('After the hang');
await title.blur();
const told = await page.getByText("Can't reach the ZBoard server").waitFor({ timeout: 40_000 }).then(() => Date.now() - hung, () => 0);
check(told > 28_000, 'a save that never answers: after 30 seconds a message says so', told);
check(await until(async () => (await cardOf(todo.id)).data.title === 'After the hang'), 'and the change after it is saved');
check(await until(async () => !(await boxes.nth(0).isChecked()) && (await title.inputValue()) === 'After the hang'), 'and the screen shows what the server has');
await letGo();

// ---------- a slow answer, and a card deleted before the server has made it ----------
hold = nth(0, patches, { after: 12_000 });
await boxes.nth(0).click();
await boxes.nth(1).click();
await sleep(13_000);
check((await ticks()) === '10', 'an answer after 12 seconds does not take back what was done since', await ticks());
const saved = async () => (await cardOf(todo.id)).data.items.map((i) => +i.done).join('');
check(await until(async () => (await saved()) === '10'), 'and the server has both changes');
await boxes.nth(0).click(); // as they were
await boxes.nth(1).click();
await until(async () => (await saved()) === '01');
hold = nth(0, creates, { before: 12_000 });
const had = (await home()).length;
await make('Note', 700, 500);
await page.keyboard.type('Gone soon');
await away();
await page.locator('.card-note', { hasText: 'Gone soon' }).click();
await page.keyboard.press('Delete');
await sleep(14_000);
check((await home()).length === had && !(await page.locator('.card-note', { hasText: 'Gone soon' }).count()), 'a card deleted while the server is slow to make it stays away');
hold = () => ({});
await page.keyboard.press('Control+z');
check(await until(async () => (await home()).length === had + 1), 'undo brings that card back');
await page.keyboard.press('Control+z');
check(await until(async () => (await home()).length === had, 3000), 'and undo again takes away the making of it');

// ---------- an empty new note leaves no undo step ----------
await make('Note', 700, 500);
await page.keyboard.type('Keep me');
await away();
await until(async () => (await home()).length === had + 1);
await make('Note', 950, 500);
await page.keyboard.press('Escape');
await sleep(500);
await page.keyboard.press('Control+z');
check(await until(async () => !(await home()).some((c) => /Keep me/.test(c.data.html)), 3000), 'undo passes over a new note that was left empty');

// ...but if the server could not take it away, undo does.
await make('Note', 700, 500);
await page.keyboard.type('Keep me too');
await away();
await until(async () => (await home()).length === had + 1);
for (const wait of [0, 1500]) {
  hold = nth(0, (m, p) => p === '/api/cards/delete', { before: wait, fail: true });
  await make('Note', 950, 500);
  await page.keyboard.press('Escape');
  if (!wait) await page.getByText("Can't reach the ZBoard server").waitFor();
  await sleep(300);
  await page.keyboard.press('Control+z');
  await sleep(wait);
  await until(async () => (await home()).length === had + 1, 3000);
  check((await home()).some((c) => /Keep me too/.test(c.data.html)) && (await home()).length === had + 1, `when an empty note could not be deleted, undo takes that one away and nothing else${wait ? ', also when it comes before the failure' : ''}`);
}
hold = () => ({});
await page.keyboard.press('Control+z');
await until(async () => (await home()).length === had);

// Undo pressed while an empty note is still being deleted leaves alone what is made after it.
hold = nth(0, (m, p) => p === '/api/cards/delete', { before: 1500 });
await make('Note', 950, 500);
await page.keyboard.press('Escape');
await sleep(200);
await page.keyboard.press('Control+z');
await make('Note', 700, 500);
await page.keyboard.type('Made after undo');
await away();
await sleep(2500);
check((await home()).some((c) => /Made after undo/.test(c.data.html)) && (await home()).length === had + 1, 'undo during a slow delete does not take what is made after it');
hold = () => ({});
await page.keyboard.press('Control+z');
await until(async () => (await home()).length === had);

// ---------- a save that fails when its board is no longer on the screen ----------
const crumbs = () => page.locator('.topbar').innerText();
hold = (m, p) => (patches(m, p) ? { before: 1500, fail: true } : m === 'GET' && p === '/api/boards/root' ? { after: 1500 } : {});
await page.getByText("Can't reach the ZBoard server").waitFor({ state: 'detached' });
await boxes.nth(0).click();
await open(minis);
const names2 = await crumbs();
check(await page.getByText("Can't reach the ZBoard server").waitFor({ timeout: 5000 }).then(() => true, () => false), 'a save that fails after its board was left still says so');
await sleep(2500);
check((await crumbs()) === names2 && /Minis/.test(names2), 'and the top bar keeps the board that is open', `${names2} | ${await crumbs()}`);

// ---------- a board gets a new name in the top bar, and is loaded before that is answered ----------
hold = (m, p) => m === 'PATCH' && p === `/api/boards/${minis}` && { before: 2500 };
await page.locator('.crumb.current').dblclick();
await page.fill('.crumb-input', 'Painted minis');
await page.keyboard.press('Enter');
await page.goto(`${BASE}/#/b/root`);
await boxes.first().waitFor();
await sleep(400);
const onCard = await page.locator('.card-board .board-title').allInnerTexts();
check(onCard.includes('Painted minis'), 'its card on the board above has the new name at once', onCard.join());
await page.evaluate((b) => (location.hash = `#/b/${b}`), minis);
await sleep(1000);
const name = () => page.locator('.crumb.current').innerText();
check((await name()) === 'Painted minis', 'a load does not take back a new name from the top bar', await name());
await sleep(2500);
check((await name()) === 'Painted minis' && (await home()).some((c) => c.child?.title === 'Painted minis'), 'also once it is saved', await name());
hold = () => ({});
await page.goto(`${BASE}/#/b/root`);
await boxes.first().waitFor();
await sleep(400);

// Going back shows the kept copy of the board above first: it has the new name too.
await open(minis, 'Painted minis');
await sleep(500);
await page.locator('.crumb.current').dblclick();
await page.fill('.crumb-input', 'Shelf');
await page.keyboard.press('Enter');
await until(async () => (await home()).some((c) => c.child?.title === 'Shelf'));
await sleep(200);
hold = (m, p) => m === 'GET' && p === '/api/boards/root' && { after: 2000 };
await open('root');
await boxes.first().waitFor();
const kept = await page.locator('.card-board .board-title').allInnerTexts();
check(kept.includes('Shelf') && !kept.includes('Painted minis'), 'a board renamed and left: its card never shows the old name', kept.join());
await sleep(2200);
hold = (m, p) => m === 'GET' && p === `/api/boards/${minis}` && { after: 1500 };
await page.evaluate((b) => (location.hash = `#/b/${b}`), minis);
const crumbsSeen = new Set();
for (let i = 0; i < 20; i++, await sleep(100)) crumbsSeen.add(await page.locator('.crumb.current').innerText().catch(() => ''));
check(crumbsSeen.has('Shelf') && !crumbsSeen.has('Painted minis'), 'and opened again, its own name is the new one from the start', [...crumbsSeen].join());
hold = () => ({});
await open('root');
await boxes.first().waitFor();
await sleep(300);

// The same for a name given on the card.
await page.locator('.card-board .board-title', { hasText: 'Shelf' }).dblclick();
await page.locator('.board-title-input').fill('Cupboard');
await page.keyboard.press('Enter');
await until(async () => (await home()).some((c) => c.child?.title === 'Cupboard'));
await sleep(200);
hold = (m, p) => m === 'GET' && p === `/api/boards/${minis}` && { after: 1500 };
await page.evaluate((b) => (location.hash = `#/b/${b}`), minis);
crumbsSeen.clear();
for (let i = 0; i < 20; i++, await sleep(100)) crumbsSeen.add(await page.locator('.crumb.current').innerText().catch(() => ''));
check(crumbsSeen.has('Cupboard') && !crumbsSeen.has('Shelf'), 'also a name given on its card', [...crumbsSeen].join());
hold = () => ({});
await open('root');
await boxes.first().waitFor();
await sleep(300);

// ---------- the page is reloaded with a save still waiting for its turn ----------
// Slowed down by the browser itself: a request held back above would end with the page.
await page.unrouteAll({ behavior: 'wait' });
const net = await page.context().newCDPSession(page);
await net.send('Network.emulateNetworkConditions', { offline: false, latency: 600, downloadThroughput: -1, uploadThroughput: -1 });
await boxes.nth(0).click();
await sleep(150);
await boxes.nth(1).click();
await sleep(50);
await page.reload();
check(await until(async () => (await cardOf(todo.id)).data.items.map((i) => +i.done).join('') === '10'), 'a page that is reloaded still sends what was waiting');

await boxes.first().waitFor();
await boxes.nth(0).click(); // 00
await sleep(150);
await boxes.nth(1).click(); // 01
await open(minis, 'Cupboard');
await page.reload();
check(await until(async () => (await cardOf(todo.id)).data.items.map((i) => +i.done).join('') === '01'), 'also when another board was opened in between');

check(!errors.length, 'no page errors', errors.join(' | '));
await browser.close();
done();
