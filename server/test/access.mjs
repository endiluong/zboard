// Passwords, roles, ownership and history, against throwaway servers started from this checkout (free
// ports, temporary data folders), so it never touches a running ZBoard.
//   node server/test/access.mjs
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-access-'));
const PW = { master: 'master-password-1', assistant: 'assistant-password-1', other: 'assistant-password-2', visitor: 'visitor-password-1' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let fails = 0;
const check = (ok, name, extra) => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ` (${typeof extra === 'string' ? extra : JSON.stringify(extra)})`}`);
};

// ---------- servers ----------
const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
const running = new Set();
async function start(dir, env = {}) {
  const port = await freePort();
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(APP_PASSWORD|GOOGLE_|DATA_DIR|BACKUP_|PORT)/.test(k)));
  const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/index.js'], {
    cwd: SERVER,
    env: { ...clean, PORT: port, DATA_DIR: path.join(TMP, dir), BACKUP_DIR: path.join(TMP, dir + '-backup'), BACKUP_AUTO: 'off', CLEANUP_CRON: 'off', ...env },
  });
  const s = { url: `http://localhost:${port}`, log: '', proc };
  proc.stdout.on('data', (d) => (s.log += d));
  proc.stderr.on('data', (d) => (s.log += d));
  running.add(proc);
  const exited = new Promise((r) => proc.on('exit', r));
  exited.then(() => running.delete(proc));
  s.stop = async () => {
    proc.kill();
    await exited;
  };
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw new Error('server stopped: ' + s.log);
    if (await fetch(s.url + '/api/me').then(() => true, () => false)) return s;
    await sleep(100);
  }
  throw new Error('server did not answer: ' + s.log);
}

