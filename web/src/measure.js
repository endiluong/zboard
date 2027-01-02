// How wide a piece of semibold text is, in px, without drawing it on the page. Kept, as the same words come back often.
let ctx = null;
const known = new Map();
export function textWidth(text, px) {
  const key = px + text;
  let w = known.get(key);
  if (w == null) {
    ctx ??= document.createElement('canvas').getContext('2d');
    ctx.font = `600 ${px}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
    w = ctx.measureText(text).width;
    if (known.size > 4000) known.clear();
    known.set(key, w);
  }
  return w;
}
