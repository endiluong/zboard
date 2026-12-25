// A big board far out: only cards near the screen are drawn, nothing on the screen is missing while it moves,
// and below 20% a card that isn't in the picture of the board yet shows itself.
// Needs a server on ZB_URL started from an empty data dir. SHOT_DIR (optional) gets screenshots.
import { api, check, cutoutPng, done, launch, login, sleep, solidPng, upload } from './lib.mjs';

const COLS = 60;
const cards = Array.from({ length: 3000 }, (_, i) => ({ type: 'note', x: (i % COLS) * 280, y: Math.floor(i / COLS) * 200, w: 240, data: { html: `<b>${i}</b> note`.repeat(1 + (i % 3)) } }));
const made = [];
for (let i = 0; i < cards.length; i += 500) made.push(...(await api('POST', '/api/boards/root/cards', { cards: cards.slice(i, i + 500) })).cards);
const column = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'column', x: -400, y: 0, w: 280, data: { title: 'Column' } }] })).cards[0];
const [kid1, kid2] = (await api('POST', '/api/boards/root/cards', { cards: [1, 2].map((sort) => ({ type: 'note', column_id: column.id, sort, data: { html: `Kid ${sort}` } })) })).cards;

const browser = await launch();
const { page } = await login(browser, { width: 1180, height: 734 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const at = async (x, y, s) => {
  await sleep(500); // the last view is saved by now, so the reload doesn't save it over this one
  await page.evaluate((v) => localStorage.setItem('zb:view:root', JSON.stringify(v)), { x, y, s });
  await page.reload();
  await page.waitForSelector('.world', { state: 'attached' });
  await sleep(1500);
};
const shot = async (name) => process.env.SHOT_DIR && page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
// Cards by the seeded grid that touch the screen, those among them the page has, and how many it has in all.
const look = () =>
  page.evaluate((all) => {
    const c = document.querySelector('.canvas').getBoundingClientRect();
    const [, x, y = 0, s] = /translate\(([-\d.e]+)px(?:, ([-\d.e]+)px)?\) scale\(([-\d.e]+)\)/.exec(document.querySelector('.world').style.transform).map(Number);
    const near = all.filter((k) => k.x * s + x < c.width && (k.x + 240) * s + x > 0 && k.y * s + y < c.height && (k.y + 40) * s + y > 0);
    const has = new Set([...document.querySelectorAll('.world > .card')].map((el) => el.dataset.cardId));
    return { near: near.length, missing: near.filter((k) => !has.has(k.id)).length, drawn: has.size };
  }, made.map(({ id, x, y }) => ({ id, x, y })));
// Moves the board by the wheel, a step a frame, and looks at the page two frames after each step.
const pan = (steps, dx, dy) =>
  page.evaluate(
    async ([steps, dx, dy]) => {
      const canvas = document.querySelector('.canvas');
      const frame = () => new Promise(requestAnimationFrame);
      let hidden = 0; // the most cards that are see-through and not in the picture
      for (let i = 0; i < steps; i++) {
        canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaY: dy, bubbles: true, cancelable: true }));
        await frame();
        hidden = Math.max(hidden, [...document.querySelectorAll('.world.snap > .card:not([data-painted])')].filter((el) => getComputedStyle(el).opacity !== '1').length);
      }
      await frame();
      return hidden;
    },
    [steps, dx, dy]
  );

for (const s of [0.45, 0.22]) {
  await at(-300, -200, s);
  const still = await look();
  check(still.missing === 0 && still.drawn < still.near * 3, `at ${s * 100}% every card on the screen is there, and not many more`, JSON.stringify(still));
  await pan(40, 40, 25);
  await sleep(120); // the last ones come in over a few frames
  const moved = await look();
  check(moved.missing === 0 && moved.drawn < moved.near * 3.5, 'also right after moving', JSON.stringify(moved));
}