const login = (s, password) => fetch(s.url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
const client = (s, headers) => async (method, p, body) => {
  const raw = body instanceof Uint8Array;
  const res = await fetch(s.url + p, {
    method,
    headers: { ...headers, ...(body === undefined ? {} : { 'content-type': raw ? 'image/png' : 'application/json' }) },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, body: json, text };
};
async function signIn(s, password) {
  const res = await login(s, password);
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status}`);
  const c = client(s, { cookie: res.headers.get('set-cookie').split(';')[0] });
  c.cookie = res.headers.get('set-cookie').split(';')[0];
  return c;
}
const bearer = (s, token) => client(s, { authorization: `Bearer ${token}` });
const makeKey = async (m, role, password) => (await m('POST', '/api/keys', { password, role })).body.key;
const note = (html, extra = {}) => ({ type: 'note', x: 10, y: 10, data: { html }, ...extra });
const add = async (c, board, card) => (await c('POST', `/api/boards/${board}/cards`, card)).body.card;
const cardOn = async (c, board, id) => (await c('GET', `/api/boards/${board}`)).body.cards.find((x) => x.id === id);

// ---------- every route has a decision ----------
// Who may use it: V everybody, A assistant and master, M master only.
const ROUTES = {
  'post /api/logout': 'V', 'get /api/me': 'V', 'get /api/token': 'V', 'post /api/token/rotate': 'M',
  'get /api/keys': 'M', 'post /api/keys': 'M', 'patch /api/keys/:id': 'M', 'delete /api/keys/:id': 'M',
  'get /api/history': 'M', 'delete /api/history': 'M',
  'get /api/boards': 'V', 'get /api/boards/:id': 'V', 'patch /api/boards/:id': 'A',
  'post /api/boards/:id/cards': 'A', 'patch /api/cards': 'A', 'post /api/cards/delete': 'M', 'post /api/restore': 'M',
  'post /api/boards/:id/arrows': 'A', 'patch /api/arrows/:id': 'A', 'delete /api/arrows/:id': 'M',
  'post /api/upload': 'A', 'post /api/import/milanote': 'M', 'get /api/link-preview': 'M', 'post /api/upload-url': 'M',
  'get /api/files/:id/info': 'V', 'get /api/files/:id/render': 'V', 'get /api/cards/:id/render': 'V', 'post /api/files/:id/preview': 'A',
  'get /files/:id': 'V', 'get /files/:id/thumb': 'V', 'get /files/:id/${name}': 'V',
  'get /api/clips': 'M', 'get /api/boards/:id/clips': 'M', 'post /api/clips': 'M', 'post /api/clips/:id/place': 'M', 'patch /api/clips/:id': 'M', 'delete /api/clips/:id': 'M',
  'get /api/extension.zip': 'M', 'get /api/search': 'V', 'get /api/tags': 'V', 'get /api/labels': 'V', 'get /api/stats': 'M',
  'get /api/export/:boardId': 'M', 'get /api/drive': 'M', 'post /api/drive/connect': 'M', 'post /api/drive/disconnect': 'M', 'post /api/drive/sync': 'M', 'post /api/drive/restore': 'M',
  'get /api/cleanup': 'M', 'post /api/cleanup': 'M', 'post /api/cleanup/check': 'M', 'post /api/cleanup/remove': 'M',
  'get /api/backup': 'M', 'post /api/backup': 'M', 'patch /api/backup': 'M', 'get /api/events': 'V',
  'post /api/uploads': 'A', 'get /api/uploads': 'A', 'get /api/uploads/:id': 'A', 'put /api/uploads/:id/pieces/:n': 'A', 'post /api/uploads/:id/finish': 'A', 'delete /api/uploads/:id': 'A',
};
const status = async (s, cookie, method, p) => {
  const stop = new AbortController();
  const res = await fetch(s.url + p, { method, headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json' }, body: ['GET', 'HEAD'].includes(method) ? undefined : '{}', signal: stop.signal });
  stop.abort(); // the event stream never ends by itself
  return res.status;
};
async function routes(s, who) {
  const found = new Set();
  for (const f of ['index.js', 'uploads.js']) {
    const src = fs.readFileSync(path.join(SERVER, 'src', f), 'utf8');
    for (const m of src.matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*(['`])(\/(?:api|files)\/.*?)\2/g)) if (m[3] !== '/api/login') found.add(`${m[1]} ${m[3]}`);
  }
  check(found.size > 50, 'routes were found in the code', found.size);
  const missing = [...found].filter((r) => !ROUTES[r]);
  check(!missing.length, 'every route has a decision in this test', missing);
  check(Object.keys(ROUTES).every((r) => found.has(r)), 'and the list has no routes that are gone', Object.keys(ROUTES).filter((r) => !found.has(r)));

  const wrong = [];
  await Promise.all(
    Object.entries(ROUTES).map(async ([r, level]) => {
      const [m, p] = r.split(' ');
      const method = m.toUpperCase();
      const url = p.replace('${name}', 'mini').replace(/:\w+/g, 'nothing-here');
      if ((await status(s, null, method, url)) !== 401) wrong.push(`${r}: open without a password`);
      for (const [role, ok] of [['visitor', level === 'V'], ['assistant', level !== 'M']]) {
        if (p === '/api/logout') continue;
        // A 403 with nothing-here in the address could also be an ownership check, but those find no row first.
        const st = await status(s, who[role].cookie, method, url);
        if ((st !== 403) !== ok) wrong.push(`${r}: ${role} got ${st}`);
        if (st === 401 || st >= 500) wrong.push(`${r}: ${role} got ${st}`);
      }
    })
  );
  check(!wrong.length, 'each role can use exactly its own routes', wrong);

  const sneaky = [];
  for (const [method, p] of [['HEAD', '/api/backup'], ['GET', '/api/backup/'], ['GET', '/API/Backup'], ['GET', '/api/%62ackup'], ['GET', '/api//backup'], ['GET', '/api/boards/../backup'], ['DELETE', '/API/Arrows/nothing-here'], ['HEAD', '/api/export/root'], ['GET', '/Api/keys/']]) {
    for (const role of ['visitor', 'assistant']) {
      const st = await status(s, who[role].cookie, method, p);
      if (st !== 403 && st !== 404) sneaky.push(`${method} ${p}: ${role} got ${st}`);
    }
  }
  check(!sneaky.length, 'other spellings of an address open nothing', sneaky);
}

