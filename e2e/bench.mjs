// Speed bench in headless Chromium: the demo build's ?bench=1 page (web/src/bench.js), served the way
// GitHub Pages serves it (under /zboard/), with the same numbers a real device shows. For trends
// between PRs only: headless Chromium has no real screen, so its frame times aren't a device's.
// Needs the demo build: (cd web && node demo/build.mjs). No ZBoard server.
//   node e2e/bench.mjs [n=10000] [images=n/10] [runs=1]     e.g. node e2e/bench.mjs n=1000 runs=3
//   node e2e/bench.mjs serve      only serve the build at http://localhost:4250/zboard/ (for a real
//                                 browser: open ?bench=1 there; Ctrl+C to stop). See docs/perf-baseline.md.
// Env: DEMO_DIR (another build), BENCH_PORT (default 4250), PW (playwright-core path), PW_CHANNEL.
// With runs > 1 the page is reloaded for each run (the seeded board is kept) and the median of each
// number is printed at the end, with the Checks line and how many cards each run selected.
// Exit code 1 if any run failed or any gesture didn't do its job (the page marks such a test FAILED:
// too little movement, a box that didn't select exactly 100 cards, or a drop or a new width that the
// demo server doesn't hold afterwards); failed runs are named, and
// left out of the medians. "drag 100" is skipped, with a note, on a board without a full 10 × 10 block. lib.mjs launches Edge by default; on Linux/WSL without Edge run it as
//   PW=$PWD/e2e/node_modules/playwright-core PW_CHANNEL=chromium node --require $PWD/.zeview/helpers/zv-pw-wsl.cjs e2e/bench.mjs n=1000 runs=3
// (the preload adds --disable-gpu, without which headless Chromium in WSL fires no animation frames).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './lib.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const serveOnly = 'serve' in args;
const runs = Math.max(1, Number(args.runs) || 1);
const params = new URLSearchParams({ bench: '1' });
if (args.n) params.set('n', args.n);
if (args.images) params.set('images', args.images);

const dir = process.env.DEMO_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist-demo');
if (!fs.existsSync(path.join(dir, 'demo-sw.js'))) {
  console.error(`No demo build in ${dir}: run (cd web && node demo/build.mjs) first.`);
  process.exit(1);
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const PORT = Number(process.env.BENCH_PORT || 4250);
const server = http
  .createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (!u.pathname.startsWith('/zboard/')) return res.writeHead(404).end('not found');
    let f = path.join(dir, decodeURIComponent(u.pathname.slice('/zboard/'.length)) || 'index.html');
    if (!f.startsWith(dir)) return res.writeHead(404).end('not found');
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) return res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  })
  .listen(PORT, '127.0.0.1');
const url = `http://localhost:${PORT}/zboard/?${params}`;
if (serveOnly) {
  console.log(`Serving ${dir}\n  open http://localhost:${PORT}/zboard/?bench=1   (Ctrl+C to stop)`);
  await new Promise(() => {});
}

const browser = await launch();
const results = [];
const failures = []; // one line per failed run or test; any of them makes the exit code 1
try {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  for (let i = 0; i < runs; i++) {
    await page.goto(url);
    await page.waitForFunction(() => window.__bench?.done, null, { timeout: 15 * 60 * 1000, polling: 500 });
    const b = await page.evaluate(() => ({ text: window.__bench.text, result: window.__bench.result, error: window.__bench.error }));
    if (b.error) {
      // The whole run failed (seeding, or the board never drew a card): keep going, so the other runs show.
      console.log(`--- run ${i + 1} of ${runs}: FAILED: ${b.error} ---\n`);
      failures.push(`run ${i + 1}: ${b.error}`);
      results.push(null);
      continue;
    }
    console.log(`--- run ${i + 1} of ${runs} (headless Chromium, not a real device) ---\n${b.text}\n`);
    for (const t of b.result.tests) if (t.error) failures.push(`run ${i + 1}, ${t.name}: ${t.error}`);
    results.push(b.result);
  }
} finally {
  await browser.close();
  server.close();
}

