// Drawing strokes. A stroke is { c: colour, s: size, p: [x, y, pressure, x, y, pressure, …] }
// in the drawing's own units; the card shows them scaled to its width (vw = natural width).
// Same file as server/src/ink.js, so the board and the terminal render drawings alike.
import { getStroke } from 'perfect-freehand';

export const INK_SIZES = [3, 6, 12, 24];
export const INK_COLORS = ['#23221f', '#8e8e93', '#38bdb0', '#6dd36d', '#e08a4c', '#f6c445', '#f2783c', '#ef4444', '#ec6fcf', '#a26bf0', '#4fb7f5', '#4f7cf7', '#ffffff'];

const outlines = new WeakMap();

function points(st) {
  const out = [];
  for (let i = 0; i + 2 < st.p.length; i += 3) out.push([st.p[i], st.p[i + 1], st.p[i + 2]]);
  return out;
}

// Polygon around the stroke, tapered by pen pressure (or simulated speed for a mouse).
export function strokeOutline(st) {
  let o = outlines.get(st);
  if (!o) {
    const pts = points(st);
    const real = pts.some((p) => p[2] !== 0.5);
    o = getStroke(pts, { size: st.s, thinning: 0.55, smoothing: 0.5, streamline: 0.4, simulatePressure: !real, last: true });
    outlines.set(st, o);
  }
  return o;
}

export function strokePath(st) {
  const o = strokeOutline(st);
  if (!o.length) return '';
  const avg = (a, b) => ((a + b) / 2).toFixed(2);
  let d = `M${o[0][0].toFixed(2)},${o[0][1].toFixed(2)} Q`;
  for (let i = 0; i < o.length; i++) {
    const [x0, y0] = o[i];
    const [x1, y1] = o[(i + 1) % o.length];
    d += `${x0.toFixed(2)},${y0.toFixed(2)} ${avg(x0, x1)},${avg(y0, y1)} `;
  }
  return d + 'Z';
}

// Box around all strokes, padded by half the stroke size.
export function inkBounds(strokes) {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const st of strokes) {
    const r = st.s / 2 + 1;
    for (let i = 0; i + 2 < st.p.length; i += 3) {
      x1 = Math.min(x1, st.p[i] - r);
      y1 = Math.min(y1, st.p[i + 1] - r);
      x2 = Math.max(x2, st.p[i] + r);
      y2 = Math.max(y2, st.p[i + 1] + r);
    }
  }
  return x1 === Infinity ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

// Move and scale strokes: (x, y) -> (x * k + dx, y * k + dy); sizes scale too.
export function mapStrokes(strokes, k, dx, dy) {
  return strokes.map((st) => {
    const p = st.p.slice();
    for (let i = 0; i + 2 < p.length; i += 3) {
      p[i] = Math.round((p[i] * k + dx) * 10) / 10;
      p[i + 1] = Math.round((p[i + 1] * k + dy) * 10) / 10;
    }
    return { ...st, s: Math.round(st.s * k * 100) / 100, p };
  });
}

// ---- drawings on pictures ----
// An image card's strokes (data.ink) are kept in units of the whole picture, upright and uncropped
// (on: 'picture', vw x vh units over all of it), so they stay put when the card is cropped or turned.
// Older ones have no `on`: their units cover the picture as the card shows it.
// A matrix is [a, b, c, d, e, f] as in SVG: x' = a*x + c*y + e, y' = b*x + d*y + f.
const mul = ([a, b, c, d, e, f], [A, B, C, D, E, F]) => [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f];
const invert = ([a, b, c, d, e, f]) => {
  const k = a * d - b * c;
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
};
const transform = (strokes, m) => {
  const [a, b, c, d, e, f] = m;
  const k = Math.sqrt(Math.abs(a * d - b * c));
  const r = (v) => Math.round(v * 10) / 10;
  return strokes.map((st) => {
    const p = st.p.slice();
    for (let i = 0; i + 2 < p.length; i += 3) {
      const x = p[i];
      const y = p[i + 1];
      p[i] = r(a * x + c * y + e);
      p[i + 1] = r(b * x + d * y + f);
    }
    return { ...st, s: Math.round(st.s * k * 100) / 100, p };
  });
};