// ---------- what a key may change ----------
async function ownership(s, { master, assistant, other, visitor }) {
  const mine = await add(master, 'root', note('master text', { data: { html: 'master text', labels: ['keep'] } }));
  const his = await add(assistant, 'root', note(''));
  check(his.owner_id && !mine.owner_id, 'a card remembers the key that made it; null is master');
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: his.id, data: { html: 'written' } }] })).body.cards[0].data.html === 'written', 'an assistant makes a note and then fills it in');
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: his.id, x: 99 }] })).body.cards[0].x === 99, 'and moves it');

  const before = JSON.stringify(await cardOn(master, 'root', mine.id));
  const hisBefore = JSON.stringify(await cardOn(master, 'root', his.id));
  for (const [what, patch] of [['text', { data: { html: '' } }], ['place', { x: 500 }], ['board', { board_id: 'root', y: 1 }], ['labels', { data: { labels: ['keep', 'new'] } }], ['colour', { color: 'blue' }], ['owner', { owner_id: his.owner_id }]]) {
    check((await assistant('PATCH', '/api/cards', { cards: [{ id: mine.id, ...patch }] })).status === 403, `an assistant can't change master's card: ${what}`);
  }
  check((await other('PATCH', '/api/cards', { cards: [{ id: his.id, x: 1 }] })).status === 403, "an assistant can't change another assistant's card");
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: his.id, x: 5 }, { id: mine.id, x: 5 }] })).status === 403, 'one card that is not its own refuses the whole batch');
  check(JSON.stringify(await cardOn(master, 'root', mine.id)) === before && JSON.stringify(await cardOn(master, 'root', his.id)) === hisBefore, 'and after all that nothing has changed');
  check((await visitor('POST', '/api/boards/root/cards', note('x'))).status === 403, "a visitor can't add a card");

  const faked = await add(other, 'root', note('x', { owner_id: his.owner_id, created_by: his.owner_id }));
  check(faked.owner_id !== his.owner_id && faked.owner_id, "the owner can't be chosen in the request");

  // Master's edit makes it master's; a move does not.
  await master('PATCH', '/api/cards', { cards: [{ id: his.id, x: 7 }] });
  check((await cardOn(master, 'root', his.id)).owner_id === his.owner_id, 'master moving a card leaves it with its maker');
  await master('PATCH', '/api/cards', { cards: [{ id: his.id, data: { html: 'master wrote here' } }] });
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: his.id, data: { html: '' } }] })).status === 403, "master's edit makes it master's: the assistant can't write over it");

  // Boards
  const board = await add(assistant, 'root', { type: 'board', title: 'Bot board' });
  const masterBoard = await add(master, 'root', { type: 'board', title: 'Master board' });
  check((await assistant('PATCH', `/api/boards/${board.data.boardId}`, { title: 'Renamed' })).status === 200, 'an assistant renames its own board');
  for (const id of ['root', masterBoard.data.boardId]) check((await assistant('PATCH', `/api/boards/${id}`, { title: 'Hm' })).status === 403, `but not ${id === 'root' ? 'Home' : "master's"}`);
  await add(master, masterBoard.data.boardId, note('inside'));
  const copy = await add(assistant, 'root', { type: 'board', copyFrom: masterBoard.data.boardId });
  const inCopy = (await assistant('GET', `/api/boards/${copy.data.boardId}`)).body.cards[0];
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: inCopy.id, x: 321 }] })).status === 200, 'it can copy a board and arrange the copy');
  check((await master('GET', `/api/boards/${masterBoard.data.boardId}`)).body.cards[0].x === 10, 'which leaves the original as it was');
  const trick = await add(assistant, 'root', note('x', { data: { boardId: 'root' } }));
  check((await assistant('PATCH', '/api/boards/root', { title: 'Hm' })).status === 403 && trick, "a card that names Home as its board doesn't give it Home");

  await master('PATCH', `/api/boards/${board.data.boardId}`, { data: { clipper: false } });
  check((await assistant('PATCH', `/api/boards/${board.data.boardId}`, { title: 'Bot board' })).status === 200, "hiding a board from the Clipper's list leaves it with its maker");
  await master('PATCH', `/api/boards/${board.data.boardId}`, { title: 'By master' });
  check((await assistant('PATCH', `/api/boards/${board.data.boardId}`, { title: 'Hm' })).status === 403, "renaming it makes it master's");

  // Columns and arrows
  const col = await add(assistant, 'root', { type: 'column', data: { title: 'Bot column' } });
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: col.id, x: 50 }] })).status === 200, 'it moves its own column');
  await add(master, 'root', note('in the column', { column_id: col.id }));
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: col.id, board_id: board.data.boardId }] })).status === 403, "but not with master's card inside");
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: col.id, data: { title: 'New title' } }] })).status === 200, 'though it can still rename it');
  const a1 = await add(assistant, 'root', note('one'));
  const masterArrow = (await master('POST', '/api/boards/root/arrows', { from_card: a1.id, to_card: mine.id })).body.arrow;
  check((await assistant('PATCH', '/api/cards', { cards: [{ id: a1.id, board_id: board.data.boardId }] })).status === 409, "a move that would delete master's arrow is refused");
  check((await cardOn(master, 'root', a1.id)) && (await master('GET', '/api/boards/root')).body.arrows.some((a) => a.id === masterArrow.id), 'and the card and the arrow are still there');
  check((await assistant('PATCH', `/api/arrows/${masterArrow.id}`, { label: 'x' })).status === 403, "it can't change master's arrow");
  const arrow = (await assistant('POST', '/api/boards/root/arrows', { from_card: mine.id, to_card: a1.id })).body.arrow;
  check((await assistant('PATCH', `/api/arrows/${arrow.id}`, { label: 'mine' })).body.arrow?.label === 'mine', 'it makes and changes its own arrow');
  await master('PATCH', `/api/arrows/${arrow.id}`, { label: 'by master' });
  check((await assistant('PATCH', `/api/arrows/${arrow.id}`, { label: 'x' })).status === 403, "until master changes it: then it is master's");

  // Links
  const bad = ['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'java\nscript:alert(1)', 'http', 5];
  const tries = await Promise.all(bad.flatMap((url) => [assistant('POST', '/api/boards/root/cards', { type: 'link', data: { url } }), assistant('POST', '/api/boards/root/cards', { type: 'image', data: { source_url: url } })]));
  check(tries.every((r) => r.status === 400), 'only web addresses as links, when made', tries.map((r) => r.status));
  const link = await add(assistant, 'root', { type: 'link', data: { url: 'https://example.com/a' } });
  check(link && (await assistant('PATCH', '/api/cards', { cards: [{ id: link.id, data: { url: 'javascript:alert(1)' } }] })).status === 400, 'and when changed');

  // Delete and undo still work for master, with the owner kept.
  const snap = (await master('POST', '/api/cards/delete', { ids: [a1.id] })).body.snapshot;
  await master('POST', '/api/restore', { snapshot: snap });
  check((await cardOn(master, 'root', a1.id))?.owner_id === a1.owner_id, 'undoing a delete brings the owner back too');
  delete snap.cards[0].owner_id;
  await master('POST', '/api/cards/delete', { ids: [a1.id] });
  check((await master('POST', '/api/restore', { snapshot: snap })).body.cards?.length === 1, 'a snapshot from an older ZBoard can still be restored');
}