// A fast pan: the cards come in a few at a time, never a whole strip in one frame, and all are there right after. The same on a
// board with many arrows: an arrow doesn't bring its cards in before their turn.
for (const arrows of [0, 600]) {
  const tied = [];
  for (let k = 0; k < arrows; k++) tied.push(await api('POST', '/api/boards/root/arrows', { from_card: made[k * 2].id, to_card: made[k * 2 + 1].id }));
  await at(-300, -200, 0.22);
  const most = await page.evaluate(async () => {
    const had = new Set([...document.querySelectorAll('.world > .card')].map((el) => el.dataset.cardId));
    let max = 0;
    let came = 0;
    for (let i = 0; i < 30; i++) {
      for (let k = 0; k < 4; k++) document.querySelector('.canvas').dispatchEvent(new WheelEvent('wheel', { deltaX: 15, deltaY: 10, bubbles: true, cancelable: true }));
      await new Promise(requestAnimationFrame);
      const fresh = [...document.querySelectorAll('.world > .card')].filter((el) => !had.has(el.dataset.cardId));
      max = Math.max(max, fresh.length);
      came += fresh.length;
      for (const el of fresh) had.add(el.dataset.cardId);
    }
    return { max, came };
  });
  await sleep(400);
  const fast = await look();
  check(most.max <= 24 && most.came > 200 && fast.missing === 0, `a fast pan brings cards in a few at a time${arrows ? ', also with an arrow at each' : ''}, and all are there right after`, JSON.stringify({ ...most, ...fast }));
  for (const t of tied) await api('DELETE', `/api/arrows/${(t.arrow || t).id}`);
}

// Very hard swipes: all the cards that were drawn leave the window, and still the ones that wait keep their turn.
for (const [dx, dy] of [[500, 0], [700, 0], [600, 200]]) {
  await at(-300, -200, 0.22);
  const swipe = await page.evaluate(async ([dx, dy]) => {
    let had = new Set([...document.querySelectorAll('.world > .card')].map((el) => el.dataset.cardId));
    let max = 0;
    for (let i = 0; i < 5; i++) {
      document.querySelector('.canvas').dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaY: dy, bubbles: true, cancelable: true }));
      await new Promise(requestAnimationFrame);
      const now = new Set([...document.querySelectorAll('.world > .card')].map((el) => el.dataset.cardId));
      max = Math.max(max, [...now].filter((id) => !had.has(id)).length);
      had = now;
    }
    return max;
  }, [dx, dy]);
  await sleep(800);
  check(swipe <= 24 && (await look()).missing === 0, `a hard swipe (${dx}, ${dy} px a frame) never draws them all in one frame`, String(swipe));
}

// A very fast one brings in more than there is time for: a card that isn't there yet shows as a plain box.
await at(-300, -200, 0.22);
const rush = await page.evaluate(async (all) => {
  const c = document.querySelector('.canvas').getBoundingClientRect();
  const seen = { boxes: 0, empty: 0 };
  for (let i = 0; i < 24; i++) {
    document.querySelector('.canvas').dispatchEvent(new WheelEvent('wheel', { deltaX: 100, deltaY: 40, bubbles: true, cancelable: true }));
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame); // the transform can be a frame ahead of the cards
    const [, x, y = 0, s] = /translate\(([-\d.e]+)px(?:, ([-\d.e]+)px)?\) scale\(([-\d.e]+)\)/.exec(document.querySelector('.world').style.transform).map(Number);
    const has = new Set([...document.querySelectorAll('.world > .card')].map((el) => el.dataset.cardId));
    const boxes = new Set([...document.querySelectorAll('.card-wait')].map((el) => `${parseFloat(el.style.left)},${parseFloat(el.style.top)}`));
    seen.boxes = Math.max(seen.boxes, boxes.size);
    const on = all.filter((k) => k.x * s + x < c.width && (k.x + 240) * s + x > 0 && k.y * s + y < c.height && (k.y + 40) * s + y > 0);
    seen.empty = Math.max(seen.empty, on.filter((k) => !has.has(k.id) && !boxes.has(`${k.x},${k.y}`)).length);
  }
  return seen;
}, made.map(({ id, x, y }) => ({ id, x, y })));
await sleep(600);
const boxesLeft = await page.locator('.card-wait').count();
check(rush.boxes > 20 && rush.empty === 0 && boxesLeft === 0 && (await look()).missing === 0, 'in a very fast pan every card on the screen is there or shows as a box, and no box stays', JSON.stringify({ ...rush, boxesLeft }));