const ok = results.filter(Boolean);
if (runs > 1 && ok.length) {
  const med = (xs) => {
    const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
    if (!s.length) return NaN;
    const h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; // an even count: the mean of the two middle values
  };
  const f = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
  const r0 = ok[0];
  console.log(`--- median of ${runs} runs: n=${r0.n}, images=${r0.images}, headless Chromium ---`);
  if (ok.length < runs) console.log(`FAILED runs: ${runs - ok.length} of ${runs} (left out of every median below)`);
  console.log(`load board: ${Math.round(med(ok.map((r) => r.fetchMs)))} ms · then first paint: ${Math.round(med(ok.map((r) => r.openMs)))} ms`);
  console.log(`with no input: js50 ${f(med(ok.map((r) => r.refresh.idle50)))}, js95 ${f(med(ok.map((r) => r.refresh.idle95)))} ms`);
  const cols = ['frames', 'p50', 'p95', 'p99', 'max', 'over16', 'js50', 'js95', 'endMax'];
  const head = { over16: '>16.7', endMax: 'endmax' };
  const w = (c) => (c === 'endMax' ? 8 : 7);
  console.log(['test'.padEnd(9), ...cols.map((c) => (head[c] || c).padStart(w(c)))].join(''));
  for (const t of r0.tests) {
    if (t.skipped) {
      console.log(`${t.name.padEnd(9)} skipped: ${t.skipped}`); // the same in every run: it depends on n and images only
      continue;
    }
    const mine = ok.map((r) => r.tests.find((x) => x.name === t.name));
    const good = mine.filter((x) => x && !x.error);
    const bad = mine.filter((x) => x?.error);
    const tail = bad.length ? `   FAILED in ${bad.length} of ${ok.length} runs: ${[...new Set(bad.map((x) => x.error))].join('; ')}` : '';
    if (!good.length) {
      console.log(`${t.name.padEnd(9)} FAILED${tail}`);
      continue;
    }
    const row = cols.map((c) => {
      const v = med(good.map((x) => x[c]));
      return (c === 'frames' ? String(Math.round(v)) : c.startsWith('over') ? f(v) + '%' : f(v)).padStart(w(c));
    });
    console.log(t.name.padEnd(9) + row.join('') + tail);
  }
  const sm = (k, mul = 1) => {
    const v = med(ok.map((r) => r.seen[k]));
    return Number.isFinite(v) ? Math.round(v * mul) : '-';
  };
  console.log(`Checks (median): pan ${sm('panned')} px · zoom down to ${sm('zoomMin', 100)}% · far pan ${sm('farPanned')} px · far zoom down to ${sm('farZoomMin', 100)}% (up to ${sm('farCards')} cards drawn) · pinch up to ${sm('pinchMax', 100)}% · drag 1 ${sm('drag1')} px · drag 100 ${sm('drag100')} px · resize +${sm('resized')} px (saved +${sm('resizeSaved')} px)`);
  console.log(`Selected for drag 100, per run: ${ok.map((r) => r.seen.selected ?? '-').join(', ')}`);
  // A board is reused only while every card is on its grid cell, so "reused" on every run after the
  // first means no run left a card moved on the demo server.
  const px = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
  console.log(`Board per run: ${ok.map((r) => (r.seed.seeded ? 'seeded' : 'reused')).join(', ')} · saved drop off by (drag 1 / drag 100), per run: ${ok.map((r) => `${px(r.seen.drag1Saved)}/${px(r.seen.drag100Saved)}`).join(', ')} px`);
}
if (failures.length) {
  console.log(`\nBENCH FAILED (${failures.length}):\n  ${failures.join('\n  ')}`);
  process.exitCode = 1;
} else console.log('\nBENCH OK: every run and every gesture check passed');
