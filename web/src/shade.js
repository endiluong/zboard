// How colours that are kept with a board look in the light and the dark theme (theme.css). What is saved never changes.
import { inkFor } from './Cover.jsx';

const BLACK = '#23221f'; // the pen's and the arrows' black
// Drawn on the board itself, black is light gray in the dark theme. On a picture it stays black.
export const line = (c) => (c === BLACK ? 'var(--ink)' : c);
// A card in a colour of somebody's own, a little softer in the dark theme.
export const own = (hex) => `color-mix(in srgb, ${hex} var(--own), var(--bg))`;
export const isLight = (hex) => inkFor(hex) !== '#ffffff';

// The same for a canvas, which knows no variables.
export function shades() {
  const css = getComputedStyle(document.documentElement);
  const value = (name) => css.getPropertyValue(name).trim();
  const part = parseFloat(value('--own')) / 100;
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const bg = rgb(value('--bg'));
  return {
    value,
    line: (c, on) => (c === BLACK && !(on && isLight(on)) ? value('--ink') : c),
    own: (hex) => `rgb(${rgb(hex).map((v, i) => Math.round(v * part + bg[i] * (1 - part))).join(' ')})`,
  };
}