// A zoom out in small steps, as from a trackpad: no boxes, every card is there.
await at(-300, -200, 0.45);
const small = await page.evaluate(async () => {
  let boxes = 0;
  for (let i = 0; i < 30; i++) {
    document.querySelector('.canvas').dispatchEvent(new WheelEvent('wheel', { deltaY: 8, ctrlKey: true, clientX: 400, clientY: 400, bubbles: true, cancelable: true }));
    await new Promise(requestAnimationFrame);
    boxes = Math.max(boxes, document.querySelectorAll('.card-wait').length);
  }
  return boxes;
});
check(small === 0 && (await look()).missing === 0, 'zooming out in small steps draws every card at once', String(small));

// Two fingers, as on a tablet: their distance is never quite the same, and still it is a pan.
await at(-300, -200, 0.22);
const touch = await page.context().newCDPSession(page);
const fingers = (i) => [{ id: 0, x: 900 - i * 22, y: 500 - i * 8 }, { id: 1, x: 1000 - i * 22 + (i % 2) * 2, y: 500 - i * 8 }];
await page.evaluate(() => {
  const had = new Set([...document.querySelectorAll('.world > .card')].map((el) => el.dataset.cardId));
  window.two = { most: 0, came: 0, on: true };
  const count = () => {
    const fresh = [...document.querySelectorAll('.world > .card')].filter((el) => !had.has(el.dataset.cardId));
    for (const el of fresh) had.add(el.dataset.cardId);
    window.two.most = Math.max(window.two.most, fresh.length);
    window.two.came += fresh.length;
    if (window.two.on) requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
});
await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0) });
for (let i = 1; i <= 30; i++) {
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(i) });
  await sleep(20);
}
await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(600);
const two = await page.evaluate(() => ((window.two.on = false), window.two));
check(two.came > 100 && two.most <= 24 && (await look()).missing === 0, 'a pan with two fingers brings cards in a few at a time too', JSON.stringify(two));

// Two fingers that come together zoom out: every card is there while they move, or a box for it, and no box stays.
await at(-300, -200, 0.45);
const closer = (i) => [{ id: 0, x: 400 + i * 9, y: 400 }, { id: 1, x: 800 - i * 9, y: 400 }];
await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: closer(0) });
let bare = 0;
for (let i = 1; i <= 20; i++) {
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: closer(i) });
  await sleep(40);
  bare = Math.max(bare, (await look()).missing - (await page.locator('.card-wait').count()));
}
await sleep(150);
const held = { ...(await look()), boxes: await page.locator('.card-wait').count() }; // the fingers are still down
await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
check(bare <= 0 && held.near > 300 && held.missing === 0 && held.boxes === 0, 'zooming out with two fingers fills the screen', JSON.stringify({ bare, ...held }));

