// Speed bench for the online demo build: open it with ?bench=1 (see docs/perf-baseline.md).
// Loaded only then (main.jsx imports it on demand). The normal app build drops the demo branch
// (vite.config.js sets __ZB_DEMO__ to false); Rollup still writes an unused bench-*.js file there,
// which nothing references, loads or caches.
//
// It seeds a board of made-up notes and generated pictures in this browser's own demo server
// (nothing goes over the network), opens it in the real app, then plays scripted input with
// synthetic events, one step per animation frame, and times every frame:
//   pan (wheel), zoom (Ctrl+wheel), pinch (two touch pointers), drag 1 card, drag 100 cards, resize.
// Settings: n (notes, default 10000), images (default n/10), auto=0 to wait for a Start tap.
// e2e/bench.mjs drives the same page in headless Chromium; it reads window.__bench.
import { createElement } from 'react';
import { api } from './api.js';
import { fetchBoard } from './boardCache.js';
import App from './App.jsx';

const q = new URLSearchParams(location.search);
const int = (v, d, max) => (v != null && /^\d+$/.test(v) ? Math.min(max, Number(v)) : d);
const N = int(q.get('n'), 10000, 50000);
const IMAGES = int(q.get('images'), Math.round(N / 10), 5000);
const AUTO = q.get('auto') !== '0';

// Grid cells: notes are 240 wide and at most ~3 lines, pictures 240×180.
const CELL_W = 280;
const CELL_H = 260;
const CARD_W = 240;
const GRID_COLS = Math.ceil(Math.sqrt(N + IMAGES));
const FULL_ROWS = Math.floor((N + IMAGES) / GRID_COLS); // the last row may be short
const PIC_W = 400;
const PIC_H = 300;

const state = (window.__bench = { done: false, status: 'starting', result: null, text: '' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(r));

// ---------- panel ----------
let panel;
function ui() {
  panel = document.createElement('div');
  panel.className = 'zb-bench';
  panel.innerHTML = `<style>
.zb-bench{position:fixed;left:8px;bottom:8px;z-index:100000;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;
background:rgba(20,20,24,.92);color:#eee;font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;border-radius:8px;padding:8px 10px;box-sizing:border-box;-webkit-user-select:text;user-select:text}
.zb-bench pre{margin:6px 0;white-space:pre;font:inherit}
.zb-bench button{font:13px system-ui,sans-serif;margin:4px 6px 0 0;padding:6px 12px;border-radius:6px;border:0;background:#3b82f6;color:#fff}
.zb-bench button.alt{background:#555}
.zb-bench .st{color:#9cf}
</style><div class="st"></div><pre hidden></pre><div class="btns"></div>`;
  document.body.appendChild(panel);
}
function status(s) {
  state.status = s;
  panel.querySelector('.st').textContent = `Bench n=${N}, images=${IMAGES}: ${s}`;
}
function button(label, fn, alt) {
  const b = document.createElement('button');
  b.textContent = label;
  if (alt) b.className = 'alt';
  b.onclick = fn;
  panel.querySelector('.btns').appendChild(b);
  return b;
}

// Copy as plain text. navigator.clipboard needs a secure page (https or localhost); on a LAN
// address over http, or older Safari, fall back to a selected textarea and execCommand.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {}
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {}
  ta.remove();
  return ok;
}

// ---------- made-up content ----------
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const WORDS = 'amber basil cedar delta ember fable grove harbor indigo juniper kettle lantern meadow nickel orchard pepper quartz river saffron timber umber velvet willow xenon yarrow zephyr paint brush glaze primer layer wash shade tone mix blend'.split(' ');
const COLORS = [null, null, null, 'yellow', 'blue', 'green', 'pink'];
function noteHtml(r, i) {
  const words = (k) => Array.from({ length: k }, () => WORDS[Math.floor(r() * WORDS.length)]).join(' ');
  const title = words(2 + Math.floor(r() * 3));
  return `<p><b>${i + 1}. ${title}</b></p><p>${words(4 + Math.floor(r() * 8))}</p>`;
}

// A picture drawn on a canvas: gradient, a few shapes and its number. JPEG, so it is small.
function makePicture(i) {
  const r = rng(i + 7);
  const c = document.createElement('canvas');
  c.width = PIC_W;
  c.height = PIC_H;
  const x = c.getContext('2d');
  const h = Math.floor(r() * 360);
  const g = x.createLinearGradient(0, 0, PIC_W, PIC_H);
  g.addColorStop(0, `hsl(${h},70%,55%)`);
  g.addColorStop(1, `hsl(${(h + 80) % 360},70%,35%)`);
  x.fillStyle = g;
  x.fillRect(0, 0, PIC_W, PIC_H);
  for (let k = 0; k < 6; k++) {
    x.fillStyle = `hsla(${Math.floor(r() * 360)},80%,70%,0.7)`;
    x.beginPath();
    x.arc(r() * PIC_W, r() * PIC_H, 15 + r() * 60, 0, Math.PI * 2);
    x.fill();
  }
  x.fillStyle = '#fff';
  x.font = 'bold 64px sans-serif';
  x.fillText(String(i + 1), 20, PIC_H - 24);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('canvas toBlob failed'))), 'image/jpeg', 0.8));
}