// ---------- uploads and previews ----------
async function uploads(s, { master, assistant, other }) {
  const bytes = crypto.randomBytes(1000);
  const up = (await assistant('POST', '/api/uploads', { name: 'a.bin', size: 1000, owner: null })).body.upload;
  check(up && !('owner' in up), 'an assistant starts an upload');
  check((await other('GET', '/api/uploads')).body.uploads.length === 0 && (await master('GET', '/api/uploads')).body.uploads.length === 1, 'another assistant does not see it; master does');
  const p = `/api/uploads/${up.id}`;
  const refused = await Promise.all([other('GET', p), other('PUT', p + '/pieces/0', bytes), other('POST', p + '/finish', {}), other('DELETE', p)]);
  check(refused.every((r) => r.status === 404), "nor can it send, finish or delete it", refused.map((r) => r.status));
  await assistant('PUT', p + '/pieces/0', bytes);
  check((await assistant('POST', p + '/finish', {})).body.file?.size === 1000, 'its own upload finishes');
  check((await other('POST', p + '/finish', {})).status === 404, 'and the finished file is not handed to another key');

  const form = new FormData();
  form.append('file', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'a.pdf');
  const pdf = (await (await fetch(s.url + '/api/upload', { method: 'POST', headers: { cookie: master.cookie }, body: form })).json()).file;
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 20, height: 30, channels: 3, background: '#336699' } }).png().toBuffer();
  check((await assistant('POST', `/api/files/${pdf.id}/preview`, png)).status === 200, 'an assistant gives a file its first preview');
  check((await assistant('POST', `/api/files/${pdf.id}/preview`, png)).status === 409, "but can't replace one");
  check((await master('POST', `/api/files/${pdf.id}/preview`, png)).status === 200, 'master can');
}

