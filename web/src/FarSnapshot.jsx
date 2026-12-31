import { useEffect, useRef } from 'react';
import { inkView, pageInkKey, strokePath } from './ink.js';
import { stackOrder } from 'zboard-core';
import { shades } from './shade.js';
import { useTheme } from './theme.jsx';
import { cardFileId } from './util.js';

// Far out (cards only a few dozen pixels wide) Chrome repaints every image on every pan frame,
// whatever we do with layers: ~34 ms a frame with 1,500 images. So the board is drawn once into
// a single canvas and the real cards in it are made invisible (still there, so clicks and drags work).
// Panning then moves one picture: ~17 ms a frame. Cards being dragged, typed in or resized are left
// out of the picture and shown live (Board.jsx, liveIds); selected ones stay in it, under their frame. Text is not drawn; it is unreadable at this size anyway.

const HEXC = /^#[0-9a-f]{6}$/i;
const MAX_SIDE = 4096; // canvas size limit, in device pixels
const WAIT_MS = 2500; // longest wait for the small previews before the first drawing

// Still showing its 800 px preview. Drawing those makes the browser decode them all at once, on the main
// thread: 2.3 s without a frame for 140 photos (4x slowed CPU). With the 96 px ones it takes 0.04 s.
const isBig = (img) => img.naturalWidth > 300 && /\/thumb(\?|$)/.test(img.currentSrc || img.src);

const onScreen = (el) => {
  const r = el.getBoundingClientRect();
  return r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
};

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h);
  g.fill();
}

