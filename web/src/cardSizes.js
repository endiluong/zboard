// How big a card is, and what stands in for it, before it is drawn (cardIndex.js, and Board.jsx `waiting`).
import { textWidth } from './measure.js';
import { youtubeId } from './util.js';

// Card colour: the old named pastels ('yellow', …) are classes; a picked colour is a hex value.
export const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

// A see-through PNG: drawn without a card frame.
export const isCutout = (card, file) => card.type === 'image' && file?.alpha === 1;

// How tall a picture is next to its width, turned and cropped as its card shows it. 0: not known yet.
export const shapeOf = (d, file) => (file?.width && file?.height ? (d?.rotate % 180 ? file.width / file.height : file.height / file.width) * (d?.crop ? d.crop.h / d.crop.w : 1) : 0);

// Does a picture's caption lie over the bottom of it, as a title (styles.css, .img-title)? One of up to two lines
// does. A longer text stays under the picture, where nothing is cut off, and so does one on a low picture, on a
// cut-out and on a picture with a drawing, which the title would cover. land.js asks this too.
const TITLE_ROOM = 140; // least height of a picture with a title: two lines, the site, and two rows of labels
// A line can break after spaces and hyphens, and between Chinese, Japanese or Korean characters.
const PIECES = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uff60]|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uff60‐–—-]*[-‐–—]+|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uff60‐–—-]+|\s+/g;
function titleLines(text, room) {
  let lines = 0;
  for (const part of text.split('\n')) {
    let x = 0;
    lines++;
    for (const piece of part.match(PIECES) || []) {
      const w = textWidth(piece, 16);
      if (x && x + w > room && piece.trim()) {
        lines++;
        x = 0;
      }
      x += w;
      for (; x > room && piece.trim(); x -= room) lines++; // a word wider than the line
    }
    if (lines > 2) break;
  }
  return lines;
}
export function titleOver(card, w, file) {
  const d = card.data;
  if (card.type !== 'image' || isCutout(card, file) || d.ink?.strokes?.length || w * shapeOf(d, file) < TITLE_ROOM) return false;
  return titleLines(d.caption || '', w - 28) <= 2; // 24 px of padding, the card's border, and 2 to spare
}

// How tall a card is that isn't drawn: a guess from what is in it (cardIndex.js). Better too tall than too short.
const HEAD = 80; // about what a card has around its text
const linesOf = (text, w) => Math.ceil(String(text || '').length / Math.max(1, (w - 28) / 9));
function noteHeight({ data: d }, w) {
  let h = HEAD;
  // Each paragraph, list item or break ends its line; a line break in the text can too.
  for (const part of String(d?.html || '').split(/<\/(?:p|div|li|h\d|pre|blockquote)>|<br[^>]*>|\n/i)) h += 34 * Math.max(1, linesOf(part.replace(/<[^>]*>/g, ''), w));
  return h;
}
const todoHeight = ({ data: d }, w) => (d?.items || []).reduce((h, i) => h + 8 + 24 * Math.max(1, linesOf(i.text, w) * 1.3), HEAD);
function pictureHeight(card, w, file) {
  const d = card.data;
  const tall = shapeOf(d, file) || 1.5 * (d?.crop ? d.crop.h / d.crop.w : 1);
  return HEAD + w * tall + (titleOver(card, w, file) ? 0 : 24 * linesOf(d?.caption, w));
}

// For each kind of card, where it isn't like most:
//   height(card, w, file)      the guess above
//   likely(card, guess, file)  how tall it probably is, for the plain box that stands in while it waits (`guess` is
//                              the height above)
//   faint(card, file)          true: it is see-through or no full box itself, so that box is only a hint
//   tone(card, file)           that box's colour, where it isn't the card's own background
const COMMON = { height: () => HEAD, likely: (c, guess) => guess, tone: () => undefined, faint: () => false };
const SIZES = {
  note: { height: noteHeight, likely: (c, guess) => 44 + (guess - HEAD) * 0.55 },
  todo: { height: todoHeight, likely: (c, guess) => 74 + (guess - HEAD) * 0.75 },
  image: {
    height: pictureHeight,
    likely: (c, guess) => guess - HEAD,
    tone: (c, file) => (c.color ? undefined : file?.color),
    faint: (c, file) => isCutout(c, file) && !c.color,
  },
  file: { height: pictureHeight },
  link: {
    height: (c, w) => HEAD + w + 80, // its picture, title and text
    likely: (c, guess) => (c.data.image || youtubeId(c.data.url) ? guess * 0.55 : 64) + (c.data.description ? 36 : 0),
  },
  board: {
    likely: (c) => (c.column_id ? 50 : c.child?.cover?.kind === 'image' ? 180 : 110), // a row in a column
    faint: (c) => c.child?.cover?.kind !== 'image',
  },
  drawing: { height: ({ data: d }, w) => (w * (d?.vh || 1)) / (d?.vw || 1), faint: () => true },
  color: { likely: () => 167, tone: ({ data: d }) => (isHex(d.hex) ? d.hex : '#ecbc1c') },
  column: { faint: (c) => !c.color }, // guessed without the cards in it
};
export const sizesOf = (type) => ({ ...COMMON, ...SIZES[type] });