// ---------- history ----------
async function history(s, { master, assistant }) {
  const all = async () => (await master('GET', '/api/history')).body.history;
  const last = async () => (await all())[0];
  const card = await add(assistant, 'root', note('first words'));
  let h = await last();
  check(h.action === 'create' && h.ref === card.id && h.who_name === 'Assistant 1' && h.title === 'first words', 'history: who made which card', h);
  await assistant('PATCH', '/api/cards', { cards: [{ id: card.id, x: 77, y: 10 }] });
  h = await last();
  check(h.action === 'move' && JSON.stringify(h.changes) === '{"x":[10,77]}', 'history: a move, from where to where', h);
  await master('PATCH', '/api/cards', { cards: [{ id: card.id, data: { html: 'second words', labels: ['a'] } }] });
  h = await last();
  check(h.action === 'edit' && h.who === null && h.who_name === 'Master' && JSON.stringify(h.changes['data.html']) === '["first words","second words"]' && h.changes.owner_id, 'history: an edit, old and new text, and the change of owner', h);
  const count = (await all()).length;
  await master('PATCH', '/api/cards', { cards: [{ id: card.id, x: 77 }] });
  await assistant('PATCH', '/api/cards', { cards: [{ id: card.id, x: 1 }] });
  check((await all()).length === count, 'history: nothing for a change that changed nothing, or was refused');

  const b = await add(master, 'root', { type: 'board', title: 'Trip' });
  const two = (await master('POST', `/api/boards/${b.data.boardId}/cards`, { cards: [note('p'), note('q')] })).body.cards;
  await master('PATCH', '/api/cards', { cards: two.map((c) => ({ id: c.id, board_id: 'root' })) });
  let rows = (await all()).slice(0, 2);
  check(rows.every((r) => r.action === 'move' && r.changes.board_id[0] === b.data.boardId && r.changes.board_id[1] === 'root') && rows[0].batch === rows[1].batch, 'history: cards moved together share one batch, with both boards', rows);
  const snap = (await master('POST', '/api/cards/delete', { ids: [b.id, two[0].id] })).body.snapshot;
  rows = (await all()).slice(0, 2);
  check(rows.every((r) => r.action === 'delete') && rows.some((r) => r.changes['data.html']?.[0] === 'p'), 'history: a delete keeps what was there', rows);
  await master('POST', '/api/restore', { snapshot: snap });
  check((await last()).action === 'restore', 'history: and the undo is noted');
  await master('PATCH', `/api/boards/${b.data.boardId}`, { title: 'Holiday' });
  check(JSON.stringify((await last()).changes.title) === '["Trip","Holiday"]', 'history: a board renamed');

  const clip = (await master('POST', '/api/clips', { kind: 'text', text: 'saved words' })).body.clip;
  await master('POST', `/api/clips/${clip.id}/place`, { board_id: 'root' });
  rows = (await all()).slice(0, 3);
  check(rows[0].action === 'create' && rows[1].action === 'place' && rows[2].action === 'create' && rows[2].kind === 'clip', 'history: a saved item saved, then placed', rows.map((r) => r.action));

  const big = { type: 'drawing', data: { vw: 10, vh: 10, strokes: [{ c: '#000000', s: 2, p: Array(15000).fill(123.4) }] } };
  await add(master, 'root', big);
  check((await last()).changes['data.strokes'][1].too_big > 60000, 'history: a very large value is noted by its size');

  const first = (await master('GET', '/api/history')).body;
  check(first.days === 90 && first.boards.root === 'Home', 'history: comes with the board names');
  const older = (await master('GET', `/api/history?before=${first.history[3].id}`)).body.history;
  check(older[0].id === first.history[4].id, 'history: older entries follow on');
}

