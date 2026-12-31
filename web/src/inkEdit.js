// Changing a drawing that is kept on a card, while the same card may change elsewhere (another device).
import { inkFromFrame, inkInFrame, wholePictureInk } from './ink.js';

// What to save: `now` is what the card has at this moment, `before` what drawing began with, `after` what is
// drawn now, all in the units they are kept in. A stroke that wasn't touched is the same object in before and
// after. Strokes that came or went elsewhere meanwhile stay as they are there. A new stroke that the card already
// has isn't added twice: an earlier try to save it may have arrived after all.
export function mergeStrokes(now, before, after) {
  if (JSON.stringify(now) === JSON.stringify(before)) return after;
  const left = new Set(after);
  const had = new Set(before);
  const removed = before.filter((st) => !left.has(st)).map((st) => JSON.stringify(st));
  const kept = now.filter((st) => {
    const i = removed.indexOf(JSON.stringify(st));
    if (i < 0) return true;
    removed.splice(i, 1);
    return false;
  });
  const has = new Set(kept.map((st) => JSON.stringify(st)));
  return [...kept, ...after.filter((st) => !had.has(st) && !has.has(JSON.stringify(st)))];
}

// Begin drawing on an image card's picture where it fills `frame`: the strokes to draw with, and what to know
// about them at the end. data: the card's, with the crop and turn that the picture has there.
export function startInk(data, file, frame) {
  const strokes = inkInFrame(data, file, frame);
  const before = wholePictureInk(data, file)?.strokes || [];
  return { strokes, before, kept: new Map(strokes.map((st, i) => [st, before[i]])), file, frame, crop: data.crop, rotate: data.rotate };
}

// The end: what to keep in data.ink of a card that now has `data`.
export function endInk(strokes, start, data) {
  const make = (st) => inkFromFrame([st], start, start.file, start.frame);
  const now = wholePictureInk(data, start.file);
  const list = mergeStrokes(
    now?.strokes || [],
    start.before,
    strokes.map((st) => start.kept.get(st) || make(st).strokes[0])
  );
  return list.length ? { on: 'picture', strokes: list, vw: 1000, vh: strokes.length ? make(strokes[0]).vh : now.vh } : null;
}