// The picture as an image card shows it (turned and cropped): its size in the file's pixels, and the
// matrix that takes the units of a drawing on the whole picture (vw x vh) there.
function shownPicture({ crop, rotate, ink }, file) {
  const known = file?.width && file?.height;
  const W = known ? file.width : ink?.vw || 1000;
  const H = known ? file.height : ink?.vh || 1000;
  const rot = known ? rotate || 0 : 0;
  const c = (known && crop) || { x: 0, y: 0, w: 1, h: 1 };
  const [rw, rh] = rot % 180 ? [H, W] : [W, H];
  const turned = { 0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, H, 0], 180: [-1, 0, 0, -1, W, H], 270: [0, -1, 1, 0, 0, W] }[rot];
  const at = mul([1, 0, 0, 1, -c.x * rw, -c.y * rh], turned);
  return { w: c.w * rw, h: c.h * rh, from: (vw, vh) => mul(at, [W / vw, 0, 0, H / vh, 0, 0]), vh: Math.max(1, Math.round((1000 * H) / W)) };
}

// How to draw a card's ink over its shown picture: an SVG of w x h units with the strokes under matrix m.
export function inkView(data, file) {
  const s = shownPicture(data, file);
  const { vw = 1000, vh = 1000, on } = data.ink || {};
  return { w: s.w, h: s.h, m: on === 'picture' ? s.from(vw, vh) : [s.w / vw, 0, 0, s.h / vh, 0, 0] };
}

// The strokes on a card's shown picture, for editing where that picture fills `frame` { x, y, w, h }.
export function inkInFrame(data, file, frame) {
  if (!data.ink) return [];
  const { w, h, m } = inkView(data, file);
  return transform(data.ink.strokes, mul([frame.w / w, 0, 0, frame.h / h, frame.x, frame.y], m));
}

// And back: what to keep in data.ink.
export function inkFromFrame(strokes, data, file, frame) {
  if (!strokes.length) return null;
  const s = shownPicture(data, file);
  const m = mul(invert(s.from(1000, s.vh)), [s.w / frame.w, 0, 0, s.h / frame.h, (-frame.x * s.w) / frame.w, (-frame.y * s.h) / frame.h]);
  return { on: 'picture', strokes: transform(strokes, m), vw: 1000, vh: s.vh };
}

// A card's ink in units of the whole picture, also when it was saved in the older way.
export function wholePictureInk(data, file) {
  if (!data.ink || data.ink.on === 'picture') return data.ink ?? null;
  const s = shownPicture(data, file);
  return { on: 'picture', strokes: transform(data.ink.strokes, mul(invert(s.from(1000, s.vh)), inkView(data, file).m)), vw: 1000, vh: s.vh };
}

// The whole drawing as an SVG document (for the terminal and exports).
export function drawingSvg(data, width) {
  const vw = data.vw || 1;
  const vh = data.vh || 1;
  const w = width || vw;
  const paths = (data.strokes || []).map((st) => `<path d="${strokePath(st)}" fill="${st.c || '#23221f'}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w)}" height="${Math.round((w * vh) / vw)}" viewBox="0 0 ${vw} ${vh}">${paths}</svg>`;
}

// A card's drawing over its whole picture (turned like the card, not cropped), as an SVG of that size.
export function pictureInkSvg(data, file) {
  const ink = wholePictureInk(data, file);
  const { w, h, m } = inkView({ ink, rotate: data.rotate }, file);
  const paths = ink.strokes.map((st) => `<path d="${strokePath(st)}" fill="${st.c || '#23221f'}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g transform="matrix(${m.join(' ')})">${paths}</g></svg>`;
}

// ---- drawings on PDFs ----
// A PDF card keeps each page's strokes under its own name (data.ink_p1, data.ink_p2, …), so saving one page
// leaves the others alone. Units: the page as it is read, vw (1000) wide.
export const pageInkKey = (n) => `ink_p${n}`;
export const isPageInkKey = (k) => /^ink_p[1-9]\d{0,5}$/.test(k);
// [[page number, ink], …] of the pages with a drawing.
export const pageInks = (data) =>
  Object.keys(data || {})
    .filter((k) => isPageInkKey(k) && data[k]?.strokes?.length)
    .map((k) => [Number(k.slice(5)), data[k]])
    .sort((a, b) => a[0] - b[0]);
