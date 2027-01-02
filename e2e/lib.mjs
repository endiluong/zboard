// Shared helpers for the headless browser checks.
// Uses playwright-core with an installed Edge/Chrome (no browser download):
//   PW=<path to node_modules/playwright-core> node e2e/step2.mjs
import { createRequire } from 'node:module';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || 'playwright-core');

export const BASE = process.env.ZB_URL || 'http://localhost:3000';
export const PASSWORD = process.env.ZB_PASSWORD || 'testpw';

let fails = 0;
export function check(ok, name, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ` (${extra})` : ''}`);
  if (!ok) fails++;
}
export const done = () => {
  console.log(`FAILS=${fails}`);
  process.exitCode = fails ? 1 : 0;
};

const channel = process.env.PW_CHANNEL || 'msedge';
const headless = !process.env.HEADED;

// The windows that show a new browser how things work (web/src/howto.js) stay closed here: they would
// cover the board. step67 is about them, and starts with none seen: launch({ howto: true }).
export const noHowTo = (context) => context.addInitScript(() => { try { localStorage.setItem('zb:howto', 'all'); } catch {} });

export async function launch({ howto = false } = {}) {
  const browser = await chromium.launch({ channel, headless });
  if (howto) return browser;
  const open = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await open(options);
    await noHowTo(context);
    return context;
  };
  return browser;
}

export async function chromiumPersistent(dir) {
  const context = await chromium.launchPersistentContext(dir, { channel, headless });
  await noHowTo(context);
  return context;
}

export async function login(browser, viewport = { width: 1440, height: 900 }, extra = {}) {
  const context = await browser.newContext({ viewport, ...extra });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('  page error:', e.message));
  await page.goto(BASE + '/');
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForSelector('.canvas');
  return { context, page };
}

// Drag with real mouse events in small steps.
export async function drag(page, from, to, steps = 12) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  await page.mouse.up();
}

// Is this computed colour the hex one? A colour somebody chose comes out of color-mix(), as color(srgb 1 0.5 0).
export function sameColour(css, hex) {
  const n = css.match(/[\d.]+/g).map(Number);
  const rgb = css.startsWith('color(') ? n.map((v) => v * 255) : n;
  return [1, 3, 5].every((i, k) => Math.abs(parseInt(hex.slice(i, i + 2), 16) - rgb[k]) < 1);
}

export async function center(locator) {
  locator = await locator;
  const b = await locator.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

export async function api(method, path, body) {
  if (!api.cookie) {
    const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
    api.cookie = r.headers.get('set-cookie').split(';')[0];
  }
  const r = await fetch(BASE + path, { method, headers: { cookie: api.cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Solid-colour PNG of any size, so tests need no image files.
export function solidPng(w, h, [r, g, b]) {
  const table = [...Array(256)].map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const td = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

// Random-noise PNG: decodes and compresses like a real photo, unlike a flat colour.
export function noisePng(w, h, seed = 1) {
  let s = seed >>> 0 || 1;
  const rand = () => ((s ^= s << 13), (s ^= s >>> 17), (s ^= s << 5), s >>> 0);
  const pixels = Buffer.alloc(w * h * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = rand() & 255;
  const png = solidPng(w, h, [0, 0, 0]);
  // Rebuild the IDAT from the noise rows (filter byte 0 per row).
  const rows = [];
  for (let y = 0; y < h; y++) rows.push(Buffer.from([0]), pixels.subarray(y * w * 3, (y + 1) * w * 3));
  const idat = zlib.deflateSync(Buffer.concat(rows), { level: 1 });
  const head = png.subarray(0, 8 + 25); // signature + IHDR chunk
  const chunk = (type, data) => {
    const table = [...Array(256)].map((_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const td = Buffer.concat([Buffer.from(type), data]);
    let c = 0xffffffff;
    for (const x of td) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  return Buffer.concat([head, chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// 1×1 PNG, enough for upload tests.
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

// See-through PNG: a coloured disc on a transparent background, like a product cut-out.
export function cutoutPng(w, h, [r, g, b]) {
  const table = [...Array(256)].map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type, data) => {
    const td = Buffer.concat([Buffer.from(type), data]);
    let c = 0xffffffff;
    for (const x of td) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 4);
    for (let x = 0; x < w; x++) {
      const inside = (x - w / 2) ** 2 + (y - h / 2) ** 2 < (Math.min(w, h) * 0.4) ** 2;
      row.set([r, g, b, inside ? 255 : 0], 1 + x * 4);
    }
    rows.push(row);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

// With a card selected, the left toolbar shows that card's actions; Esc (like clicking
// empty board) flips it back to the tools.
export async function showTools(page) {
  for (let i = 0; i < 3 && (await page.locator('.toolbar.show-actions').count()); i++) {
    await page.keyboard.press('Escape');
    await sleep(120);
  }
  await sleep(320); // flip animation
}

// A small real PDF: `pages` pages, each with a big "Page N" in Helvetica (a standard font pdf.js
// draws from its font files) and a coloured block.
export function makePdf(pages, height = 792) {
  const objs = [];
  const kids = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  for (let i = 0; i < pages; i++) {
    const pageNo = 4 + i * 2;
    const content = `0.2 0.45 0.85 rg 72 ${height - 232} 450 160 re f 0 0 0 rg BT /F1 48 Tf 72 ${height - 332} Td (Page ${i + 1}) Tj ET BT /F1 18 Tf 72 400 Td (ZBoard PDF reader check) Tj ET`;
    objs[pageNo] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageNo + 1} 0 R >>`;
    objs[pageNo + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    kids.push(`${pageNo} 0 R`);
  }
  objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let n = 1; n < objs.length; n++) {
    offsets[n] = out.length;
    out += `${n} 0 obj\n${objs[n]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objs.length; n++) out += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// Upload a file through the API (logged in as api()); returns the stored file.
export async function upload(name, type, data) {
  await api('GET', '/api/me');
  const fd = new FormData();
  fd.append('file', new Blob([data], { type }), name);
  return (await (await fetch(BASE + '/api/upload', { method: 'POST', headers: { cookie: api.cookie }, body: fd })).json()).file;
}

// A made-up Markdown guide with what GitHub-flavoured Markdown has: headings, a table, a task list,
// code with a language, a quote, a link, a rule and (imageUrl) a picture by URL.
export function guideMd(imageUrl) {
  return `# Painting a 28 mm knight

A short guide for a first miniature: base coat, wash, layers and a varnish.

## What you need

| Paint        | Use                 | Drops |
| ------------ | ------------------- | ----: |
| Iron grey    | armour base coat    |     2 |
| Nuln-style wash | recesses         |     1 |
| Silver       | edge highlights     |     1 |
| Ivory        | face and hands      |     2 |

## Steps

- [x] Clean the mould lines and prime the model grey
- [x] Base coat the armour, two thin coats
- [ ] Wash the recesses and let it dry for **20 minutes**
- [ ] Edge highlight with silver

> Thin your paints: two drops of paint to one drop of water. Milk, not yoghurt.

### Mixing table as code

\`\`\`js
// Ratio of paint to water for each layer
const layers = { base: 2 / 1, glaze: 1 / 4 };
function drops(layer, paint) {
  return Math.round(paint / layers[layer]);
}
console.log(drops('glaze', 2)); // 8 drops of water
\`\`\`

\`\`\`yaml
palette: wet
brush: size 1, synthetic
\`\`\`

---

${imageUrl ? `![Swatch of the armour grey](${imageUrl})\n\n` : ''}Read more on [thinning paint](https://example.com/thinning) and keep the \`wet palette\` covered.
`;
}