// ---------- seeding (kept between runs: same n and images reuse the board) ----------
const lsGet = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch {
    return null;
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

// One picture file per image card (each its own address, like a real board), shared by every bench board.
async function picturePool(count) {
  let pool = lsGet('zb:bench:pics') || [];
  if (pool.length) {
    const alive = await api('GET', `/api/files/${pool[pool.length - 1]}/info`).then(
      () => true,
      () => false
    );
    if (!alive) pool = []; // the demo was started over
  }
  for (let i = pool.length; i < count; i++) {
    if (i % 10 === 0) status(`making pictures ${i}/${count}`);
    const blob = await makePicture(i);
    const r = await api('POST', `/api/upload?name=bench-${i + 1}.jpg`, await blob.arrayBuffer(), 'image/jpeg');
    pool.push(r.files[0].id);
    if (i % 25 === 24) lsSet('zb:bench:pics', pool);
  }
  lsSet('zb:bench:pics', pool);
  return pool.slice(0, count);
}

async function seed() {
  const key = `zb:bench:board:${N}:${IMAGES}`;
  const total = N + IMAGES;
  // Saved as soon as the board is made ({ boardId, cardId }), so a seed cut short (reload, closed tab)
  // is found here and its partial board deleted instead of left behind next to a new one.
  let old = lsGet(key);
  if (old?.boardId) {
    const d = await api('GET', `/api/boards/${old.boardId}`).catch(() => null);
    // Reused only if every card is still as seeded: on its grid cell (a board moved by hand, or by the
    // drift an older bench caused, releasing before the last move was drawn, is made again), and at its
    // seeded size (a run cut short between the resize and putting the width back leaves a wide card).
    const asSeeded = (c) => c.x % CELL_W === 0 && c.y % CELL_H === 0 && c.w === CARD_W && c.h == null;
    if (d && d.cards.length === total && d.cards.every(asSeeded)) return { boardId: old.boardId, seeded: false, ms: 0 };
    if (d && old.cardId) {
      status('deleting an old or unfinished bench board');
      await api('POST', '/api/cards/delete', { ids: [old.cardId] }).catch(() => {});
    }
  }
  const t0 = performance.now();
  const pics = await picturePool(IMAGES);
  status('making the board');
  const made = await api('POST', '/api/boards/root/cards', { type: 'board', title: `Bench ${N} notes, ${IMAGES} images`, x: 40 + Math.random() * 400, y: 680 + Math.random() * 300 }); // below the demo's moodboard
  const boardId = made.card.data.boardId;
  lsSet(key, { boardId, cardId: made.card.id });
  // Pictures spread evenly among the notes, in a square-ish grid.
  const r = rng(N * 31 + IMAGES);
  const every = IMAGES ? total / IMAGES : Infinity;
  let note = 0;
  let pic = 0;
  const all = [];
  for (let i = 0; i < total; i++) {
    const x = (i % GRID_COLS) * CELL_W;
    const y = Math.floor(i / GRID_COLS) * CELL_H;
    const isPic = pic < IMAGES && (note >= N || i >= Math.floor(pic * every + every / 2) - 1);
    if (isPic) all.push({ type: 'image', x, y, w: CARD_W, data: { fileId: pics[pic++] } });
    else {
      all.push({ type: 'note', x, y, w: CARD_W, color: COLORS[Math.floor(r() * COLORS.length)], data: { html: noteHtml(r, note) } });
      note++;
    }
  }
  const BATCH = 2000;
  for (let i = 0; i < all.length; i += BATCH) {
    status(`adding cards ${i}/${total}`);
    await api('POST', `/api/boards/${boardId}/cards`, { cards: all.slice(i, i + BATCH) });
  }
  return { boardId, seeded: true, ms: performance.now() - t0 };
}

// ---------- synthetic input ----------
const canvas = () => document.querySelector('.canvas');
const center = () => {
  const r = canvas().getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
};
function wheel(dx, dy, ctrl = false) {
  const c = center();
  canvas().dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaY: dy, deltaMode: 0, ctrlKey: ctrl, clientX: c.x, clientY: c.y, bubbles: true, cancelable: true }));
}
function pointer(type, el, x, y, o = {}) {
  const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...o };
  el.dispatchEvent(new PointerEvent(type, init));
}