// The box of every kind of card is about as big as the card and has its colour. The page stops halfway to look.
const photo = (await upload('photo.png', 'image/png', solidPng(300, 200, [40, 120, 200]))).id;
const cut = (await upload('cut.png', 'image/png', cutoutPng(200, 200, [60, 140, 60]))).id;
const textFile = (await upload('notes.txt', 'text/plain', 'Some text')).id;
const words = 'A few words that go on for a while. ';
const kinds = (await api('POST', '/api/boards/root/cards', { cards: [
  { type: 'note', data: { html: words } },
  { type: 'note', color: 'yellow', data: { html: words.repeat(8) } },
  { type: 'note', color: '#334455', data: { html: `<p>${words}</p>`.repeat(5) } },
  { type: 'todo', data: { title: 'List', items: ['one', 'two', 'three', 'four'].map((text) => ({ id: text, text })) } },
  { type: 'link', data: { url: 'https://example.com/a', title: 'A page' } },
  { type: 'color', data: { hex: '#c0392b' } },
  { type: 'column', data: { title: 'Ten' } },
  { type: 'column', data: { title: 'Boards' } },
  { type: 'drawing', data: { vw: 100, vh: 100, strokes: [] } },
  { type: 'board', data: {} },
  { type: 'image', data: { fileId: photo } },
  { type: 'image', data: { fileId: cut } },
  { type: 'file', data: { fileId: textFile } },
].flatMap((c, i) => Array.from({ length: 12 }, (_, row) => ({ ...c, w: 240, x: -300000 + i * 300, y: row * 200 }))) })).cards;
for (const c of kinds.filter((k) => k.type === 'column')) await api('POST', '/api/boards/root/cards', { cards: Array.from({ length: c.data.title === 'Ten' ? 10 : 4 }, (_, i) => ({ type: c.data.title === 'Ten' ? 'note' : 'board', column_id: c.id, sort: i, data: c.data.title === 'Ten' ? { html: 'Short' } : {} })) });
// Cards on the screen from the start, so that what follows is a pan.
await api('POST', '/api/boards/root/cards', { cards: Array.from({ length: 40 }, (_, i) => ({ type: 'note', x: -304000 + (i % 10) * 300, y: Math.floor(i / 10) * 500, w: 240, data: { html: 'Start' } })) });
await at(306500 * 0.3, 0, 0.3);
const boxesOf = await page.evaluate(async (ids) => {
  const real = window.requestAnimationFrame.bind(window);
  const boxes = {};
  for (let i = 0; i < 20; i++) {
    document.querySelector('.canvas').dispatchEvent(new WheelEvent('wheel', { deltaX: 100, deltaY: 0, bubbles: true, cancelable: true }));
    await new Promise(real);
    for (const el of document.querySelectorAll('.card-wait')) boxes[`${parseFloat(el.style.left)},${parseFloat(el.style.top)}`] = { h: el.offsetHeight, bg: getComputedStyle(el).backgroundColor };
  }
  await new Promise((r) => setTimeout(r, 800));
  return { boxes, cards: ids.map((id) => document.querySelector(`[data-card-id="${id}"]`)).map((el) => el && { h: el.offsetHeight, bg: getComputedStyle(el.querySelector('.color-swatch') || el).backgroundColor }) };
}, kinds.map((c) => c.id));
const pairs = kinds.map((c, i) => ({ type: c.type, box: boxesOf.boxes[`${c.x},${c.y}`], card: boxesOf.cards[i] }));
const wrong = pairs.filter(({ type, box, card }) => box && (!card || box.h < card.h * 0.6 || box.h > card.h * 1.6 || (!['column', 'drawing', 'board', 'image'].includes(type) && box.bg !== card.bg)));
const kindsSeen = new Set(pairs.filter((p) => p.box).map((p) => p.type));
check(kindsSeen.size === 9 && !wrong.length, 'the box of each kind of card is about as big as the card, in its colour', JSON.stringify({ seen: [...kindsSeen], wrong }));

// Zooming out in one step: everything on the screen is there at once, not a few cards at a time. The page is looked
// at in every frame, from the one that shows the new zoom.
for (const [from, to] of [[1, 0.21], [0.45, 0.23], [0.3, 0.12]]) {
  await at(-300, -200, from);
  const slow = await page.evaluate(
    async ([all, ratio]) => {
      const world = document.querySelector('.world');
      const canvas = document.querySelector('.canvas');
      const c = canvas.getBoundingClientRect();
      const view = () => /translate\(([-\d.e]+)px(?:, ([-\d.e]+)px)?\) scale\(([-\d.e]+)\)/.exec(world.style.transform).map(Number);
      const s0 = view()[3];
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -Math.log(ratio) / 0.0025, ctrlKey: true, clientX: c.x + 5, clientY: c.y + 5, bubbles: true, cancelable: true }));
      const gone = [];
      for (let i = 0; i < 20; i++) {
        await new Promise(requestAnimationFrame);
        const [, x, y = 0, s] = view();
        if (s === s0) continue;
        const has = new Set([...document.querySelectorAll('.world > .card')].map((el) => el.dataset.cardId));
        gone.push(all.filter((k) => k.x * s + x < c.width && (k.x + 240) * s + x > 0 && k.y * s + y < c.height && (k.y + 40) * s + y > 0 && !has.has(k.id)).length);
      }
      return { gone, s: view()[3] };
    },
    [made.map(({ id, x, y }) => ({ id, x, y })), to / from]
  );
  // The transform can be a frame ahead of the cards.
  check(slow.s < from * 0.7 && slow.gone.length > 3 && slow.gone.slice(2).every((n) => !n), `zooming out from ${from * 100}% fills the screen at once`, JSON.stringify(slow));
}

