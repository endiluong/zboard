// The pinned top bar: iOS 26+ blurs the top of a Home Screen app unless an opaque, full-width fixed or
// sticky element is there. Checks that the bar is one, that pinning it moved nothing, and that what opens
// over the board still covers it. Chromium can't show the blur itself: that needs a real iPhone or iPad.
// Needs a server on ZB_URL started from an empty data dir.
import { api, BASE, check, done, launch, login, makePdf, sleep, solidPng } from './lib.mjs';

await api('GET', '/api/me');
const upload = async (name, type, buf) => {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  return (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file;
};
const photo = await upload('photo.png', 'image/png', solidPng(300, 200, [200, 60, 60]));
const pdf = await upload('guide.pdf', 'application/pdf', makePdf(1));
const { cards } = await api('POST', '/api/boards/root/cards', {
  cards: [
    { type: 'image', x: 20, y: 40, w: 150, data: { fileId: photo.id } },
    { type: 'file', x: 190, y: 40, w: 150, data: { fileId: pdf.id, name: 'guide.pdf' } },
  ],
});

// What is on top at the middle of the screen's top edge, where iOS looks.
const topIs = (page, sel) => page.evaluate((s) => !!document.elementFromPoint(innerWidth / 2, 4)?.closest(s), sel);

const browser = await launch();
for (const [name, width, height] of [['phone', 390, 844], ['iPad', 820, 1180], ['desktop', 1440, 900]]) {
  const touch = name !== 'desktop';
  const { context, page } = await login(browser, { width, height }, { hasTouch: touch, isMobile: touch });
  page.setDefaultTimeout(10000);
  await page.waitForSelector('#boot', { state: 'detached' });
  for (const c of cards) await page.waitForSelector(`[data-card-id="${c.id}"]`);
  await sleep(300);

  const r = await page.evaluate(() => {
    const bar = document.querySelector('.topbar');
    const boxes = () => JSON.stringify(['.topbar', '.board-wrap', '.canvas'].map((s) => document.querySelector(s).getBoundingClientRect()));
    const { position, backgroundColor, backdropFilter, opacity } = getComputedStyle(bar);
    const { top, width, height } = bar.getBoundingClientRect();
    const pinned = boxes();
    bar.style.position = 'static'; // how it was before
    const before = boxes();
    bar.style.position = '';
    return { position, backgroundColor, backdropFilter, opacity, top, width, height, pinned, before, screen: innerWidth };
  });
  check(r.position === 'sticky' && r.top === 0, `${name}: the bar is sticky at the top`, JSON.stringify(r));
  check(/^rgb\(/.test(r.backgroundColor) && r.opacity === '1' && r.backdropFilter === 'none', `${name}: it is opaque`, JSON.stringify(r));
  check(r.width === width && r.screen === width && r.height > 10, `${name}: it is as wide as the screen`, `${r.width}x${r.height} of ${r.screen}`);
  check(r.pinned === r.before, `${name}: the bar and the board have the same boxes as unpinned`, `${r.pinned} / ${r.before}`);
  check(await topIs(page, '.topbar'), `${name}: nothing lies over it at the top centre`);

  await page.click('[aria-label="Menu"]');
  check(await topIs(page, '.overlay'), `${name}: the Menu's backdrop covers the bar`);
  await page.mouse.click(5, height / 2); // outside the panel
  await page.waitForSelector('.overlay', { state: 'detached' });
  await page.click('[aria-label="Search"]');
  check(await topIs(page, '.search-overlay'), `${name}: so does search`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.overlay', { state: 'detached' });
  for (const [i, viewer] of ['.lightbox', '.pdf-reader'].entries()) {
    await page.locator(`.card[data-card-id="${cards[i].id}"]`).dblclick();
    await page.waitForSelector(viewer);
    check(await topIs(page, viewer), `${name}: so does ${viewer}`);
    if (viewer === '.pdf-reader') await page.waitForSelector('.pdf-page canvas'); // Escape works once it is open
    await page.keyboard.press('Escape');
    await page.waitForSelector(viewer, { state: 'detached' });
  }
  check(await topIs(page, '.topbar'), `${name}: the bar is back after closing them`);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/step46-${name}.png` });
  await context.close();
}

// The start-up screen covers the bar too.
const { page } = await login(browser);
check(
  await page.evaluate(() => {
    const boot = Object.assign(document.createElement('div'), { id: 'boot' });
    document.body.append(boot);
    const hit = document.elementFromPoint(innerWidth / 2, 4);
    boot.remove();
    return hit === boot;
  }),
  'the start-up screen covers the bar'
);

await browser.close();
done();