// Calls step(p) once per animation frame for ms (p goes 0 → 1), recording every frame's length, then
// end() (the release) in the frame after the last step, and goes on recording frame lengths for END_MS
// after it in frames.end. The release waits a frame because React renders each move in a task after
// the input: sent in the same frame as the last move, the drop would save the move before it (Board's
// up handler reads the card positions React last rendered), and every drag would leave its cards a
// few px off, on a board the next run reuses. Frames timed: the drop and its save, the pan's last render, the zoom settle and layer redraw.
// frames.work: per frame, the main-thread time from the input to the end of the work it queued. The
// input is sent inside an animation frame callback, so this holds: the event handlers; the browser's
// own rendering step for that frame (style, layout, paint), which runs before any task; React's
// render and commit, queued as a task; and any style and layout the app forces there (Board's
// measure() reads offsetWidth and friends in a layout effect during the commit). Not in it: drawing
// what React committed, which happens in the next frame. A message posted after the input runs after
// React's own scheduled render task, which input renders don't split. The idle frames of
// refreshRate() give the part that is there with no input at all.
async function timed(ms, step, end) {
  const frames = [];
  const work = (frames.work = []);
  const tail = (frames.end = []);
  const ch = new MessageChannel();
  let w0 = 0;
  ch.port1.onmessage = () => work.push(performance.now() - w0);
  await frame();
  return new Promise((resolve) => {
    let start = 0;
    let last = 0;
    let ended = 0;
    let lastStep = 0;
    function tick(t) {
      if (!start) start = last = t;
      else {
        (ended ? tail : frames).push(t - last);
        last = t;
      }
      if (ended) {
        // The end of the gesture: frames only, for END_MS after the release (drop, save, zoom settle).
        if (t - ended < END_MS) requestAnimationFrame(tick);
        else setTimeout(() => (ch.port1.close(), resolve(frames)), 50);
        return;
      }
      if (lastStep) {
        // The frame after the last move: React has rendered it, so the release drops where it ends.
        ended = t;
        try {
          end?.();
        } catch (e) {
          console.error(e);
        }
        requestAnimationFrame(tick);
        return;
      }
      const p = Math.min(1, (t - start) / ms);
      w0 = performance.now();
      try {
        step(p);
      } catch (e) {
        console.error(e);
      }
      ch.port2.postMessage(0);
      if (p >= 1) lastStep = t;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
}

const END_MS = 800;

// Wait until nothing has happened for a moment: the board's zoom settle (350 ms) and layer redraw.
async function settle(ms = 700) {
  await sleep(ms);
  await frame();
  await frame();
}

const viewOf = () => {
  // A browser may write translate(30px, 0px) as translate(30px).
  const m = /translate\(([-\d.e]+)px(?:, ([-\d.e]+)px)?\) scale\(([-\d.e]+)\)/.exec(document.querySelector('.world')?.style.transform || '');
  return m ? { x: +m[1], y: +(m[2] || 0), s: +m[3] } : { x: 0, y: 0, s: 1 };
};
const viewText = (v = viewOf()) => `${Math.round(v.x)},${Math.round(v.y)} at ${Math.round(v.s * 100)}%`;
// The view every test starts from: 100%, the grid's top-left corner just inside the screen.
const HOME = 30;
const offHome = (v = viewOf()) => Math.hypot(v.x - HOME, v.y - HOME);
async function goHome() {
  if (Math.abs(viewOf().s - 1) > 0.001) await zoomTo(1);
  for (let i = 0; i < 5 && offHome() > 0.5; i++) {
    const v = viewOf();
    wheel(v.x - HOME, v.y - HOME);
    await settle(200);
  }
  if (offHome() > 0.5) throw new Error(`could not put the view back: ${viewText()}`);
}
// Real fingers and mice are kept off the board while the tests run (the scripted input isn't trusted
// events): one finger moves the view under the test. Counted, so the result says it happened.
let realPresses = 0;
function blockRealInput() {
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel'];
  const stop = (e) => {
    if (!e.isTrusted) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
    if (e.type === 'pointerdown') realPresses++;
  };
  const opts = { capture: true, passive: false };
  for (const t of types) window.addEventListener(t, stop, opts);
  return () => types.forEach((t) => window.removeEventListener(t, stop, opts));
}
// Ctrl+wheel at the centre until the zoom is s (outside the timed part).
async function zoomTo(s) {
  for (let i = 0; i < 40; i++) {
    const cur = viewOf().s;
    if (Math.abs(Math.log(s / cur)) < 0.005) break;
    wheel(0, -Math.log(s / cur) / 0.0025, true);
    await frame();
  }
}

// A card element of the given type (and passing ok) near the centre of the screen, with its screen box.
function cardNearCenter(type, ok = () => true) {
  const c = center();
  let best = null;
  for (const el of document.querySelectorAll(type ? `.world .card-${type}[data-card-id]` : '.world [data-card-id]')) {
    const r = el.getBoundingClientRect();
    if (r.width < 20 || r.left < c.r.left || r.top < c.r.top || r.right > c.r.right || r.bottom > c.r.bottom) continue;
    if (!ok(el)) continue;
    const d = Math.hypot(r.left + r.width / 2 - c.x, r.top + r.height / 2 - c.y);
    if (!best || d < best.d) best = { el, r, d };
  }
  return best;
}
// Escape on the board clears the selection (no empty spot needed, so it works on any screen size).
// Returns how many cards are still selected after it, normally 0.
async function clearSelection() {
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur?.();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await frame();
  await frame();
  return document.querySelectorAll('.world .sel-frame').length;
}
const cardEl = (id) => document.querySelector(`.world [data-card-id="${CSS.escape(id)}"]`);

// A slow drag by (dx, dy) screen px, not timed: puts back what a test moved or resized.
async function dragBy(el, x0, y0, dx, dy) {
  pointer('pointerdown', el, x0, y0);
  for (let i = 1; i <= 10; i++) {
    pointer('pointermove', document.body, x0 + Math.round((dx * i) / 10), y0 + Math.round((dy * i) / 10));
    await frame();
  }
  await frame(); // React has rendered the last move, so the release saves it
  pointer('pointerup', document.body, x0 + dx, y0 + dy);
  await settle(300);
}

// What the demo server holds, not what is on screen: the app shows a drop before it is saved, and keeps
// showing it if the save is lost. off(card) is how far a saved card is from where it should be, in px.
// Asks again for up to SAVE_MS, since a save can still be on its way on a slow device. Answers the
// largest distance; a card the server doesn't have counts as infinitely far.
let openId = null; // the board being measured
const SAVE_MS = 5000;
async function savedOff(ids, off) {
  const t0 = performance.now();
  for (;;) {
    const { cards } = await api('GET', `/api/boards/${openId}`);
    const byId = new Map(cards.map((c) => [c.id, c]));
    const worst = Math.max(...ids.map((id) => (byId.has(id) ? off(byId.get(id)) : Infinity)));
    if (worst < 0.5 || performance.now() - t0 > SAVE_MS) return worst;
    await sleep(100);
  }
}

// The drags are released DROP screen px right of and below their start, so a drop that was saved differs
// from one that wasn't. Positions are whole px, as from a real mouse, so every browser gives the same drop.
const DROP = 40;
const RESIZE = 300; // how much wider the resize test makes its note
const cardPos = (id) => ({ id, x: px(cardEl(id), 'left'), y: px(cardEl(id), 'top') });
const posOff = (want) => {
  const at = new Map(want.map((w) => [w.id, w]));
  return (c) => Math.hypot(c.x - at.get(c.id).x, c.y - at.get(c.id).y);
};
// One timed drag of every card in ids, by the card el: a loop of rx × ry px, then the drop. Fills
// seen[key] (how far it moved), seen[key + 'Off'] (the drop on screen, from where it should land) and
// seen[key + 'Saved'] (the same for the server). prep gets what putBack() needs.
async function timedDrag(prep, key, el, ids, x0, y0, rx, ry) {
  const s = viewOf().s;
  const start = ids.map(cardPos);
  const want = start.map((c) => ({ id: c.id, x: Math.round(c.x + DROP / s), y: Math.round(c.y + DROP / s) }));
  Object.assign(prep, { start, el, x0, y0 });
  const left = () => px(el, 'left') + px(el, 'translate'); // the engine draws a drag beside the card's place
  const left0 = left();
  pointer('pointerdown', el, x0, y0);
  const frames = await timed(2500, (p) => {
    const a = p * Math.PI * 2;
    pointer('pointermove', document.body, Math.round(x0 + Math.sin(a) * rx + p * DROP), Math.round(y0 + (1 - Math.cos(a)) * ry + p * DROP));
    watch(key, Math.abs(left() - left0));
  }, () => pointer('pointerup', document.body, x0 + DROP, y0 + DROP));
  await settle(300);
  seen[key + 'Off'] = Math.max(...ids.map(cardPos).map(posOff(want)));
  seen[key + 'Saved'] = await savedOff(ids, posOff(want));
  return frames;
}
// Back to the start (not timed), on the server too, so the kept board stays as it was seeded.
async function putBack({ start, el, x0, y0 }) {
  if (!start) return;
  const s = viewOf().s;
  const now = cardPos(el.dataset.cardId);
  const from = start.find((c) => c.id === now.id);
  const dx = Math.round((from.x - now.x) * s);
  const dy = Math.round((from.y - now.y) * s);
  if (dx || dy) await dragBy(el, x0 - dx, y0 - dy, dx, dy); // pressed at the same spot of the card
  const off = await savedOff(start.map((c) => c.id), posOff(start));
  if (off >= 0.5) throw new Error(`could not put the cards back: saved up to ${off.toFixed(1)} px from their start`);
}

// What each test saw happen, read from inline styles only (no layout work inside timed frames), so
// the result shows the synthetic input really reached the board in this browser.
let seen = {};
const watch = (k, v, pick = Math.max) => (seen[k] = seen[k] == null ? v : pick(seen[k], v));
const px = (el, prop) => parseFloat(el?.style[prop]) || 0;

// ---------- tests ----------
const FAR = 0.22;
const TESTS = [
  {
    name: 'pan',
    run: () => {
      // Smooth loop, back to the start: 1500 × 900 px, on the wheel (trackpad-style).
      let lx = 0;
      let ly = 0;
      const x0 = viewOf().x;
      return timed(3000, (p) => {
        const a = p * Math.PI * 2;
        const x = Math.sin(a) * 1500;
        const y = (1 - Math.cos(a)) * 450;
        wheel(x - lx, y - ly);
        lx = x;
        ly = y;
        watch('panned', Math.abs(viewOf().x - x0));
      });
    },
  },
  {
    name: 'zoom',
    run: () => {
      // Ctrl+wheel at the centre: 100% → 15% → 100%.
      const s0 = viewOf().s;
      return timed(3000, (p) => {
        const target = s0 * Math.exp(Math.log(0.15) * Math.sin(p * Math.PI));
        wheel(0, -Math.log(target / viewOf().s) / 0.0025, true);
        watch('zoomMin', viewOf().s, Math.min);
      });
    },
  },
  {
    name: 'far pan',
    prep: () => zoomTo(FAR),
    run: () => {
      // At 22% hundreds of cards are on screen and new ones come in all the time: 3000 × 900 px and back.
      let lx = 0;
      let ly = 0;
      const x0 = viewOf().x;
      return timed(3000, (p) => {
        const a = p * Math.PI * 2;
        const x = (1 - Math.cos(a)) * 1500;
        const y = (1 - Math.cos(2 * a)) * 450;
        wheel(x - lx, y - ly);
        lx = x;
        ly = y;
        watch('farPanned', Math.abs(viewOf().x - x0));
        watch('farCards', document.querySelector('.world').childElementCount);
      });
    },
  },
  {
    name: 'far zoom',
    prep: () => zoomTo(0.35),
    run: () => {
      // Three times 35% → 18% → 35%, as when looking for something on a big board.
      return timed(3000, (p) => {
        const target = 0.35 * Math.exp((Math.log(0.18 / 0.35) * (1 - Math.cos(p * Math.PI * 6))) / 2);
        wheel(0, -Math.log(target / viewOf().s) / 0.0025, true);
        watch('farZoomMin', viewOf().s, Math.min);
        watch('farCards', document.querySelector('.world').childElementCount);
      });
    },
  },
  {
    name: 'pinch',
    run: async () => {
      // Two touch pointers around the centre: apart 160 → 480 px (300%) and back.
      const c = center();
      const d0 = 80;
      const ids = [41, 42];
      const pts = (d) => [
        [c.x - d, c.y],
        [c.x + d, c.y],
      ];
      const t = { pointerType: 'touch', button: 0, buttons: 1 };
      // On the board itself: on a phone a floating bar may sit over the centre.
      pts(d0).forEach(([x, y], i) => pointer('pointerdown', canvas(), x, y, { ...t, pointerId: ids[i], isPrimary: i === 0 }));
      const frames = await timed(3000, (p) => {
        const d = d0 * (1 + 2 * Math.sin(p * Math.PI));
        pts(d).forEach(([x, y], i) => pointer('pointermove', document.body, x, y, { ...t, pointerId: ids[i], isPrimary: i === 0 }));
        watch('pinchMax', viewOf().s);
      }, () => pts(d0).forEach(([x, y], i) => pointer('pointerup', document.body, x, y, { ...t, buttons: 0, pointerId: ids[i], isPrimary: i === 0 })));
      return frames;
    },
  },
  {
    name: 'drag 1',
    prep: async () => {
      const card = cardNearCenter('note');
      if (!card) throw new Error('no note on screen');
      return { card };
    },
    run: (prep) => {
      const { el, r } = prep.card;
      return timedDrag(prep, 'drag1', el, [el.dataset.cardId], Math.round(r.left + r.width / 2), Math.round(r.top + Math.min(30, r.height / 2)), 300, 150);
    },
    cleanup: putBack,
  },
  {
    name: 'drag 100',
    // Not a failure: a board this small has no such block to drag.
    skip: () => (GRID_COLS < 10 || FULL_ROWS < 10) && `needs a full 10 × 10 block of cards; this board has ${N + IMAGES} cards (${GRID_COLS} columns, ${FULL_ROWS} full rows)`,
    prep: async () => {
      // At 50% enough cards are near; select a 10 × 10 block with a box from a gap (it may reach off screen).
      // The block starts at the card nearest the centre, or further left or up when the grid ends before
      // 10 more columns or rows. That corner can be off screen too, so the press goes to the board itself.
      await zoomTo(0.5);
      await settle();
      const card = cardNearCenter(null, (el) => px(el, 'top') < FULL_ROWS * CELL_H); // not in a short last row
      if (!card) throw new Error('no card on screen');
      const s = viewOf().s;
      const past = (prop, cell, count) => Math.max(0, Math.round(px(card.el, prop) / cell) - (count - 10));
      const g = {
        x: card.r.left - 14 - past('left', CELL_W, GRID_COLS) * CELL_W * s,
        y: card.r.top - 14 - past('top', CELL_H, FULL_ROWS) * CELL_H * s,
      };
      const x1 = g.x + (10 * CELL_W - 30) * s;
      const y1 = g.y + (10 * CELL_H - 30) * s;
      pointer('pointerdown', canvas(), g.x, g.y);
      pointer('pointermove', document.body, (g.x + x1) / 2, (g.y + y1) / 2);
      pointer('pointermove', document.body, x1, y1);
      pointer('pointerup', document.body, x1, y1);
      await settle();
      const selected = document.querySelectorAll('.world .sel-frame').length;
      seen.selected = selected;
      if (selected !== 100) {
        const els = [...document.querySelectorAll('.world .sel-frame[data-handle-for]')].map((f) => document.querySelector(`.world [data-card-id="${CSS.escape(f.dataset.handleFor)}"]`));
        const n = (prop) => new Set(els.map((el) => el?.style[prop])).size;
        throw new Error(`the box selected ${selected} cards (${n('top')} rows × ${n('left')} columns), not 100 (box from ${Math.round(g.x)},${Math.round(g.y)} at ${Math.round(s * 100)}%)`);
      }
      if (!document.querySelector(`.world .sel-frame[data-handle-for="${CSS.escape(card.el.dataset.cardId)}"]`)) throw new Error('the card to drag is not in the block');
      return { card, selected };
    },
    run: (prep) => {
      const { el, r } = prep.card;
      const ids = [...document.querySelectorAll('.world .sel-frame[data-handle-for]')].map((f) => f.dataset.handleFor);
      return timedDrag(prep, 'drag100', el, ids, Math.round(r.left + r.width / 2), Math.round(r.top + Math.min(20, r.height / 2)), 250, 120);
    },
    cleanup: putBack,
  },
  {
    name: 'resize',
    prep: async () => {
      const card = cardNearCenter('note');
      if (!card) throw new Error('no note on screen');
      const x = card.r.left + card.r.width / 2;
      const y = card.r.top + 20;
      pointer('pointerdown', card.el, x, y);
      pointer('pointerup', document.body, x, y);
      await settle(300);
      const h = document.querySelector(`[data-handle-for="${CSS.escape(card.el.dataset.cardId)}"] [data-handle="resize"]`);
      if (!h) throw new Error('no resize handle');
      return { h, el: card.el };
    },
    run: async (prep) => {
      const { h, el } = prep;
      const r = h.getBoundingClientRect();
      const x0 = Math.round(r.left + r.width / 2);
      const y0 = Math.round(r.top + r.height / 2);
      pointer('pointerdown', h, x0, y0);
      const w0 = (prep.w0 = px(el, 'width'));
      // Out to +RESIZE px and released there, so the release saves the new width (endmax holds that save).
      const frames = await timed(2500, (p) => {
        pointer('pointermove', document.body, Math.round(x0 + Math.sin((p * Math.PI) / 2) * RESIZE), y0);
        watch('resized', px(el, 'width') - w0);
      }, () => pointer('pointerup', document.body, x0 + RESIZE, y0));
      await settle(300);
      await savedOff([el.dataset.cardId], (c) => {
        seen.resizeSaved = c.w - w0; // what the server holds
        return Math.abs(c.w - w0 - RESIZE);
      });
      return frames;
    },
    // Back to the start width (not timed), so the kept board stays as it was seeded.
    cleanup: async ({ el, w0 }) => {
      if (!el || w0 == null) return;
      const id = el.dataset.cardId;
      if (px(el, 'width') !== w0) {
        if (!document.querySelector(`.sel-frame[data-handle-for="${CSS.escape(id)}"]`)) {
          const b = el.getBoundingClientRect();
          pointer('pointerdown', el, b.left + 40, b.top + 20);
          pointer('pointerup', document.body, b.left + 40, b.top + 20);
          await settle(300);
        }
        const h = document.querySelector(`[data-handle-for="${CSS.escape(id)}"] [data-handle="resize"]`);
        if (!h) throw new Error('could not put the width back: no resize handle');
        const r = h.getBoundingClientRect();
        await dragBy(h, Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), Math.round((w0 - px(el, 'width')) * viewOf().s), 0);
      }
      if (px(el, 'width') !== w0) throw new Error(`could not put the width back: ${px(el, 'width')} px, not ${w0} px`);
      if ((await savedOff([id], (c) => Math.abs(c.w - w0))) >= 0.5) throw new Error('could not put the width back: the demo server still holds another width');
    },
  },
];

// Did the gesture really do its job? Read from what watch() saw; a test that moved nothing (or too
// little) is a failed test, not a fast one.
function dragCheck(key) {
  const [moved, off, saved] = [seen[key] ?? 0, seen[key + 'Off'], seen[key + 'Saved']];
  if (moved < 100) return `moved only ${Math.round(moved)} px`;
  // The server first: when a save is refused the app also puts the cards back on screen.
  if (!(saved < 0.5)) return `the drop wasn't saved: the demo server holds a card ${f1(saved)} px from where it was dropped`;
  return off < 0.5 || `dropped up to ${f1(off)} px from where the pointer let go`;
}
const CHECKS = {
  pan: () => (seen.panned ?? 0) >= 1000 || `panned only ${Math.round(seen.panned ?? 0)} px`,
  zoom: () => (seen.zoomMin ?? 1) <= 0.2 || `zoomed down to only ${Math.round((seen.zoomMin ?? 1) * 100)}%`,
  'far pan': () => (seen.farPanned ?? 0) >= 2000 || `panned only ${Math.round(seen.farPanned ?? 0)} px`,
  'far zoom': () => (seen.farZoomMin ?? 1) <= 0.2 || `zoomed down to only ${Math.round((seen.farZoomMin ?? 1) * 100)}%`,
  pinch: () => (seen.pinchMax ?? 1) >= 2.5 || `pinched up to only ${Math.round((seen.pinchMax ?? 1) * 100)}%`,
  'drag 1': () => dragCheck('drag1'),
  'drag 100': () => dragCheck('drag100'),
  resize: () =>
    (seen.resized ?? 0) < 100
      ? `widened only ${Math.round(seen.resized ?? 0)} px`
      : Math.abs((seen.resizeSaved ?? 0) - RESIZE) < 0.5 || `the new width wasn't saved: the demo server holds +${Math.round(seen.resizeSaved ?? 0)} px, not +${RESIZE} px`,
};

// ---------- numbers ----------
// The target (owner's decision): 60 Hz on every device, so 95% of frames under 16.7 ms and our own
// work (js95) under 2 ms. "Over 16.7 ms" allows 0.5 ms for timer jitter: a frame on time at 60 Hz
// reads 16.6-16.9 ms.
const BUDGET = 16.7;
const JS_TARGET = 2;
const JITTER = 0.5;
function stats(frames) {
  const s = [...frames].sort((a, b) => a - b);
  const pick = (p) => (s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN);
  const over = (ms) => (s.length ? (100 * s.filter((f) => f > ms + JITTER).length) / s.length : NaN);
  return { frames: s.length, p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), max: s.length ? s[s.length - 1] : NaN, over16: over(BUDGET) };
}
// The screen's refresh rate from idle animation frames (median), rounded to a usual rate.
async function refreshRate() {
  const f = await timed(1000, () => {});
  const med = stats(f).p50;
  const idle = stats(f.work);
  const hz = 1000 / med;
  const usual = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240].reduce((a, b) => (Math.abs(b - hz) < Math.abs(a - hz) ? b : a));
  return { hz: Math.abs(usual - hz) / hz < 0.08 ? usual : Math.round(hz), raw: hz, idle50: idle.p50, idle95: idle.p95 };
}
function memory() {
  const m = performance.memory; // Chromium only
  return m ? `${Math.round(m.usedJSHeapSize / 1048576)} MB JS heap used (of ${Math.round(m.totalJSHeapSize / 1048576)} MB)` : 'not exposed by this browser';
}
function device() {
  const ua = navigator.userAgent;
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPadOS asks for desktop pages
  return {
    ua,
    platform: iPadOS ? 'iPad (desktop-mode UA)' : navigator.userAgentData?.platform || navigator.platform || '',
    screen: `${screen.width}x${screen.height}`,
    viewport: `${innerWidth}x${innerHeight}`,
    dpr: window.devicePixelRatio || 1,
    cores: navigator.hardwareConcurrency || null,
    memoryGb: navigator.deviceMemory || null,
  };
}