await at(-300, -200, 0.17);
await page.waitForSelector('.world.snap', { state: 'attached' });
const inPicture = await page.locator('.world > .card[data-painted]').count();
await shot('far-still');
const hidden = await pan(12, 45, 0);
const after = await page.evaluate(() => [...document.querySelectorAll('.world > .card')].filter((el) => !el.hasAttribute('data-painted')).map((el) => getComputedStyle(el).opacity));
await shot('far-moved');
check(inPicture > 100 && (await look()).missing === 0, 'at 17% the board is one picture', String(inPicture));
check(hidden === 0 && after.length > 0 && after.every((o) => o === '1'), 'a card that came in shows itself until the picture is drawn again', JSON.stringify({ hidden, came: after.length }));
await sleep(1200);
check((await page.locator('.world > .card:not([data-painted])').count()) === 0, 'and then it is in the picture');

// A press still finds its card, also one in a column.
await at(200, 100, 0.17);
await page.waitForSelector('.world.snap', { state: 'attached' });
for (const [id, what] of [[made[62].id, 'a card'], [kid2.id, 'a card in a column']]) {
  const b = await page.locator(`[data-card-id="${id}"]`).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await sleep(200);
  const chosen = await page.evaluate(() => [...document.querySelectorAll('.sel-frame')].map((f) => f.dataset.handleFor).concat([...document.querySelectorAll('.card.in-column.selected')].map((c) => c.dataset.cardId)));
  check(chosen.join() === id, `${what} in the picture can be clicked`, chosen.join());
}
await page.keyboard.press('Escape');

// Notes are cleaned before they are shown, whether or not they look plain.
const dirty = ['<b>bold</b> &lt;i&gt;', '<b onclick="window.hit=1">b</b>', '<img src=x onerror="window.hit=1">x', '<a href="javascript:window.hit=1">a</a>', '<script>window.hit=1</script>s', '<SVG onload="window.hit=1">v', '<b/onclick=window.hit=1>w', '<!--<b>-->c'];
const unclean = (await api('POST', '/api/boards/root/cards', { cards: dirty.map((html, i) => ({ type: 'note', x: 300 * i, y: -3000, w: 240, data: { html } })) })).cards;
await at(0, 3100 * 0.45, 0.45);
const bodies = await page.evaluate((ids) => ids.map((id) => document.querySelector(`[data-card-id="${id}"] .note-body`)?.innerHTML), unclean.map((c) => c.id));
const hit = await page.evaluate(() => window.hit);
check(bodies[0] === '<b>bold</b> &lt;i&gt;' && !hit && bodies.every((b) => b != null && !/onclick|onerror|onload|javascript|<script|<svg|<img|<!--/i.test(b)), 'what is in a note is cleaned before it is shown', JSON.stringify(bodies));
await api('POST', '/api/cards/delete', { ids: unclean.map((c) => c.id) });

// A card that grows in a column moves the one below it: its place is measured again (its frame, arrows).
await api('POST', '/api/boards/root/arrows', { from_card: kid2.id, to_card: made[0].id });
await at(500, 100, 1);
const end = () => page.locator('.arrow-hit').first().getAttribute('y1').then(Number);
const y0 = await end();
await api('PATCH', '/api/cards', { cards: [{ id: kid1.id, data: { html: '<p>one</p><p>two</p><p>three</p><p>four</p>' } }] });
await sleep(700);
check((await end()) > y0 + 20, 'a card that grows in a column takes the arrow of the one below along', `${y0} ${await end()}`);

