// Files are served when the data folder sits under a dot folder (~/.local/share/zboard, ~/.zeview/runs/...),
// and a request can still not reach anything outside the file folders. Runs its own throwaway server from
// this checkout on a free port, with a temporary data folder.
//   node server/test/dot-path.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-dot-path-'));
const DATA = path.join(TMP, '.hidden', 'app-data'); // the dot folder is above the data folder
const PW = 'dot-path-password-1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let fails = 0;
const check = (ok, name, extra) => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ` (${extra})`}`);
};

const port = await new Promise((resolve) => {
  const s = net.createServer().listen(0, () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(APP_PASSWORD|GOOGLE_|DATA_DIR|BACKUP_|PORT)/.test(k)));
const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/index.js'], {
  cwd: SERVER,
  env: { ...env, PORT: port, APP_PASSWORD: PW, DATA_DIR: DATA, BACKUP_DIR: path.join(TMP, '.hidden', 'backup'), BACKUP_AUTO: 'off', CLEANUP_CRON: 'off' },
});
let log = '';
proc.stdout.on('data', (d) => (log += d));
proc.stderr.on('data', (d) => (log += d));
const url = `http://localhost:${port}`;
try {
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    if (proc.exitCode !== null) throw new Error('server stopped: ' + log);
    up = await fetch(url + '/api/me').then(() => true, () => false);
    if (!up) await sleep(100);
  }
  if (!up) throw new Error('server did not answer: ' + log);
  const cookie = (await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) })).headers.get('set-cookie').split(';')[0];
  const get = (p) => fetch(url + p, { headers: { cookie } });

  const png = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 200, g: 60, b: 60 } } }).png().toBuffer();
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'red.png');
  const file = (await (await fetch(url + '/api/upload', { method: 'POST', headers: { cookie }, body: fd })).json()).file;
  check(file?.id && fs.existsSync(path.join(DATA, 'files', file.id + file.ext)), 'the upload is stored under the dot folder', JSON.stringify(file));

  for (const p of ['', '?original=1', '/thumb', '/mini', '/micro']) {
    const r = await get(`/files/${file.id}${p}`);
    const body = Buffer.from(await r.arrayBuffer());
    check(r.status === 200 && body.length > 50, `GET /files/<id>${p} serves the file`, `${r.status}, ${body.length} bytes`);
  }

  // A secret next to the data folder, inside the dot folder, and one in the data folder itself. These
  // paths go out as written (http.request; fetch() would resolve ../ and turn /files/.. into /, which the
  // web app answers when web/dist is built). None may reach a file: each must be refused (4xx) with
  // neither secret in the body, whether or not web/dist exists.
  fs.writeFileSync(path.join(TMP, '.hidden', 'secret.txt'), 'secret-in-dot-folder');
  fs.writeFileSync(path.join(DATA, 'secret.txt'), 'secret-in-data-folder');
  const raw = (p) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: 'localhost', port, path: p, headers: { cookie } }, (r) => {
        let body = '';
        r.setEncoding('latin1');
        r.on('data', (d) => (body += d));
        r.on('end', () => resolve({ status: r.statusCode, body }));
      });
      req.on('error', reject);
      req.end();
    });
  for (const p of [
    '/files/..',
    '/files/../secret.txt',
    '/files/../../secret.txt',
    '/files/../../../.hidden/secret.txt',
    '/files/..%2Fsecret.txt',
    '/files/..%2F..%2Fsecret.txt',
    '/files/%2e%2e%2fsecret.txt',
    '/files/%2e%2e/secret.txt',
    '/files/.hidden',
    '/files/x/../../secret.txt',
    `/files/${file.id}/../../secret.txt`,
    `/files/${file.id}%2F..%2F..%2Fsecret.txt`,
    `/files/.${file.id}`,
    `/files/${file.id}.png`,
  ]) {
    const r = await raw(p);
    check(r.status >= 400 && r.status < 500 && !r.body.includes('secret-in'), `${p} is refused`, `${r.status} ${r.body.slice(0, 60)}`);
  }
} finally {
  proc.kill();
  await new Promise((r) => (proc.exitCode !== null ? r() : proc.on('exit', r)));
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`FAILS=${fails}`);
process.exitCode = fails ? 1 : 0;
