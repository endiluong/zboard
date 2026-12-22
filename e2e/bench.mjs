// Speed bench in headless Chromium: the demo build's ?bench=1 page (web/src/bench.js), served the way
// GitHub Pages serves it (under /zboard/), with the same numbers a real device shows. For trends
// between PRs only: headless Chromium has no real screen, so its frame times aren't a device's.
// Needs the demo build: (cd web && node demo/build.mjs). No ZBoard server.
//   node e2e/bench.mjs [n=10000] [images=n/10] [runs=1]     e.g. node e2e/bench.mjs n=1000 runs=3
//   node e2e/bench.mjs serve      only serve the build at http://localhost:4250/zboard/ (for a real
//                                 browser: open ?bench=1 there; Ctrl+C to stop). See docs/perf-baseline.md.
// Env: DEMO_DIR (another build), BENCH_PORT (default 4250), PW (playwright-core path), PW_CHANNEL.
// With runs > 1 the page is reloaded for each run (the seeded board is kept) and the median of each
// number is printed at the end.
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
try {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  for (let i = 0; i < runs; i++) {
    await page.goto(url);
    await page.waitForFunction(() => window.__bench?.done, null, { timeout: 15 * 60 * 1000, polling: 500 });
    const b = await page.evaluate(() => ({ text: window.__bench.text, result: window.__bench.result, error: window.__bench.error }));
    if (b.error) throw new Error(b.error);
    console.log(`--- run ${i + 1} of ${runs} (headless Chromium, not a real device) ---\n${b.text}\n`);
    results.push(b.result);
  }
} finally {
  await browser.close();
  server.close();
}

if (results.length > 1) {
  const med = (xs) => {
    const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
    return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN;
  };
  const f = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
  const r0 = results[0];
  console.log(`--- median of ${results.length} runs: n=${r0.n}, images=${r0.images}, headless Chromium ---`);
  console.log(`open → first paint: ${Math.round(med(results.map((r) => r.openMs)))} ms`);
  const cols = ['frames', 'p50', 'p95', 'p99', 'max', 'over16', 'over8', 'js50', 'js95'];
  console.log(['test'.padEnd(9), ...cols.map((c) => (c === 'over16' ? '>16.7' : c === 'over8' ? '>8.3' : c).padStart(7))].join(''));
  for (const t of r0.tests) {
    const all = results.map((r) => r.tests.find((x) => x.name === t.name)).filter((x) => x && !x.error);
    if (!all.length) {
      console.log(`${t.name.padEnd(9)} failed`);
      continue;
    }
    const row = cols.map((c) => {
      const v = med(all.map((x) => x[c]));
      return (c === 'frames' ? String(v) : c.startsWith('over') ? f(v) + '%' : f(v)).padStart(7);
    });
    console.log(t.name.padEnd(9) + row.join(''));
  }
}