// Moved away and back: the cards were measured before, so only their coming back can redraw the picture.
await at(-300, -200, 0.17);
await page.waitForSelector('.world.snap', { state: 'attached' });
const live = () => page.locator('.world > .card:not([data-painted])').count();
for (const dx of [45, -45]) {
  await pan(20, dx, 0);
  await sleep(1200);
  check((await live()) === 0, `moved ${dx > 0 ? 'away' : 'back'}: every card is in the picture again`, String(await live()));
}

// Tall cards never drawn before, with the screen far below their top: still there.
const tall = (await api('POST', '/api/boards/root/cards', { cards: [
  { type: 'column', x: -5000, y: 0, w: 280, data: { title: 'Tall column' } },
  { type: 'note', x: -4600, y: 0, w: 240, data: { html: '<p>A line of the long note</p>'.repeat(120) } },
  { type: 'note', x: -4300, y: 0, w: 240, data: { html: 'Many words without a break. '.repeat(300) } },
  { type: 'todo', x: -4000, y: 0, w: 240, data: { title: 'Long list', items: Array.from({ length: 90 }, (_, i) => ({ id: String(i), text: `Item ${i}` })) } },
  { type: 'drawing', x: -3700, y: 0, w: 100, data: { vw: 100, vh: 3000, strokes: [] } },
] })).cards;
await api('POST', '/api/boards/root/cards', { cards: Array.from({ length: 40 }, (_, i) => ({ type: 'note', column_id: tall[0].id, sort: i, data: { html: `Kid ${i}` } })) });
for (const s of [0.9, 0.45, 0.22]) {
  await at(5100 * s, -1800 * s, s);
  const gone = await page.evaluate((all) => all.filter((c) => !document.querySelector(`[data-card-id="${c.id}"]`)).map((c) => c.data.title || c.type), tall);
  check(!gone.length, `at ${s * 100}% tall cards that start far above the screen are there`, gone.join());
}

// An arrow from a card on the screen to one off it that was never drawn, also one in a column.
const [here, off, far, box] = (await api('POST', '/api/boards/root/cards', { cards: [
  { type: 'note', x: -20000, y: 0, w: 240, data: { html: 'Here' } },
  { type: 'note', x: -21200, y: 0, w: 240, data: { html: 'Off the screen' } },
  { type: 'note', x: -60000, y: 0, w: 240, data: { html: 'Far away' } },
  { type: 'column', x: -20000, y: -9000, w: 280, data: { title: 'Up there' } },
] })).cards;
const inBox = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'note', column_id: box.id, sort: 1, data: { html: 'In it' } }] })).cards[0];
for (const [a, b] of [[here, off], [far, here], [here, inBox]]) await api('POST', '/api/boards/root/arrows', { from_card: a.id, to_card: b.id });
for (const s of [0.45, 0.22, 0.17]) {
  await at(20050 * s, 200 * s, s);
  const lines = await page.locator('.arrow').count();
  const extra = await page.locator(`.world > .card:is([data-card-id="${far.id}"], [data-card-id="${box.id}"])`).count();
  check(lines === 3 && extra === 0, `at ${s * 100}% arrows to cards off the screen are drawn, and the far cards aren't kept`, JSON.stringify({ lines, extra }));
}

// Both ends of an arrow off the screen, on either side of it.
const sides = (await api('POST', '/api/boards/root/cards', { cards: [-110000, -90000].map((x) => ({ type: 'note', x, y: 0, w: 240, data: { html: 'Side' } })) })).cards;
await api('POST', '/api/boards/root/arrows', { from_card: sides[0].id, to_card: sides[1].id });
for (const s of [0.45, 0.22]) {
  await at(100600 * s, 300 * s, s);
  const got = await page.evaluate((all) => ({ lines: document.querySelectorAll('.arrow').length, kept: all.filter((id) => document.querySelector(`[data-card-id="${id}"]`)).length }), sides.map((c) => c.id));
  check(got.lines === 1 && got.kept === 0, `at ${s * 100}% an arrow that crosses the screen is drawn, its cards aren't kept`, JSON.stringify(got));
}