// ---------- keys ----------
async function keys(s, { master }) {
  const refusals = await Promise.all([
    master('POST', '/api/keys', { role: 'master', password: 'a-long-password-9' }),
    master('POST', '/api/keys', { role: 'assistant', password: 'short' }),
    master('POST', '/api/keys', { role: 'constructor', password: 'a-long-password-9' }),
    master('POST', '/api/keys', { role: 'assistant', password: PW.master }),
    master('POST', '/api/keys', { role: 'visitor', password: PW.assistant }),
  ]);
  check(refusals.map((r) => r.status).join() === '400,400,400,409,409', 'no master keys, short passwords or used passwords', refusals.map((r) => r.status));

  const key = await makeKey(master, 'assistant', 'temporary-password-1');
  const c = await signIn(s, 'temporary-password-1');
  const token = (await c('GET', '/api/token')).body.token;
  const main = (await master('GET', '/api/token')).body.token;
  check(token.startsWith('zbk.') && token !== main, "a key's token is its own, not the main one");
  check((await bearer(s, token)('GET', '/api/me')).body.role === 'assistant' && (await bearer(s, token)('GET', '/api/backup')).status === 403, 'and works only with its role');
  check((await bearer(s, token.slice(4))('GET', '/api/me')).status === 401 && (await bearer(s, token.slice(0, -2) + 'xx')('GET', '/api/me')).status === 401, 'a changed token is refused');
  const viaMain = bearer(s, main);
  check((await viaMain('GET', '/api/stats')).status === 200 && (await viaMain('POST', '/api/keys', { role: 'assistant', password: 'a-long-password-9' })).status === 403 && (await viaMain('DELETE', '/api/history')).status === 403, "the main token works, but can't make passwords or clear the history");

  const card = await add(c, 'root', note('temp'));
  const open = async (cookie) => {
    const res = await fetch(s.url + '/api/events?board=root', { headers: { cookie } });
    const st = { text: '', ended: false };
    (async () => {
      try {
        for await (const d of res.body) st.text += Buffer.from(d).toString();
      } catch {}
      st.ended = true;
    })();
    return st;
  };
  const [stream, masterStream] = [await open(c.cookie), await open(master.cookie)];
  await master('POST', '/api/clips', { kind: 'text', text: 'private clip' });
  await add(master, 'root', note('for everybody'));
  await sleep(200);
  check(masterStream.text.includes('private clip') && stream.text.includes('for everybody') && !stream.text.includes('private clip'), "a key's live stream has cards but not master's saved items");

  // A new password: old devices out, but it still owns its cards.
  check((await master('PATCH', `/api/keys/${key.id}`, { password: 'temporary-password-2' })).status === 200, 'master gives a key a new password');
  await sleep(200);
  check(stream.ended && !masterStream.ended, 'its live stream is closed, others stay open');
  check((await c('GET', '/api/me')).status === 401 && (await bearer(s, token)('GET', '/api/me')).status === 401 && (await login(s, 'temporary-password-1')).status === 401, 'the old password, cookie and token stop working');
  const c2 = await signIn(s, 'temporary-password-2');
  check((await c2('PATCH', '/api/cards', { cards: [{ id: card.id, x: 3 }] })).status === 200, 'with the new password it still owns its cards');
  check((await master('PATCH', `/api/keys/${key.id}`, { name: 'Kitchen bot' })).body.key.name === 'Kitchen bot', 'a key can be renamed');
  const s2 = await open(c2.cookie);
  await master('DELETE', `/api/keys/${key.id}`);
  await sleep(200);
  check(s2.ended && (await c2('GET', '/api/me')).status === 401 && (await login(s, 'temporary-password-2')).status === 401, 'a removed key is out at once');

  const text = (await master('GET', '/api/history')).text + (await master('GET', '/api/keys')).text + s.log;
  check(!/scrypt\./.test(text) && !text.includes('temporary-password') && !Object.values(PW).some((p) => text.includes(p)), 'no password or hash in an answer, the history or the log');
  check(/"kind":"key"/.test(text) && text.includes('Kitchen bot'), 'but the history says which keys were made and removed');
}