export default function FarSnapshot({ active, scale, worldRef, rects, cards, files, skip, version, drawn, onDrawn }) {
  const theme = useTheme();
  const canvasRef = useRef(null);
  const timer = useRef(0);
  const since = useRef(0); // when it became active
  const shown = useRef(false); // drawn since it became active

  useEffect(() => {
    const cv = canvasRef.current;
    if (!active || !cv) return;
    const draw = () => {
      const world = worldRef.current;
      if (!world) return;
      // Everything measured. The DOM holds cards oldest first, so sort them into stacking order below.
      const els = [...world.querySelectorAll('[data-card-id]')];
      const items = [];
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const el of els) {
        const id = el.dataset.cardId;
        const r = rects.current.get(id);
        const c = cards[id];
        if (!r || !c) continue;
        x1 = Math.min(x1, r.x);
        y1 = Math.min(y1, r.y);
        x2 = Math.max(x2, r.x + r.w);
        y2 = Math.max(y2, r.y + r.h);
        if (skip.has(id) || (c.column_id && skip.has(c.column_id))) continue;
        items.push({ el, r, c });
      }
      // A card in a column paints with its column; sort is stable, so the column stays under its cards.
      const topOf = (c) => (c.column_id && cards[c.column_id]) || c;
      items.sort((a, b) => stackOrder(topOf(a.c), topOf(b.c)));
      // Only what is in the picture is hidden (styles.css): a card that comes in while the board moves shows itself
      // until the next drawing.
      const painted = new Set(items.map(({ el }) => el));
      for (const el of els) el.toggleAttribute('data-painted', painted.has(el));
      if (!items.length) {
        cv.width = cv.height = 0;
        return;
      }
      // A little sharper than needed, so a small zoom-in before the next redraw still looks fine.
      let k = scale * (window.devicePixelRatio || 1) * 2;
      k = Math.min(k, MAX_SIDE / (x2 - x1), MAX_SIDE / (y2 - y1));
      cv.width = Math.ceil((x2 - x1) * k);
      cv.height = Math.ceil((y2 - y1) * k);
      Object.assign(cv.style, { left: x1 + 'px', top: y1 + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' });
      const { value, line, own } = shades();
      const background = (color) => (HEXC.test(color || '') ? own(color) : (color && value(`--c-${color}`)) || value('--panel'));
      const g = cv.getContext('2d');
      g.setTransform(k, 0, 0, k, -x1 * k, -y1 * k);
      for (const { el, r, c } of items) {
        const file = files[cardFileId(c)];
        if (c.type === 'drawing') {
          const s = r.w / (c.data.vw || 1);
          g.save();
          g.translate(r.x, r.y);
          g.scale(s, s);
          for (const st of c.data.strokes || []) {
            g.fillStyle = line(st.c, HEXC.test(c.color || '') && c.color);
            g.fill(new Path2D(strokePath(st)));
          }
          g.restore();
          continue;
        }
        // A board with a picture cover is painted like a picture card (below).
        const boardPicture = c.type === 'board' && el.querySelector('.board-picture img');
        if (c.type === 'board' && !boardPicture) {
          const tile = el.querySelector('.board-icon');
          const tr = tile && { x: r.x + tile.offsetLeft, y: r.y + tile.offsetTop, w: tile.offsetWidth, h: tile.offsetHeight };
          g.fillStyle = background(c.child?.cover?.bg || c.color);
          if (tr) roundRect(g, tr.x, tr.y, tr.w, tr.h, 12);
          continue;
        }
        const cutout = c.type === 'image' && file?.alpha === 1;
        const hexBg = HEXC.test(c.color || '') ? c.color : null;
        if (!cutout || hexBg) {
          g.fillStyle = !c.color && c.type === 'column' ? value('--column') : background(c.color);
          roundRect(g, r.x, r.y, r.w, r.h, 6);
        }
        if (HEXC.test(c.data?.strip || '')) {
          g.fillStyle = c.data.strip;
          g.fillRect(r.x, r.y, r.w, Math.max(6, r.h * 0.03));
        }
        if (c.type === 'color') {
          const sw = el.querySelector('.color-swatch');
          g.fillStyle = HEXC.test(c.data?.hex || '') ? c.data.hex : '#ecbc1c';
          g.fillRect(r.x, r.y, r.w, sw ? sw.offsetHeight : r.h * 0.7);
          continue;
        }
        const img = el.querySelector(c.type === 'image' || c.type === 'file' || boardPicture ? '.img-wrap img' : '.link-img, .video-frame img');
        const wrap = img?.closest('.img-wrap, .video-frame') || img;
        if (!img || !wrap) continue;
        const wx = r.x + (wrap.offsetParent === el ? wrap.offsetLeft : 0);
        const wy = r.y + (wrap.offsetParent === el ? wrap.offsetTop : 0);
        if (img.complete && img.naturalWidth && !isBig(img)) {
          // Like object-fit: cover, so a picture taller than its frame (a capped PDF page) is cut, not
          // squashed; PDF and video pages keep their top (object-position: top in styles.css).
          const fw = wrap.offsetWidth;
          const fh = wrap.offsetHeight;
          const k = Math.max(fw / img.naturalWidth, fh / img.naturalHeight);
          const sw = fw / k;
          const sh = fh / k;
          const sx = (img.naturalWidth - sw) / 2;
          const sy = wrap.classList.contains('file-page') ? 0 : (img.naturalHeight - sh) / 2;
          try {
            g.drawImage(img, sx, sy, sw, sh, wx, wy, fw, fh);
          } catch {}
        } else if (file?.color) {
          g.fillStyle = file.color;
          g.fillRect(wx, wy, wrap.offsetWidth, wrap.offsetHeight);
        }
        const page1 = c.type === 'file' && c.data[pageInkKey(1)];
        const ink = c.type === 'image' ? c.data.ink : page1;
        if (ink?.strokes?.length) {
          // A PDF card shows its first page from the top, as wide as the card.
          const { w, h, m } = page1 ? { w: ink.vw, h: (ink.vw * wrap.offsetHeight) / wrap.offsetWidth, m: [1, 0, 0, 1, 0, 0] } : inkView(c.data, file);
          g.save();
          g.beginPath();
          g.rect(wx, wy, wrap.offsetWidth, wrap.offsetHeight);
          g.clip();
          g.translate(wx, wy);
          g.scale(wrap.offsetWidth / w, wrap.offsetHeight / h);
          g.transform(...m);
          for (const st of ink.strokes) {
            g.fillStyle = st.c;
            g.fill(new Path2D(strokePath(st)));
          }
          g.restore();
        }
      }
    };
    // Redraw shortly after changes, and as previews finish loading.
    const soon = () => {
      if (!shown.current) return; // the first drawing looks for itself
      clearTimeout(timer.current);
      timer.current = setTimeout(draw, 120);
    };
    // First time: as soon as the small previews are in; until then the live cards stay (Board.jsx, snapReady).
    // After that, once changes settle (never per frame while dragging).
    const first = () => {
      const waiting = [...worldRef.current.querySelectorAll('[data-card-id] img')].some((i) => (i.complete ? isBig(i) : i.loading !== 'lazy' || onScreen(i)));
      if (waiting && performance.now() - since.current < WAIT_MS) {
        timer.current = setTimeout(first, 80);
        return;
      }
      draw();
      shown.current = true;
      onDrawn(true);
    };
    if (!since.current) since.current = performance.now();
    if (!shown.current) first();
    else soon();
    const world = worldRef.current;
    world?.addEventListener('load', soon, true);
    return () => {
      clearTimeout(timer.current);
      world?.removeEventListener('load', soon, true);
    };
    // drawn: which cards the page has. One that comes back at its old size changes nothing else.
  }, [active, scale, cards, files, skip, version, drawn, theme, worldRef, rects, onDrawn]);
  useEffect(() => (active ? () => onDrawn(false) : undefined), [active, onDrawn]);

  if (!active) {
    shown.current = false;
    since.current = 0;
    return null;
  }
  return <canvas ref={canvasRef} className="far-snapshot" aria-hidden="true" />;
}