// Cards seen once that grow while they are off the screen (another device, the CLI): there when the screen is on their new end.
const [grow, fill] = (await api('POST', '/api/boards/root/cards', { cards: [
  { type: 'note', x: -150000, y: 0, w: 240, data: { html: 'Short' } },
  { type: 'column', x: -149600, y: 0, w: 280, data: { title: 'Empty' } },
] })).cards;
const there = () => page.evaluate((ids) => ids.map((id) => !!document.querySelector(`[data-card-id="${id}"]`)).join(), [grow.id, fill.id]);
await at(150300 * 0.45, 200, 0.45);
const seen = await there();
await pan(30, 0, 41);
await sleep(300);
const away = await there();
await api('PATCH', '/api/cards', { cards: [{ id: grow.id, data: { html: '<p>A line</p>'.repeat(200) } }] });
await api('POST', '/api/boards/root/cards', { cards: Array.from({ length: 40 }, (_, i) => ({ type: 'note', column_id: fill.id, sort: i, data: { html: `Kid ${i}` } })) });
await sleep(1000);
const grown = await there();
check(seen === 'true,true' && away === 'false,false' && grown === 'true,true', 'cards that grow while off the screen show when they reach it', JSON.stringify({ seen, away, grown }));

// The same for a column whose cards each grow a little.
const list = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'column', x: -200000, y: 0, w: 280, data: { title: 'List' } }] })).cards[0];
const kids = (await api('POST', '/api/boards/root/cards', { cards: Array.from({ length: 30 }, (_, i) => ({ type: 'note', column_id: list.id, sort: i, data: { html: 'One line' } })) })).cards;
const drawnList = () => page.evaluate((id) => document.querySelector(`[data-card-id="${id}"]`)?.offsetHeight || 0, list.id);
await at(200500 * 0.45, 200, 0.45);
const short = await drawnList();
await pan(40, 0, 60);
await sleep(300);
const gone = await drawnList();
await api('PATCH', '/api/cards', { cards: kids.map((k) => ({ id: k.id, data: { html: '<p>Line</p>'.repeat(6) } })) });
await sleep(700);
await pan(20, 0, -50);
await sleep(300);
const [, topY] = /translate\([-\d.e]+px, ([-\d.e]+)px/.exec(await page.locator('.world').evaluate((w) => w.style.transform)).map(Number);
const long = await drawnList();
check(short > 0 && gone === 0 && long > short && -topY / 0.45 > short, 'a column whose cards grew while it was off the screen is there when the screen comes to its new end', JSON.stringify({ short, gone, long, top: Math.round(-topY / 0.45) }));

// A column dragged below 20% keeps the text of its cards, also while it moves (the picture waits until it is still).
await at(200, 100, 0.17);
await page.waitForSelector('.world.snap', { state: 'attached' });
const box2 = await page.locator(`[data-card-id="${column.id}"]`).boundingBox();
const grab = { x: box2.x + box2.width / 2, y: box2.y + 3 };
await page.mouse.move(grab.x, grab.y);
await page.mouse.down();
const texts = new Set();
for (let i = 1; i <= 40; i++) {
  await page.mouse.move(grab.x + i * 2, grab.y + i);
  if (i > 5) texts.add(await page.evaluate((id) => getComputedStyle(document.querySelector(`[data-card-id="${id}"] .note-body`)).visibility, kid1.id));
}
const liveNow = await page.evaluate((id) => document.querySelector(`[data-card-id="${id}"]`).classList.contains('live'), column.id);
await page.keyboard.press('Escape');
await page.mouse.up();
check(liveNow && [...texts].join() === 'visible', 'a column dragged below 20% shows the text of its cards while it moves', JSON.stringify({ liveNow, texts: [...texts] }));

check(!errors.length, 'no page errors', errors.join());
await browser.close();
done();
