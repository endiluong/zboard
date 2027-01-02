// What a recording needs: a board to act on, a mouse pointer or a finger that can be seen, and pictures of the screen
// taken as fast as they come. The film runs at twice the speed.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const SPEED = 2;
// The part of the screen that is filmed is below the top bar (48 px). whole: a window that covers the bar as well.
// large: all of a bigger screen, for the top of a page.
const SHAPES = {
  mouse: { board: [900, 640, [0, 48, 800, 500]], whole: [800, 500, [0, 0, 800, 500]], size: [1280, 800], small: 960, large: [1120, 700, [0, 0, 1120, 700]] },
  touch: { board: [360, 498, [0, 48, 360, 450]], whole: [360, 450, [0, 0, 360, 450]], size: [720, 900], small: 540, large: [360, 450, [0, 0, 360, 450]] },
};

// Drawn over the page. The page's own events move it, so it is always where the app thinks it is.
function showHand(touch) {
  const hand = () => { try { return sessionStorage.hand; } catch {} };
  const start = () => {
    if (location.protocol === 'about:') return;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform';
    el.innerHTML = touch
      ? '<i style="position:absolute;left:-23px;top:-23px;width:46px;height:46px;border-radius:50%;background:color-mix(in srgb,var(--accent) 34%,transparent);border:2.5px solid rgba(255,255,255,.95);box-shadow:0 1px 8px rgba(0,0,0,.35);transition:opacity .16s,transform .16s;opacity:0;transform:scale(1.7)"></i>'
      : '<i style="position:absolute;left:-21px;top:-21px;width:42px;height:42px;border-radius:50%;background:color-mix(in srgb,var(--accent) 28%,transparent);transition:opacity .15s,transform .15s;opacity:0;transform:scale(.4)"></i><svg style="position:absolute;left:-4px;top:-3px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.3))" width="29" height="34" viewBox="0 0 26 30"><path d="M3 2L3 23L8.6 18L12.4 27L16.4 25.2L12.6 16.6L20 16Z" fill="#23221f" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
    const hands = touch ? [el, el.cloneNode(true)] : [el];
    document.documentElement.append(...hands);
    const place = (h, x, y) => (h.style.transform = `translate(${x}px,${y}px)`);
    const press = (h, on) => { const { style } = h.firstElementChild; style.opacity = on ? 1 : 0; style.transform = `scale(${on ? 1 : touch ? 1.7 : 0.4})`; };
    if (touch) {
      place(hands[0], -99, -99);
      place(hands[1], -99, -99);
      const see = (e) => hands.forEach((h, i) => { const t = [...e.touches].find((x) => x.identifier === i); if (t) place(h, t.clientX, t.clientY); press(h, !!t); });
      for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) addEventListener(k, see, { capture: true, passive: true });
    } else {
      place(el, ...(JSON.parse(hand() ?? '[420,560]')));
      for (const k of ['pointermove', 'mousemove', 'dragover']) addEventListener(k, (e) => { place(el, e.clientX, e.clientY); sessionStorage.hand = JSON.stringify([e.clientX, e.clientY]); }, true);
      addEventListener('pointerdown', () => press(el, true), true);
      for (const k of ['pointerup', 'pointercancel', 'dragend', 'drop']) addEventListener(k, () => press(el, false), true);
    }
  };
  document.documentElement ? start() : addEventListener('DOMContentLoaded', start);
}

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
export const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * app: the app that is filmed (record.mjs): { page, lang, tr(english), files, addBoard(title), addCards(board, cards),
 * addArrow(board, arrow), viewKey(board), address(board) }. addCards gives the cards back in the same order.
 */
