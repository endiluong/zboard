// The colours of theme.css: easy to read in both themes, and the dark one never harsh.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const css = fs.readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8');
const block = (start) => Object.fromEntries([...css.slice(css.indexOf(start)).split('}')[0].matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,6})\b/g)].map(([, name, hex]) => [name, hex]));
const light = block(':root {');
const dark = block(":root[data-theme='dark']");
const second = block(':is(.c-yellow'); // the second gray on coloured cards
const onLight = block("[data-theme='dark'] .light-bg {");

const brightness = (hex) => {
  const full = hex.length === 4 ? hex.replace(/\w/g, '$&$&') : hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [brightness(a), brightness(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const CARDS = ['c-yellow', 'c-green', 'c-blue', 'c-pink', 'c-purple', 'c-grey'];
const PAIRS = [
  ...['bg', 'panel', ...CARDS, 'code', 'code-word', 'stripe', 'yellow', 'mark'].map((under) => ['ink', under]),
  ...['bg', 'panel'].flatMap((under) => ['ink-2', 'accent', 'danger'].map((text) => [text, under])),
  ['on-accent', 'accent'], ['on-danger', 'danger'], ['on-tip', 'tip'], ['on-tip-accent', 'tip'], ['on-wait', 'wait'], ['on-failed', 'failed'],
  ...['red', 'purple', 'blue', 'navy', 'orange', 'green'].map((c) => [`hl-${c}`, 'code']),
];
const weak = (colours, pairs) => pairs.map(([a, b]) => [a, b, contrast(colours[a], colours[b])]).filter(([, , c]) => !(c >= 4.5)).map(([a, b, c]) => `${a} on ${b}: ${c.toFixed(2)}`);

test('text can be read in the dark theme', () => {
  assert.deepEqual(weak(dark, PAIRS), []);
  assert.deepEqual(weak({ ...dark, ...second }, CARDS.map((c) => ['ink-2', c])), []);
  assert.deepEqual(weak(onLight, [['ink', 'panel'], ['ink-2', 'panel'], ['accent', 'panel'], ['danger', 'panel']]), []);
});
test('the dark theme is light gray on dark gray, never white on black', () => {
  for (const under of ['bg', 'panel', ...CARDS]) assert.ok(contrast(dark.ink, dark[under]) < 10, under);
  for (const [name, hex] of Object.entries(dark)) assert.ok(brightness(hex) > 0.012 && brightness(hex) < 0.8, `${name} ${hex}`);
});
test('the start-up screen and the browser bar in index.html have the same colours', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const name of ['bg', 'dot', 'panel', 'ink-2']) assert.ok(html.includes(dark[name]), name);
});
test('the dark theme has every colour of the light one', () => {
  const names = (start) => [...css.slice(css.indexOf(start)).split('}')[0].matchAll(/--([\w-]+):/g)].map((m) => m[1]);
  assert.deepEqual(names(':root {').filter((n) => n !== 'radius' && !names(":root[data-theme='dark']").includes(n)), []);
});