// ---------- the master password ----------
async function masterPassword() {
  const script = (input) => spawnSync(process.execPath, [path.join(SERVER, 'scripts', 'hash-password.js')], { input, encoding: 'utf8' });
  const made = script(PW.master + '\n');
  const again = script(PW.master + '\n');
  const hash = made.stdout.trim().replace('APP_PASSWORD_HASH=', '');
  check(/^APP_PASSWORD_HASH=scrypt\.[\w-]+\.[\w-]+$/.test(made.stdout.trim()) && made.stdout !== again.stdout, 'the script makes the .env line, with a new salt each time', made.stdout + made.stderr);
  check(script('short\n').status === 1 && !(made.stdout + made.stderr).includes(PW.master), 'it refuses a short password and never shows it');

  let s = await start('pw', { APP_PASSWORD: PW.master });
  check(/plain text/.test(s.log), 'a plain APP_PASSWORD still works, with a hint in the log');
  let m = await signIn(s, PW.master);
  const main = (await m('GET', '/api/token')).body.token;
  await makeKey(m, 'assistant', PW.assistant);
  const a = await signIn(s, PW.assistant);
  await s.stop();

  // Same password after a restart: still signed in.
  s = await start('pw', { APP_PASSWORD: PW.master });
  check((await client(s, { cookie: m.cookie })('GET', '/api/me')).status === 200, 'a restart signs nobody out');
  // The cookie of versions before roles.
  const db = new DatabaseSync(path.join(TMP, 'pw', 'zboard.db'));
  const secret = db.prepare("SELECT value FROM meta WHERE key = 'session_secret'").get().value;
  db.close();
  const sig = crypto.createHmac('sha256', secret).update('v1').digest('base64').replace(/=+$/, '');
  check((await client(s, { cookie: 'zb_session=' + encodeURIComponent(`s:v1.${sig}`) })('GET', '/api/me')).status === 401, "the old kind of cookie doesn't work any more");
  await s.stop();

  // The hash wins over a plain password that is still there, and a new password ends old sessions (#49).
  s = await start('pw', { APP_PASSWORD: 'left-over-password', APP_PASSWORD_HASH: hash });
  check((await login(s, PW.master)).status === 200 && (await login(s, 'left-over-password')).status === 401 && (await login(s, hash)).status === 401, 'sign-in checks the hash; the hash itself is no password');
  check((await client(s, { cookie: m.cookie })('GET', '/api/me')).status === 401, 'changing the master password signs its devices out');
  check((await client(s, { cookie: a.cookie })('GET', '/api/me')).status === 200 && (await bearer(s, main)('GET', '/api/stats')).status === 200, 'but not the other keys, the extension or the CLI');
  await s.stop();

  const bad = await Promise.all([{ APP_PASSWORD_HASH: 'not-a-hash' }, {}].map((env) => start('pw-bad', env).then(() => 'started', (e) => e.message)));
  check(/not a hash/.test(bad[0]) && /No password is set/.test(bad[1]), 'the server refuses to start with a broken hash or no password', bad);
}