export async function stage(app, { how, out }) {
  const { page, lang, files } = app;
  const touch = how === 'touch';
  const shape = SHAPES[how];
  await page.context().addInitScript(showHand, touch);
  const cdp = await page.context().newCDPSession(page);

  let clip;
  let at = { x: 420, y: 560 };
  const s = {
    ...{ app, page, touch, lang, files, tr: app.tr },
    say: (vi, en) => (lang === 'vi' ? vi : en),
    pick: (mouse, finger) => (touch ? finger : mouse),
    card: (id) => page.locator(`.world [data-card-id="${s.ids[id]}"]`).first(),
    button: (english, within = page) => within.getByRole('button', { name: app.tr(english), exact: true }).first(),
    act: (english) => page.locator('.item-actions .tool').filter({ hasText: app.tr(english) }).first(),
    row: (english) => page.locator('.action-pop .pop-row, .ctx-menu [role=menuitem]').filter({ hasText: app.tr(english) }).first(),
    // A new board for each film, shown from (x, y).
    async board(cards, { x = touch ? 14 : 90, y = 30, zoom = 1, arrows = [], title = s.say('Sinh học: lá cây', 'Biology: leaves'), whole, large, before } = {}) {
      const [w, h, c] = shape[large ? 'large' : whole ? 'whole' : 'board'];
      clip = c;
      await page.setViewportSize({ width: w, height: h });
      const board = (s.boardId = await app.addBoard(title));
      const ids = (s.ids = {});
      // First what stands on the board, then what is in a column.
      for (const inside of [false, true]) {
        const some = cards.filter((c) => !!c.column_id === inside);
        if (!some.length) continue;
        const made = await app.addCards(board, some.map(({ id, column_id, picture, ...c }) => ({ ...c, ...(column_id && { column_id: ids[column_id] }), ...(picture && { data: { ...c.data, fileId: files[picture].id } }) })));
        some.forEach((c, i) => c.id && (ids[c.id] = made[i].id));
        s.made = { ...s.made, ...Object.fromEntries(some.map((c, i) => [c.id, made[i]])) };
      }
      for (const { from, to, ...a } of arrows) await app.addArrow(board, { ...a, from_card: ids[from], to_card: ids[to] });
      await before?.();
      await page.evaluate(([k, v]) => { localStorage.setItem(k, JSON.stringify(v)); sessionStorage.hand = '[420,560]'; }, [app.viewKey(board), { x: x - (touch ? 0 : 64), y, s: zoom }]);
      at = { x: 420, y: 560 };
      await page.goto(app.address(board));
      await page.reload();
      await page.locator('.toolbar').waitFor();
      await page.waitForFunction((n) => document.querySelectorAll('.world [data-card-id]').length === n, cards.length);
      await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
      await wait(900);
      if (!touch) await page.mouse.move(at.x, at.y);
    },
    async point(to, fx = 0.5, fy = 0.5) {
      if (typeof to.x === 'number') return to;
      const b = await to.boundingBox();
      return { x: b.x + b.width * fx, y: b.y + b.height * fy };
    },
    async travel(from, to, ms, step, bow = 14) {
      const t0 = Date.now();
      for (;;) {
        const t = Math.min(1, (Date.now() - t0) / ms);
        const e = ease(t);
        await step({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e - Math.sin(e * Math.PI) * bow });
        if (t >= 1) return;
        await wait(8);
      }
    },
    fingers: (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(({ x, y }, id) => ({ x, y, id })) }),
    // The pointer goes there. A finger just comes down.
    async go(to, ms = 650) {
      const p = await s.point(to);
      if (!touch) await s.travel(at, p, ms, ({ x, y }) => page.mouse.move(x, y));
      at = p;
    },
    async press(to, { ms, rest = 450, button = 'left' } = {}) {
      await s.go(to, ms);
      if (touch) {
        await wait(260);
        await s.fingers('touchStart', [at]);
        await wait(110);
        await s.fingers('touchEnd', []);
      } else {
        await wait(130);
        await page.mouse.down({ button });
        await wait(110);
        await page.mouse.up({ button });
      }
      await wait(rest);
    },
    async twice(to) {
      await s.go(to);
      await wait(130);
      for (let i = 0; i < 2; i++) {
        if (touch) { await s.fingers('touchStart', [at]); await wait(50); await s.fingers('touchEnd', []); }
        else { await page.mouse.down({ clickCount: i + 1 }); await wait(45); await page.mouse.up({ clickCount: i + 1 }); }
        await wait(90);
      }
    },
    // hold: a finger rests on a card before it takes it along.
    async drag(from, to, { ms = 1000, hold = 0, bow = 14, rest = 500, via = [] } = {}) {
      await s.go(from);
      const start = at;
      await wait(150);
      touch ? await s.fingers('touchStart', [start]) : await page.mouse.down();
      await wait(touch ? hold || 80 : 120);
      let last = start;
      for (const next of [...via, to]) {
        const p = await s.point(next);
        await s.travel(last, p, ms, (q) => (touch ? s.fingers('touchMove', [q]) : page.mouse.move(q.x, q.y)), bow);
        last = p;
      }
      await wait(170);
      touch ? await s.fingers('touchEnd', []) : await page.mouse.up();
      at = last;
      await wait(rest);
    },
    // A line of points in one stroke.
    async stroke(points, ms = 900) {
      await s.go(points[0]);
      await wait(100);
      touch ? await s.fingers('touchStart', [at]) : await page.mouse.down();
      const t0 = Date.now();
      for (;;) {
        const t = Math.min(1, (Date.now() - t0) / ms) * (points.length - 1);
        const i = Math.min(points.length - 2, Math.floor(t));
        const p = { x: points[i].x + (points[i + 1].x - points[i].x) * (t - i), y: points[i].y + (points[i + 1].y - points[i].y) * (t - i) };
        touch ? await s.fingers('touchMove', [p]) : await page.mouse.move(p.x, p.y);
        if (t >= points.length - 1) break;
        await wait(6);
      }
      touch ? await s.fingers('touchEnd', []) : await page.mouse.up();
      at = points.at(-1);
      await wait(280);
    },
    async pinch(center, from, to, ms = 900) {
      const at2 = (d) => [{ x: center.x - d * 0.35, y: center.y + d * 0.35 }, { x: center.x + d * 0.35, y: center.y - d * 0.35 }];
      await s.fingers('touchStart', at2(from));
      await wait(120);
      const t0 = Date.now();
      for (;;) {
        const t = Math.min(1, (Date.now() - t0) / ms);
        await s.fingers('touchMove', at2(from + (to - from) * ease(t)));
        if (t >= 1) break;
        await wait(8);
      }
      await wait(100);
      await s.fingers('touchEnd', []);
      await wait(350);
    },
    async type(text, pace = 55) {
      for (const c of text) { await page.keyboard.insertText(c); await wait(pace); }
    },
    // light: everything moves in it, so the moving WebP gets fewer pictures and less detail.
    async film(name, act, { first = 700, last = 1500, light } = {}) {
      const dir = path.join(out, 'frames', `${name}`);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const [x, y, width, height] = clip;
      const frames = [];
      let on = true;
      const camera = (async () => {
        while (on) {
          const t = Date.now();
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x, y, width, height, scale: 1 } });
          frames.push(t);
          fs.writeFile(path.join(dir, `${String(frames.length - 1).padStart(4, '0')}.png`), Buffer.from(data, 'base64'), () => {});
        }
      })();
      await wait(first);
      try { await act(); } finally { await wait(last); on = false; await camera; }
      await wait(200);
      const end = Date.now() - 200;
      const list = frames.map((t, i) => `file '${String(i).padStart(4, '0')}.png'\nduration ${(((frames[i + 1] ?? end) - t) / 1000 / SPEED).toFixed(4)}\n`).join('');
      fs.writeFileSync(path.join(dir, 'list.txt'), `${list}file '${String(frames.length - 1).padStart(4, '0')}.png'\n`);
      const seconds = (end - frames[0]) / 1000 / SPEED;
      // While the next one is filmed. All of them are done when s.done is.
      s.done = Promise.all([s.done, develop(dir, out, name, { light, small: shape.small, size: width > 800 ? [width * 2, height * 2] : shape.size }).then(() => {
        const kb = (f) => Math.round(fs.statSync(path.join(out, f)).size / 1024);
        console.log(`${how} ${name}: ${seconds.toFixed(1)} s, ${frames.length} pictures, mp4 ${kb(`${name}.mp4`)} KB, webp ${kb(`${name}.webp`)} KB, still ${kb(`${name}.still.webp`)} KB`);
        if (!process.env.KEEP) fs.rmSync(dir, { recursive: true, force: true });
      })]);
    },
  };
  return s;
}

// The film as a silent MP4 (for web pages), as a moving WebP (for the app) and its first picture.
async function develop(dir, out, name, { size, small, light }) {
  const run = (...args) => promisify(execFile)('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
  const film = ['-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt')];
  await run(...film, '-vf', `fps=60,scale=${size.join(':')}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-tune', 'animation', '-movflags', '+faststart', '-an', path.join(out, `${name}.mp4`));
  await run(...film, '-vf', `fps=${light ? 20 : 30},mpdecimate=hi=200:lo=100:frac=0.002,scale=${small}:-2:flags=lanczos`, '-fps_mode', 'vfr', '-c:v', 'libwebp_anim', '-quality', light ? '42' : '72', '-compression_level', '6', '-loop', '0', path.join(out, `${name}.webp`));
  await run('-i', path.join(dir, '0000.png'), '-vf', `scale=${small}:-2:flags=lanczos`, '-c:v', 'libwebp', '-quality', '82', '-compression_level', '6', path.join(out, `${name}.still.webp`));
}
