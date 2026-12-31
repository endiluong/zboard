// A PDF with a card's drawings on its pages: the strokes become shapes in the page itself, so they print and stay
// sharp. The stored file is only read.
import { appendBezierCurve, closePath, concatTransformationMatrix, fill, moveTo, PDFDocument, popGraphicsState, pushGraphicsState, setFillingRgbColor } from '@cantoo/pdf-lib';
import { strokeOutline } from './ink.js';

// Units of the drawing (x right, y down, vw wide, on the page as it is read) -> units of the page. A page can be
// stored lying on its side and turned when shown; a reader shows the part inside both boxes.
function toPage(page, vw) {
  const a = page.getMediaBox();
  const b = page.getCropBox();
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  let w = Math.min(a.x + a.width, b.x + b.width) - x0;
  let h = Math.min(a.y + a.height, b.y + b.height) - y0;
  if (!(w > 0 && h > 0)) [w, h] = [a.width, a.height];
  const turn = ((page.getRotation().angle % 360) + 360) % 360;
  const k = (turn % 180 ? h : w) / vw;
  if (turn === 90) return [0, k, k, 0, x0, y0];
  if (turn === 180) return [-k, 0, 0, k, x0 + w, y0];
  if (turn === 270) return [0, -k, -k, 0, x0 + w, y0 + h];
  return [k, 0, 0, -k, x0, y0 + h];
}

// The same outline as strokePath in ink.js: curves through the middles of its sides.
function shape(st) {
  const o = strokeOutline(st);
  if (!o.length) return [];
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const third = (p, c) => [p[0] + ((c[0] - p[0]) * 2) / 3, p[1] + ((c[1] - p[1]) * 2) / 3];
  const [r, g, b] = [1, 3, 5].map((i) => parseInt((st.c || '#23221f').slice(i, i + 2), 16) / 255);
  const ops = [setFillingRgbColor(r, g, b), moveTo(...o[0])];
  let at = o[0];
  for (let i = 0; i < o.length; i++) {
    const to = mid(o[i], o[(i + 1) % o.length]);
    ops.push(appendBezierCurve(...third(at, o[i]), ...third(to, o[i]), ...to));
    at = to;
  }
  ops.push(closePath(), fill());
  return ops;
}

// inks: [[page number, { strokes, vw }], …]
export async function drawOnPdf(bytes, inks) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const [n, ink] of inks) {
    if (n > doc.getPageCount()) continue;
    const page = doc.getPage(n - 1);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...toPage(page, ink.vw)), ...ink.strokes.flatMap(shape), popGraphicsState());
  }
  return Buffer.from(await doc.save({ updateFieldAppearances: false }));
}