const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
function report(r) {
  const pad = (s, n) => String(s).padEnd(n);
  const lpad = (s, n) => String(s).padStart(n);
  const lines = [
    `ZBoard bench · ${new Date(r.at).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    `Board: ${r.n} notes + ${r.images} images (${r.n + r.images} cards), ${r.seed.seeded ? `seeded in ${(r.seed.ms / 1000).toFixed(1)} s` : 'seed reused'}`,
    `Load board from the demo server: ${Math.round(r.fetchMs)} ms · then first paint (app code loaded, board in the cache): ${Math.round(r.openMs)} ms`,
    `Device: ${r.device.platform} · screen ${r.device.screen} @${r.device.dpr}x · window ${r.device.viewport}${r.device.cores ? ` · ${r.device.cores} cores` : ''}${r.device.memoryGb ? ` · ${r.device.memoryGb} GB` : ''}`,
    `Refresh: ~${r.refresh.hz} Hz (measured ${r.refresh.raw.toFixed(1)}) · target: 95% of frames under ${BUDGET} ms (60 Hz), js95 under ${JS_TARGET} ms`,
    `With no input: js50 ${f1(r.refresh.idle50)}, js95 ${f1(r.refresh.idle95)} ms (the browser's own frame work, part of every js number below)`,
    `Memory: ${r.memory}`,
    `UA: ${r.device.ua}`,
    '',
    `${pad('test', 9)}${lpad('frames', 7)}${lpad('p50', 7)}${lpad('p95', 7)}${lpad('p99', 7)}${lpad('max', 7)}${lpad('>16.7', 7)}${lpad('js50', 7)}${lpad('js95', 7)}${lpad('endmax', 8)}`,
  ];
  for (const t of r.tests) {
    if (t.error) lines.push(`${pad(t.name, 9)} FAILED: ${t.error}`);
    else if (t.skipped) lines.push(`${pad(t.name, 9)} skipped: ${t.skipped}`);
    else lines.push(`${pad(t.name, 9)}${lpad(t.frames, 7)}${lpad(f1(t.p50), 7)}${lpad(f1(t.p95), 7)}${lpad(f1(t.p99), 7)}${lpad(f1(t.max), 7)}${lpad(f1(t.over16) + '%', 7)}${lpad(f1(t.js50), 7)}${lpad(f1(t.js95), 7)}${lpad(f1(t.endMax), 8)}`);
  }
  lines.push('(ms per frame; >16.7: share of frames longer than that, +0.5 ms for timer jitter;');
  lines.push(' js50 / js95: main-thread work per frame from the input up to React\'s commit: handlers, the');
  lines.push(' browser\'s rendering step for that frame, React\'s render and commit, and any style and layout');
  lines.push(' the app forces there; not drawing the commit, which happens in the next frame;');
  lines.push(' endmax: the longest frame in the 800 ms after the release: drop, save, last render, zoom settle)');
  const sn = r.seen;
  const fx = (v, k = 1, u = '') => (v == null ? '-' : Math.round(v * k) + u);
  const off = (v) => (v == null ? '-' : `${v.toFixed(1)} px`);
  lines.push(
    `Checks: pan ${fx(sn.panned, 1, ' px')} · zoom down to ${fx(sn.zoomMin, 100, '%')} · far pan ${fx(sn.farPanned, 1, ' px')} · far zoom down to ${fx(sn.farZoomMin, 100, '%')} (up to ${fx(sn.farCards)} cards drawn) · pinch up to ${fx(sn.pinchMax, 100, '%')} · drag 1 ${fx(sn.drag1, 1, ' px')} (drop off by ${off(sn.drag1Off)}, saved off by ${off(sn.drag1Saved)}) · drag 100 ${fx(sn.drag100, 1, ' px')} (${sn.selected ?? '-'} selected, drop off by up to ${off(sn.drag100Off)}, saved off by up to ${off(sn.drag100Saved)}) · resize +${fx(sn.resized, 1, ' px')} (saved +${fx(sn.resizeSaved, 1, ' px')})`
  );
  lines.push(`View after each test: ${r.moved.length ? `moved: ${r.moved.join(' · ')} (put back before the next)` : 'back where it started'} · touches or clicks during the run: ${r.realPresses}${r.realPresses ? ' (ignored)' : ''}`);
  return lines.join('\n');
}

// ---------- run ----------
async function openBoard(root, boardId) {
  // Same starting view every run: 100%, top-left of the grid just inside the screen.
  lsSet('zb:view:' + boardId, { x: HOME, y: HOME, s: 1 });
  history.replaceState(null, '', `${location.pathname}${location.search}#/b/${boardId}`);
  // Two parts: loading the board from the demo server (its database and the transfer), then drawing it.
  // fetchBoard fills the board cache, so Board draws from it at once, as when a board opens from the
  // cache; it still fetches the board again in the background, as it always does.
  const f0 = performance.now();
  await fetchBoard(boardId);
  const fetchMs = performance.now() - f0;
  const t0 = performance.now();
  root.render(createElement(App));
  for (let i = 0; i < 3000 && !document.querySelector('.world [data-card-id]'); i++) await sleep(5);
  if (!document.querySelector('.world [data-card-id]')) throw new Error(`no card drawn ${Math.round(performance.now() - t0)} ms after opening the board`);
  await frame();
  await frame();
  return { fetchMs, openMs: performance.now() - t0 };
}

async function bench(root) {
  status('preparing the board…');
  const seedInfo = await seed();
  openId = seedInfo.boardId;
  status('opening the board…');
  const { fetchMs, openMs } = await openBoard(root, seedInfo.boardId);
  // Let the boot intro leave and pictures near the screen load.
  for (let i = 0; i < 100 && document.getElementById('boot'); i++) await sleep(100);
  await settle(1500);
  status('measuring the refresh rate…');
  const refresh = await refreshRate();
  const tests = [];
  const moved = [];
  seen = {};
  for (const t of TESTS) {
    const skipped = t.skip?.();
    if (skipped) {
      tests.push({ name: t.name, skipped });
      continue;
    }
    status(`running: ${t.name}`);
    let prep = {};
    let frames = null;
    let error = null;
    try {
      await goHome();
      prep = t.prep ? await t.prep() : {};
      await settle();
      frames = await t.run(prep);
    } catch (e) {
      const onBoard = document.querySelectorAll('.world [data-card-id]').length;
      error = new Error(`${e.message || e} (view ${viewText()}, ${onBoard} cards drawn)`);
    }
    if (!error) {
      // Before the cleanup: a drop that wasn't saved also can't be put back, and this says why.
      const ok = CHECKS[t.name]?.() ?? true;
      if (ok !== true) error = new Error(ok);
    }
    if (Math.abs(viewOf().s - 1) < 0.01 && offHome() > 1) moved.push(`${t.name} ${viewText()}`);
    // The next test starts from the same place even if this one failed halfway: the board as seeded,
    // nothing selected, 100%.
    try {
      await t.cleanup?.(prep);
    } catch (e) {
      error ||= e;
    }
    const left = await clearSelection();
    if (Math.abs(viewOf().s - 1) > 0.001) await zoomTo(1);
    if (left) error ||= new Error(`${left} cards still selected after Escape`);
    if (error) tests.push({ name: t.name, error: error.message || String(error) });
    else {
      const js = stats(frames.work || []);
      tests.push({ name: t.name, ...stats(frames), js50: js.p50, js95: js.p95, endMax: frames.end.length ? Math.max(...frames.end) : NaN });
    }
    await settle();
  }
  return { at: Date.now(), n: N, images: IMAGES, seed: seedInfo, fetchMs, openMs, refresh, memory: memory(), device: device(), tests, moved, realPresses, seen, failed: tests.filter((t) => t.error).map((t) => t.name) };
}

export async function runBench(root) {
  ui();
  const start = async () => {
    panel.querySelector('.btns').innerHTML = '';
    try {
      realPresses = 0;
      const unblock = blockRealInput();
      const result = await bench(root).finally(unblock);
      state.result = result;
      state.text = report(result);
      status(result.failed.length ? `done, but failed: ${result.failed.join(', ')}` : 'done');
      const pre = panel.querySelector('pre');
      pre.textContent = state.text;
      pre.hidden = false;
      const copy = button('Copy results', async () => {
        copy.textContent = (await copyText(state.text)) ? 'Copied' : 'Copy failed: select the text';
        setTimeout(() => (copy.textContent = 'Copy results'), 2000);
      });
      button('Run again', () => location.reload(), true);
      button('Hide', () => (panel.style.display = 'none'), true);
    } catch (e) {
      state.error = e.message || String(e);
      status(`failed: ${state.error}`);
      button('Try again', () => location.reload(), true);
    }
    state.done = true;
  };
  if (AUTO) start();
  else {
    status('ready. Close other tabs, keep the device plugged in, then tap Start.');
    button('Start', start);
  }
}