// ---------- a database from before this version ----------
async function oldDatabase() {
  let s = await start('old', { APP_PASSWORD: PW.master });
  let m = await signIn(s, PW.master);
  const card = await add(m, 'root', note('from before'));
  await s.stop();
  const db = new DatabaseSync(path.join(TMP, 'old', 'zboard.db'));
  db.exec('ALTER TABLE cards DROP COLUMN owner_id; ALTER TABLE arrows DROP COLUMN owner_id; DROP TABLE history;');
  db.close();
  s = await start('old', { APP_PASSWORD: PW.master });
  m = await signIn(s, PW.master);
  await makeKey(m, 'assistant', PW.assistant);
  const a = await signIn(s, PW.assistant);
  check((await cardOn(m, 'root', card.id)).data.html === 'from before' && (await a('PATCH', '/api/cards', { cards: [{ id: card.id, x: 1 }] })).status === 403, "an older database opens, and its cards are master's");
  await s.stop();
}

// ---------- Google Drive restore ----------
async function driveRestore() {
  const port = await freePort();
  const mock = spawn(process.execPath, [path.join(SERVER, '..', 'e2e', 'mock-google.mjs')], { env: { ...process.env, MOCK_PORT: port }, stdio: 'ignore' });
  running.add(mock);
  const google = `http://localhost:${port}`;
  const s = await start('drive', { APP_PASSWORD: PW.master, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_OAUTH_BASE: google, GOOGLE_API_BASE: google });
  const m = await signIn(s, PW.master);
  const gone = await makeKey(m, 'assistant', PW.assistant);
  await add(m, 'root', note('in the backup'));
  await m('POST', '/api/drive/connect');
  for (let i = 0; i < 60 && !(await m('GET', '/api/drive')).body.connected; i++) await sleep(250);
  const sync = await m('POST', '/api/drive/sync');
  await m('DELETE', `/api/keys/${gone.id}`);
  await makeKey(m, 'visitor', PW.visitor);
  await add(m, 'root', note('after the backup'));
  const restored = await m('POST', '/api/drive/restore');
  const cards = (await m('GET', '/api/boards/root')).body.cards;
  check(sync.status === 200 && restored.status === 200 && cards.length === 1, 'Drive restore puts the older board back', [sync.body, restored.body, cards?.length]);
  check((await login(s, PW.assistant)).status === 401 && (await login(s, PW.visitor)).status === 200, 'a removed key stays removed, and a newer one stays');
  const h = (await m('GET', '/api/history')).body.history;
  check(h[0].action === 'restore' && h.filter((r) => r.title === 'after the backup').length === 1 && h.filter((r) => r.title === 'in the backup').length === 1, 'the history goes on across the restore', h.map((r) => `${r.action} ${r.title}`));
  await s.stop();
  mock.kill();
}

// The main group shares one server; the others have their own and run at the same time.
async function main() {
  const s = await start('main', { APP_PASSWORD: PW.master });
  const master = await signIn(s, PW.master);
  await makeKey(master, 'assistant', PW.assistant);
  await makeKey(master, 'assistant', PW.other);
  await makeKey(master, 'visitor', PW.visitor);
  const who = { master, assistant: await signIn(s, PW.assistant), other: await signIn(s, PW.other), visitor: await signIn(s, PW.visitor) };
  check((await who.visitor('GET', '/api/me')).body.role === 'visitor' && (await master('GET', '/api/me')).body.role === 'master', 'each password signs in with its role');
  check((await login(s, 'wrong-password-123')).status === 401 && (await login(s, { $ne: 1 })).status === 401, 'a wrong password is refused');
  await uploads(s, who);
  await routes(s, who);
  await ownership(s, who);
  await history(s, who);
  await keys(s, who);
  check((await master('DELETE', '/api/history')).status === 200 && (await master('GET', '/api/history')).body.history.map((r) => r.action).join() === 'clear', 'clearing the history leaves a note that it was cleared');
  await s.stop();
}

try {
  const results = await Promise.allSettled([main(), masterPassword(), oldDatabase(), driveRestore()]);
  for (const r of results) if (r.status === 'rejected') check(false, 'a group of checks stopped', r.reason?.stack || String(r.reason));
} finally {
  for (const p of running) p.kill();
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`FAILS=${fails}`);
process.exit(fails ? 1 : 0);
