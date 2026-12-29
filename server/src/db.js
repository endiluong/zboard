// Schema and data access for boards, cards, arrows, files and meta.
import crypto from 'node:crypto';
import { openDatabase } from './sqlite.js';

export const CARD_TYPES = new Set(['note', 'todo', 'image', 'link', 'board', 'column', 'drawing', 'color', 'file']);
export const newId = () => crypto.randomBytes(9).toString('base64url');
export const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(s);

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS boards (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  color TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS boards_parent ON boards(parent_id);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  w REAL,
  h REAL,
  z INTEGER NOT NULL DEFAULT 0,
  color TEXT,
  column_id TEXT,
  sort REAL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cards_board ON cards(board_id);
CREATE INDEX IF NOT EXISTS cards_column ON cards(column_id);
CREATE TABLE IF NOT EXISTS arrows (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  from_card TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  to_card TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  label TEXT,
  color TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS arrows_board ON arrows(board_id);
CREATE INDEX IF NOT EXISTS arrows_from ON arrows(from_card);
CREATE INDEX IF NOT EXISTS arrows_to ON arrows(to_card);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  name TEXT,
  mime TEXT,
  ext TEXT NOT NULL,
  size INTEGER,
  width INTEGER,
  height INTEGER,
  sha256 TEXT,
  display_ext TEXT,
  created_at INTEGER NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
  ref UNINDEXED,
  board_id UNINDEXED,
  kind UNINDEXED,
  text,
  tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TABLE IF NOT EXISTS card_tags (
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  board_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (card_id, tag)
);
CREATE INDEX IF NOT EXISTS card_tags_tag ON card_tags(tag);
CREATE TABLE IF NOT EXISTS clips (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS clips_board ON clips(board_id);
CREATE TABLE IF NOT EXISTS drive_files (
  local_id TEXT PRIMARY KEY,
  drive_id TEXT NOT NULL,
  uploaded_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch TEXT NOT NULL,
  at INTEGER NOT NULL,
  who TEXT,
  who_name TEXT NOT NULL,
  action TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT,
  board_id TEXT,
  title TEXT,
  changes TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS history_at ON history(at);
`;
const SEARCH_VERSION = '3'; // bump to re-index everything on the next start

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntities = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m
  );
const stripHtml = (html) =>
  decodeEntities(String(html || '').replace(/<(br|\/div|\/p|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

// Searchable text of a card. Board cards are found through their board's title.
export function cardText(c) {
  const d = c.data || {};
  switch (c.type) {
    case 'note':
      return stripHtml(d.html);
    case 'todo':
      return [d.title, ...(d.items || []).map((i) => i.text)].filter(Boolean).join('\n');
    case 'image':
      return [d.caption, d.alt, d.source_title, hostOf(d.source_url)].filter(Boolean).join('\n');
    case 'link':
      return [d.title, d.description, d.url].filter(Boolean).join('\n');
    case 'column':
      return d.title || '';
    case 'color':
      return [d.hex, d.name].filter(Boolean).join('\n');
    default:
      return '';
  }
}

const TAG_RE = /(?:^|[^\p{L}\p{N}_&#/])#([\p{L}\p{N}_-]{1,50})/gu;
// A label as a #tag: lower case, spaces as dashes.
export const labelTag = (label) => String(label).trim().toLowerCase().replace(/\s+/g, '-');

export function tagsOf(c) {
  const fromText = ['note', 'todo', 'image'].includes(c.type) ? [...cardText(c).matchAll(TAG_RE)].map((m) => m[1].toLowerCase()) : [];
  return [...new Set([...fromText, ...(c.data?.labels || []).map(labelTag)])];
}

// Each word becomes a prefix match; all words must match.
const ftsQuery = (q) =>
  (String(q).match(/[\p{L}\p{N}_]+/gu) || [])
    .slice(0, 12)
    .map((t) => `"${t}"*`)
    .join(' ');

const CARD_COLS = ['id', 'board_id', 'type', 'x', 'y', 'w', 'h', 'z', 'color', 'column_id', 'sort', 'data', 'created_at', 'updated_at', 'owner_id'];
const BOARD_COLS = ['id', 'parent_id', 'title', 'color', 'data', 'created_at', 'updated_at'];
const ARROW_COLS = ['id', 'board_id', 'from_card', 'to_card', 'label', 'color', 'data', 'created_at', 'owner_id'];
const insertSql = (table, cols, verb = 'INSERT') =>
  `${verb} INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => ':' + c).join(', ')})`;

const parse = (r) => r && { ...r, data: JSON.parse(r.data || '{}') };
const pack = (o) => ({ ...o, data: typeof o.data === 'string' ? o.data : JSON.stringify(o.data ?? {}) });
const placeholders = (n) => Array(n).fill('?').join(', ');

function num(v, name, { int = false, nullable = true } = {}) {
  if (v === null || v === undefined) {
    if (nullable) return null;
    throw new HttpError(400, `${name} is required`);
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new HttpError(400, `${name} must be a number`);
  return int ? Math.round(n) : n;
}
const str = (v, max = 2000) => (v === null || v === undefined ? null : String(v).slice(0, max));
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

// Drawings: at most 2000 strokes of 5000 points; numbers only, hex colours, sane sizes.
const num1 = (v) => Math.round(Number(v) * 10) / 10;
function cleanStrokes(list) {
  return (Array.isArray(list) ? list : []).slice(0, 2000).flatMap((st) => {
    if (!obj(st) || !Array.isArray(st.p)) return [];
    const p = st.p.slice(0, 15000).map(num1);
    if (p.length < 3 || p.some((n) => !Number.isFinite(n))) return [];
    p.length -= p.length % 3;
    const s = Math.min(200, Math.max(0.5, Number(st.s) || 6));
    return [{ c: HEX.test(st.c) ? st.c.toLowerCase() : '#23221f', s, p }];
  });
}
const size1 = (v) => Math.min(100000, Math.max(1, Number(v) || 1));
// Links a key saves must be web addresses: a javascript: one would run when somebody opens the card.
function checkLinks(data, actor) {
  if (!actor) return;
  for (const k of ['url', 'source_url']) {
    const v = data[k];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string' || !/^https?:\/\//i.test(v) || !URL.canParse(v)) throw new HttpError(400, 'Links must start with http:// or https://');
  }
}
// Labels: up to 12 short names per card.
const cleanLabels = (v) =>
  [...new Set((Array.isArray(v) ? v : []).map((x) => String(x).trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean))].slice(0, 12);
// Image crop is a box in fractions of the (rotated) picture; rotation is a quarter turn.
function cleanCrop(c) {
  if (!obj(c)) return null;
  const f = (v) => Math.min(1, Math.max(0, Number(v) || 0));
  const x = f(c.x);
  const y = f(c.y);
  const w = Math.min(1 - x, Math.max(0.02, f(c.w)));
  const h = Math.min(1 - y, Math.max(0.02, f(c.h)));
  return x < 0.001 && y < 0.001 && w > 0.999 && h > 0.999 ? null : { x, y, w, h };
}
// Drawing cards hold strokes; images may carry strokes drawn over them (data.ink), and PDFs on each page
// (data.ink_p1, data.ink_p2, …; as in ink.js, which the demo's build can't load here).
const PAGE_INK = /^ink_p[1-9]\d{0,5}$/;
function cleanData(type, data) {
  const labels = 'labels' in data ? { labels: cleanLabels(data.labels) } : {};
  if ('strip' in data) data = { ...data, strip: HEX.test(data.strip) ? data.strip.toLowerCase() : null }; // top-strip colour
  if (type === 'drawing') return { strokes: cleanStrokes(data.strokes), vw: size1(data.vw), vh: size1(data.vh), ...labels };
  // Colour cards: one swatch, its hex and a name.
  if (type === 'color') return { ...data, ...labels, hex: HEX.test(data.hex) ? data.hex.toLowerCase() : '#ecbc1c', name: typeof data.name === 'string' ? data.name.trim().slice(0, 60) : '' };
  data = { ...data, ...labels };
  if (type === 'file') {
    for (const k of Object.keys(data)) {
      if (!PAGE_INK.test(k)) continue;
      const strokes = obj(data[k]) ? cleanStrokes(data[k].strokes) : [];
      if (strokes.length) data[k] = { strokes, vw: size1(data[k].vw), vh: size1(data[k].vh) };
      else delete data[k];
    }
  }
  if (type === 'image') {
    if ('ink' in data) {
      const strokes = obj(data.ink) ? cleanStrokes(data.ink.strokes) : [];
      data.ink = strokes.length ? { ...(data.ink.on === 'picture' ? { on: 'picture' } : {}), strokes, vw: size1(data.ink.vw), vh: size1(data.ink.vh) } : null;
    }
    if ('crop' in data) data.crop = cleanCrop(data.crop);
    if ('rotate' in data) data.rotate = [0, 90, 180, 270].includes(Number(data.rotate)) ? Number(data.rotate) : 0;
  }
  return data;
}

// Board cover: an icon (emoji) or a few letters, on a background colour with a text colour, or a
// picture (kind 'image', fileId of an image file; `isImage` says whether the id is one).
const HEX = /^#[0-9a-f]{6}$/i;
function cleanCover(c, isImage = () => false) {
  if (!obj(c)) return null;
  if (c.kind === 'image') {
    if (!isId(c.fileId) || !isImage(c.fileId)) throw new HttpError(400, 'Cover picture not found');
    return { kind: 'image', value: '', fileId: c.fileId, bg: null, fg: null };
  }
  const kind = c.kind === 'text' ? 'text' : c.kind === 'icon' ? 'icon' : null;
  const value = typeof c.value === 'string' ? [...c.value.trim()].slice(0, kind === 'text' ? 4 : 8).join('') : '';
  return {
    kind: value ? kind : null,
    value: kind ? value : '',
    bg: HEX.test(c.bg) ? c.bg.toLowerCase() : null,
    fg: HEX.test(c.fg) ? c.fg.toLowerCase() : null,
  };
}

export function createStore(file) {
  const db = openDatabase(file);
  db.exec(SCHEMA);
  // Columns added after the first release.
  const fileCols = db.prepare('PRAGMA table_info(files)').all().map((c) => c.name);
  if (!fileCols.includes('alpha')) db.exec('ALTER TABLE files ADD COLUMN alpha INTEGER');
  if (!fileCols.includes('color')) db.exec('ALTER TABLE files ADD COLUMN color TEXT');
  if (!fileCols.includes('unused_since')) db.exec('ALTER TABLE files ADD COLUMN unused_since INTEGER'); // see cleanup.js
  if (!fileCols.includes('pages')) db.exec('ALTER TABLE files ADD COLUMN pages INTEGER'); // PDFs
  if (!fileCols.includes('duration')) db.exec('ALTER TABLE files ADD COLUMN duration REAL'); // videos, in seconds
  // Who made it: the id of a key (access.js), or null for master.
  for (const t of ['cards', 'arrows']) {
    if (!db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'owner_id')) db.exec(`ALTER TABLE ${t} ADD COLUMN owner_id TEXT`);
  }
  const now = () => Date.now();

  if (!db.prepare('SELECT 1 FROM boards WHERE id = ?').get('root')) {
    db.prepare(insertSql('boards', BOARD_COLS)).run(
      pack({ id: 'root', parent_id: null, title: 'Home', color: null, data: {}, created_at: now(), updated_at: now() })
    );
  }

  // ---- meta ----
  const getMeta = (key) => db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null;
  const setMeta = (key, value) =>
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);

  // ---- history: who changed what, with the old and new values (only master can read it) ----
  // Everything one call changes shares a batch id, so the app shows it as one line ("moved 12 cards").
  let batch = null;
  const asOne =
    (fn) =>
    (...args) => {
      if (batch) return fn(...args);
      batch = newId();
      try {
        return fn(...args);
      } finally {
        batch = null;
      }
    };
  // A change and its history are saved together or not at all.
  const write = (fn) => asOne(db.transaction(fn));

  const NOT_LOGGED = new Set(['id', 'created_at', 'updated_at', 'child', 'data']);
  const PLACE_FIELDS = new Set(['x', 'y', 'z', 'sort', 'column_id', 'board_id']);
  const MAX_VALUE = 64 * 1024; // a bigger value (a large drawing) is noted by its size only
  const flat = (row) => ({
    ...Object.fromEntries(Object.entries(row ?? {}).filter(([k]) => !NOT_LOGGED.has(k))),
    ...Object.fromEntries(Object.entries(row?.data ?? {}).map(([k, v]) => ['data.' + k, v])),
  });
  // actor: { id, name } of a key, or null for master. before/after: the whole row, or null if there was/is none.
  const record = asOne((actor, action, kind, before, after, title) => {
    const a = flat(before);
    const b = flat(after);
    const changes = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const pair = [a[k] ?? null, b[k] ?? null];
      const size = pair.map((v) => JSON.stringify(v));
      if (size[0] !== size[1]) changes[k] = pair.map((v, i) => (size[i].length > MAX_VALUE ? { too_big: size[i].length } : v));
    }
    const keys = Object.keys(changes);
    if (before && after && !keys.length) return;
    if (action === 'edit' && keys.every((k) => PLACE_FIELDS.has(k))) action = 'move';
    db.prepare(insertSql('history', ['batch', 'at', 'who', 'who_name', 'action', 'kind', 'ref', 'board_id', 'title', 'changes'])).run({
      batch,
      at: now(),
      who: actor?.id ?? null,
      who_name: actor?.name ?? 'Master',
      action,
      kind,
      ref: (after ?? before)?.id ?? null,
      board_id: (after ?? before)?.board_id ?? null,
      title: String(title ?? '').slice(0, 120),
      changes: JSON.stringify(changes),
    });
  });
  const cardTitle = (c) => (c.type === 'board' ? getBoard(c.data.boardId)?.title : cardText(c).split('\n')[0]) || '';

  // Newest first; before: the id to carry on from. Comes with the present names of the boards mentioned.
  function listHistory({ before = null, limit = 100 } = {}) {
    const rows = db
      .prepare('SELECT * FROM history WHERE id < ? ORDER BY id DESC LIMIT ?')
      .all(before ?? Number.MAX_SAFE_INTEGER, limit)
      .map((r) => ({ ...r, changes: JSON.parse(r.changes) }));
    const boards = {};
    for (const id of new Set(rows.flatMap((r) => [r.board_id, ...(r.changes.board_id ?? [])]))) if (id) boards[id] = getBoard(id)?.title ?? null;
    return { history: rows, boards, more: rows.length === limit };
  }
  const allHistory = () => db.prepare('SELECT * FROM history ORDER BY id').all();
  // After a restore: add what happened since that backup was made.
  const mergeHistory = db.transaction((rows) => {
    const known = new Set(db.prepare('SELECT DISTINCT batch FROM history').all().map((r) => r.batch));
    const cols = ['batch', 'at', 'who', 'who_name', 'action', 'kind', 'ref', 'board_id', 'title', 'changes'];
    for (const r of rows) if (!known.has(r.batch)) db.prepare(insertSql('history', cols)).run(r);
  });
  const pruneHistory = (olderThan) => db.prepare('DELETE FROM history WHERE at < ?').run(olderThan).changes;

  // ---- who may change what: master everything, a key only what it made (and see checkArrange) ----
  const owns = (row, actor) => !actor || row?.owner_id === actor.id;
  const notYours = (what) => new HttpError(403, `This password can only change ${what} it made`);
  const boardCard = (boardId) => parse(db.prepare("SELECT * FROM cards WHERE type = 'board' AND json_extract(data, '$.boardId') = ?").get(boardId));

  // ---- reads ----
  const getBoard = (id) => parse(db.prepare('SELECT * FROM boards WHERE id = ?').get(id));
  const getCard = (id) => parse(db.prepare('SELECT * FROM cards WHERE id = ?').get(id));
  const getArrow = (id) => parse(db.prepare('SELECT * FROM arrows WHERE id = ?').get(id));
  const countCards = (boardId) => db.prepare('SELECT COUNT(*) AS n FROM cards WHERE board_id = ?').get(boardId).n;
  const isImageFile = (id) => /^image\//.test(db.prepare('SELECT mime FROM files WHERE id = ?').get(id)?.mime || '');
  // The picture a board uses as its cover, if any (a board's data.cover of kind 'image').
  const coverFileOf = (board) => (board?.data?.cover?.kind === 'image' ? board.data.cover.fileId : null);

  // Board cards carry their child board's title and size for display.
  function decorate(card) {
    if (card?.type === 'board') {
      const b = getBoard(card.data.boardId);
      card.child = b ? { id: b.id, title: b.title, color: b.color, cover: b.data?.cover ?? null, count: countCards(b.id) } : null;
    }
    return card;
  }

  // clipper: whether the Clipper's board picker lists it. Set per board (data.clipper, true or false);
  // until then Home and the boards directly on it are listed, boards inside those are not.
  const listBoards = () =>
    db
      .prepare("SELECT id, parent_id, title, color, updated_at, json_extract(data, '$.clipper') AS clipper FROM boards ORDER BY title COLLATE NOCASE")
      .all()
      .map((b) => ({ ...b, clipper: b.clipper == null ? b.id === 'root' || b.parent_id === 'root' : !!b.clipper }));

  function breadcrumbs(id) {
    const out = [];
    const seen = new Set();
    let b = getBoard(id);
    while (b && !seen.has(b.id)) {
      seen.add(b.id);
      out.unshift({ id: b.id, title: b.title });
      b = b.parent_id ? getBoard(b.parent_id) : null;
    }
    return out;
  }

  // The board and every board nested under it, parents first.
  const subtreeIds = (boardId) =>
    db
      .prepare('WITH RECURSIVE t(id) AS (SELECT ? UNION SELECT b.id FROM boards b JOIN t ON b.parent_id = t.id) SELECT id FROM t')
      .all(boardId)
      .map((r) => r.id);

  const cardsOf = (boardId) => db.prepare('SELECT * FROM cards WHERE board_id = ? ORDER BY z').all(boardId).map(parse);
  const arrowsOf = (boardId) => db.prepare('SELECT * FROM arrows WHERE board_id = ?').all(boardId).map(parse);

  function filesByIds(ids) {
    const list = [...new Set(ids.filter(isId))];
    if (!list.length) return {};
    const rows = db.prepare(`SELECT * FROM files WHERE id IN (${placeholders(list.length)})`).all(...list);
    return Object.fromEntries(rows.map((r) => [r.id, r]));
  }

  function boardPayload(id, withFiles) {
    const board = getBoard(id);
    if (!board) throw new HttpError(404, 'Board not found');
    const cards = cardsOf(id).map(decorate);
    const out = { board, cards, arrows: arrowsOf(id), breadcrumbs: breadcrumbs(id) };
    if (withFiles) out.files = filesByIds(cards.flatMap((c) => [c.data.fileId, c.type === 'board' && c.child?.cover?.kind === 'image' ? c.child.cover.fileId : null]));
    return out;
  }

  // ---- search index (search_fts + card_tags), refreshed on every write ----
  function indexCard(id) {
    db.prepare("DELETE FROM search_fts WHERE kind = 'card' AND ref = ?").run(id);
    db.prepare('DELETE FROM card_tags WHERE card_id = ?').run(id);
    const c = getCard(id);
    if (!c) return;
    // Pictures and files are also found by their file name.
    const name = (c.type === 'image' || c.type === 'file') && c.data?.fileId ? db.prepare('SELECT name FROM files WHERE id = ?').get(c.data.fileId)?.name : null;
    const text = [cardText(c), name, ...(c.data?.labels || [])].filter(Boolean).join('\n');
    if (text) db.prepare("INSERT INTO search_fts (ref, board_id, kind, text) VALUES (?, ?, 'card', ?)").run(id, c.board_id, text);
    for (const tag of tagsOf(c)) db.prepare('INSERT OR IGNORE INTO card_tags (card_id, board_id, tag) VALUES (?, ?, ?)').run(id, c.board_id, tag);
  }
  function indexBoard(id) {
    db.prepare("DELETE FROM search_fts WHERE kind = 'board' AND ref = ?").run(id);
    const b = getBoard(id);
    if (b?.title) db.prepare("INSERT INTO search_fts (ref, board_id, kind, text) VALUES (?, ?, 'board', ?)").run(id, b.id, b.title);
  }
  const unindex = (kind, ids) => {
    for (const id of ids) db.prepare('DELETE FROM search_fts WHERE kind = ? AND ref = ?').run(kind, id);
  };

  if (getMeta('search_version') !== SEARCH_VERSION) {
    db.transaction(() => {
      db.exec('DELETE FROM search_fts; DELETE FROM card_tags;');
      for (const { id } of db.prepare('SELECT id FROM boards').all()) indexBoard(id);
      for (const { id } of db.prepare('SELECT id FROM cards').all()) indexCard(id);
      setMeta('search_version', SEARCH_VERSION);
    })();
  }

  const boardTitle = (id) => getBoard(id)?.title ?? null;
  function cardHit(id, snippet) {
    const c = getCard(id);
    if (!c) return null;
    return { kind: 'card', id: c.id, type: c.type, board_id: c.board_id, board_title: boardTitle(c.board_id), snippet: snippet ?? cardText(c).slice(0, 160) };
  }

  // Search and tags look top-down from a board: in it and every board under it (`within`; Home or none
  // is everything). The scope is applied in the query, before ranking and the limit, so matches
  // elsewhere never push out the ones in scope. Boards found are the ones under it, not itself.
  const SCOPE = 'WITH RECURSIVE scope(id) AS (SELECT ? UNION SELECT b.id FROM boards b JOIN scope ON b.parent_id = scope.id) ';
  const scoped = (within) => (within && within !== 'root' && getBoard(within) ? within : null);

  // Snippets mark matches with \u0001 … \u0002 so the client can highlight without HTML.
  function search(q, within) {
    const match = ftsQuery(q);
    if (!match) return [];
    const top = scoped(within);
    const cols = "ref, board_id, kind, snippet(search_fts, 3, char(1), char(2), '…', 14) AS snippet";
    const rows = top
      ? db
          .prepare(
            `${SCOPE}SELECT ${cols} FROM search_fts WHERE search_fts MATCH ? AND board_id IN (SELECT id FROM scope) AND NOT (kind = 'board' AND ref = ?) ORDER BY bm25(search_fts) LIMIT 60`
          )
          .all(top, match, top)
      : db.prepare(`SELECT ${cols} FROM search_fts WHERE search_fts MATCH ? ORDER BY bm25(search_fts) LIMIT 60`).all(match);
    return rows
      .map((r) => {
        if (r.kind === 'card') return cardHit(r.ref, r.snippet);
        const b = getBoard(r.ref);
        return b && { kind: 'board', id: b.id, type: 'board', board_id: b.id, board_title: b.parent_id ? boardTitle(b.parent_id) : null, snippet: r.snippet };
      })
      .filter(Boolean);
  }

  const byTag = (tag, within) => {
    const t = String(tag).replace(/^#/, '').toLowerCase();
    const top = scoped(within);
    return (
      top
        ? db.prepare(`${SCOPE}SELECT card_id FROM card_tags WHERE tag = ? AND board_id IN (SELECT id FROM scope) ORDER BY rowid DESC LIMIT 200`).all(top, t)
        : db.prepare('SELECT card_id FROM card_tags WHERE tag = ? ORDER BY rowid DESC LIMIT 200').all(t)
    )
      .map((r) => cardHit(r.card_id))
      .filter(Boolean);
  };

  // Labels in use anywhere, most used first (for the label picker).
  const listLabels = () =>
    db.prepare("SELECT j.value AS label, COUNT(*) AS count FROM cards, json_each(cards.data, '$.labels') AS j GROUP BY j.value ORDER BY count DESC, j.value COLLATE NOCASE LIMIT 300").all();
  const listTags = (within) => {
    const top = scoped(within);
    return top
      ? db.prepare(`${SCOPE}SELECT tag, COUNT(*) AS count FROM card_tags WHERE board_id IN (SELECT id FROM scope) GROUP BY tag ORDER BY count DESC, tag LIMIT 300`).all(top)
      : db.prepare('SELECT tag, COUNT(*) AS count FROM card_tags GROUP BY tag ORDER BY count DESC, tag LIMIT 300').all();
  };

  // ---- unused files (cleanup.js) ----
  // A file is in use while any card, saved item or board mentions its id anywhere in its data
  // (fileId, link preview image, ...). Starts the clock on files that just became unused, stops it
  // on files used again (undo, restore), and returns every unused file with its clock.
  const sweepUnused = db.transaction((now) => {
    const ids = new Set(db.prepare('SELECT id FROM files').all().map((r) => r.id));
    const used = new Set();
    const walk = (v) => {
      if (typeof v === 'string') ids.has(v) && used.add(v);
      else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
    };
    for (const t of ['cards', 'clips', 'boards']) for (const r of db.prepare(`SELECT data FROM ${t}`).all()) walk(JSON.parse(r.data || '{}'));
    const start = db.prepare('UPDATE files SET unused_since = ? WHERE id = ? AND unused_since IS NULL');
    const stop = db.prepare('UPDATE files SET unused_since = NULL WHERE id = ? AND unused_since IS NOT NULL');
    for (const id of ids) used.has(id) ? stop.run(id) : start.run(now, id);
    return db.prepare('SELECT f.*, d.drive_id FROM files f LEFT JOIN drive_files d ON d.local_id = f.id WHERE f.unused_since IS NOT NULL ORDER BY f.unused_since').all();
  });
  const unusedSummary = () => db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(size), 0) AS bytes, MIN(unused_since) AS oldest FROM files WHERE unused_since IS NOT NULL').get();
  const forgetFile = db.transaction((id) => {
    db.prepare('DELETE FROM drive_files WHERE local_id = ?').run(id);
    db.prepare('DELETE FROM files WHERE id = ?').run(id);
  });

  function stats() {
    const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    const stored = db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM (SELECT MAX(size) AS size FROM files GROUP BY COALESCE(sha256, id))').get().n;
    return { boards: count('boards'), cards: count('cards'), arrows: count('arrows'), files: count('files'), stored_bytes: stored };
  }

  // ---- boards ----
  function createBoard(parentId, title) {
    const id = newId();
    const t = now();
    db.prepare(insertSql('boards', BOARD_COLS)).run(
      pack({ id, parent_id: parentId, title: str(title, 500) ?? 'New board', color: null, data: {}, created_at: t, updated_at: t })
    );
    indexBoard(id);
    return id;
  }

  // A board belongs to whoever owns its card; Home is master's.
  const patchBoard = write((id, p, { actor = null } = {}) => {
    const board = getBoard(id);
    if (!board) throw new HttpError(404, 'Board not found');
    const card = boardCard(id);
    if (!owns(card, actor)) throw notYours('boards');
    const next = {};
    if ('title' in p) next.title = str(p.title, 500) ?? '';
    if ('color' in p) next.color = str(p.color, 50);
    if (obj(p.data)) next.data = JSON.stringify({ ...board.data, ...p.data, ...('cover' in p.data ? { cover: cleanCover(p.data.cover, isImageFile) } : {}) });
    if (!Object.keys(next).length) return board;
    next.updated_at = now();
    const sets = Object.keys(next).map((k) => `${k} = :${k}`).join(', ');
    db.prepare(`UPDATE boards SET ${sets} WHERE id = :id`).run({ ...next, id });
    // Master changed it: now master's. Choosing whether the Clipper lists it is no change to the board itself.
    const content = 'title' in next || 'color' in next || Object.keys(p.data).some((k) => k !== 'clipper');
    if (!actor && content && card?.owner_id) db.prepare('UPDATE cards SET owner_id = NULL WHERE id = ?').run(card.id);
    indexBoard(id);
    const after = getBoard(id);
    record(actor, 'edit', 'board', { ...board, board_id: id }, { ...after, board_id: id }, after.title);
    return after;
  });

  // Deep copy of a board and everything inside it, under a new parent. The copy belongs to whoever makes it.
  function copyBoard(srcId, parentId, actor) {
    const src = getBoard(srcId);
    if (!src) throw new HttpError(404, 'Board to copy not found');
    const id = newId();
    const t = now();
    const { clipper: _, ...boardData } = src.data; // the copy isn't in the Clipper's list just because the original is
    db.prepare(insertSql('boards', BOARD_COLS)).run(pack({ ...src, data: boardData, id, parent_id: parentId, created_at: t, updated_at: t }));
    indexBoard(id);
    const cards = cardsOf(srcId);
    const map = new Map(cards.map((c) => [c.id, newId()]));
    for (const c of cards) {
      const data = { ...c.data };
      if (c.type === 'board' && data.boardId) data.boardId = copyBoard(data.boardId, id, actor);
      db.prepare(insertSql('cards', CARD_COLS)).run(
        pack({ ...c, id: map.get(c.id), board_id: id, column_id: c.column_id ? map.get(c.column_id) ?? null : null, data, created_at: t, updated_at: t, owner_id: actor?.id ?? null })
      );
      indexCard(map.get(c.id));
      const made = getCard(map.get(c.id));
      record(actor, 'create', 'card', null, made, cardTitle(made));
    }
    for (const a of arrowsOf(srcId)) {
      if (!map.has(a.from_card) || !map.has(a.to_card)) continue;
      const arrow = { ...a, id: newId(), board_id: id, from_card: map.get(a.from_card), to_card: map.get(a.to_card), created_at: t, owner_id: actor?.id ?? null };
      db.prepare(insertSql('arrows', ARROW_COLS)).run(pack(arrow));
      record(actor, 'create', 'arrow', null, arrow, arrow.label);
    }
    return id;
  }

  // ---- cards ----
  const nextZ = (boardId) => db.prepare('SELECT COALESCE(MAX(z), 0) + 1 AS z FROM cards WHERE board_id = ?').get(boardId).z;
  const nextSort = (columnId) => db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM cards WHERE column_id = ?').get(columnId).s;

  function validColumn(columnId, boardId) {
    if (!columnId) return null;
    const col = getCard(columnId);
    return col && col.type === 'column' && col.board_id === boardId ? columnId : null;
  }

  function insertCard(boardId, c, actor) {
    if (!obj(c)) throw new HttpError(400, 'Card must be an object');
    if (!CARD_TYPES.has(c.type)) throw new HttpError(400, `Unknown card type: ${c.type}`);
    if (c.id != null && !isId(c.id)) throw new HttpError(400, 'Bad card id');
    const id = c.id || newId();
    if (getCard(id)) throw new HttpError(409, `Card ${id} already exists`);
    const data = cleanData(c.type, { ...(obj(c.data) ?? {}) });
    checkLinks(data, actor);
    if (c.type === 'board') {
      data.boardId = c.copyFrom ? copyBoard(String(c.copyFrom), boardId, actor) : createBoard(boardId, c.title ?? data.title ?? 'New board');
      delete data.title;
    }
    const column_id = validColumn(c.column_id, boardId);
    const t = now();
    db.prepare(insertSql('cards', CARD_COLS)).run(
      pack({
        id,
        board_id: boardId,
        type: c.type,
        x: num(c.x, 'x') ?? 0,
        y: num(c.y, 'y') ?? 0,
        w: num(c.w, 'w'),
        h: num(c.h, 'h'),
        z: num(c.z, 'z', { int: true }) ?? nextZ(boardId),
        color: str(c.color, 50),
        column_id,
        sort: num(c.sort, 'sort') ?? (column_id ? nextSort(column_id) : null),
        data,
        created_at: t,
        updated_at: t,
        owner_id: actor?.id ?? null, // from the signed-in key, never from the request
      })
    );
    indexCard(id);
    const made = getCard(id);
    record(actor, 'create', 'card', null, made, cardTitle(made));
    return decorate(made);
  }

  const createCards = write((boardId, list, { actor = null } = {}) => {
    if (!getBoard(boardId)) throw new HttpError(404, 'Board not found');
    return list.map((c) => insertCard(boardId, c, actor));
  });

  // Move one card (and, for a column, the cards stacked in it) to another board.
  function moveCard(card, target, moved) {
    if (card.type === 'board' && card.data.boardId) {
      if (subtreeIds(card.data.boardId).includes(target)) throw new HttpError(400, "Can't move a board inside itself");
      db.prepare('UPDATE boards SET parent_id = ?, updated_at = ? WHERE id = ?').run(target, now(), card.data.boardId);
    }
    db.prepare('UPDATE cards SET board_id = ?, updated_at = ? WHERE id = ?').run(target, now(), card.id);
    moved.set(card.id, card);
    if (card.type === 'column') {
      for (const child of db.prepare('SELECT * FROM cards WHERE column_id = ?').all(card.id).map(parse)) {
        if (child.board_id !== target) moveCard(child, target, moved);
      }
    }
  }

  const FIELDS = { x: {}, y: {}, w: {}, h: {}, z: { int: true }, sort: {} };

  // A key that may arrange (access.js) can also change the place and the labels of cards it didn't make.
  // Anything else in the request refuses it, whatever the value.
  const ARRANGE = new Set(['id', 'x', 'y', 'z', 'sort', 'column_id', 'board_id', 'data']);
  function checkArrange(p) {
    const ok = Object.keys(p).every((k) => ARRANGE.has(k)) && (!('data' in p) || (obj(p.data) && Object.keys(p.data).every((k) => k === 'labels')));
    if (!ok) throw new HttpError(403, "This password can only move and label cards it didn't make");
  }

  // A key that may not arrange moves only its own cards, so not a column that holds somebody else's.
  const othersInside = (card, actor) => card.type === 'column' && db.prepare('SELECT * FROM cards WHERE column_id = ?').all(card.id).some((c) => !owns(c, actor));

  // Batch update. Returns each touched card's old and new state plus arrow changes.
  // One change the actor may not make refuses them all. A change by a key never changes a card's owner.
  const patchCards = write((patches, { actor = null } = {}) => {
    if (!Array.isArray(patches)) throw new HttpError(400, 'Expected a list of card changes');
    const before = new Map();
    const moved = new Map();
    for (const p of patches) {
      const card = getCard(p?.id);
      if (!card) continue;
      const own = owns(card, actor);
      if (!own && !actor.arrange) throw notYours('cards');
      if (!own) checkArrange(p);
      // Columns don't go into columns: the app wouldn't show somebody else's cards in there.
      if (!own && p.column_id && getCard(p.column_id)?.column_id) throw new HttpError(400, 'That column is inside another column');
      if (actor && p.column_id && card.type === 'column' && (!own || othersInside(card, actor))) throw new HttpError(400, "A column can't go into a column");
      if (actor && !actor.arrange && ['x', 'y', 'board_id'].some((f) => f in p) && othersInside(card, actor)) throw new HttpError(403, "Somebody else's cards are in that column");
      if (actor && obj(p.data)) checkLinks(p.data, actor);
      if (!before.has(card.id)) before.set(card.id, card);
      if (p.board_id && p.board_id !== card.board_id) {
        if (!getBoard(p.board_id)) throw new HttpError(404, 'Target board not found');
        moveCard(card, p.board_id, moved);
        if (!('column_id' in p)) p.column_id = null;
      }
      const next = {};
      for (const [f, opts] of Object.entries(FIELDS)) if (f in p) next[f] = num(p[f], f, opts);
      if ('color' in p) next.color = str(p.color, 50);
      if ('column_id' in p) next.column_id = p.column_id || null;
      if (!own) {
        // Only the labels: cleanData could tidy up other fields of an older card.
        if (p.data && 'labels' in p.data) next.data = JSON.stringify({ ...card.data, labels: cleanLabels(p.data.labels) });
      } else if (obj(p.data)) next.data = JSON.stringify(cleanData(card.type, { ...card.data, ...p.data, ...(card.type === 'board' ? { boardId: card.data.boardId } : {}) }));
      if (!Object.keys(next).length) continue;
      // Master changed what a key wrote: from now on it is master's, so the key can't write over it.
      if (!actor && card.owner_id && (('color' in next && next.color !== card.color) || ('data' in next && next.data !== JSON.stringify(card.data)))) next.owner_id = null;
      next.updated_at = now();
      const sets = Object.keys(next).map((k) => `${k} = :${k}`).join(', ');
      db.prepare(`UPDATE cards SET ${sets} WHERE id = :id`).run({ ...next, id: card.id });
    }
    for (const [id, card] of moved) if (!before.has(id)) before.set(id, card);
    for (const id of before.keys()) indexCard(id);

    // A card can only sit in a column on its own board.
    for (const id of before.keys()) {
      const c = getCard(id);
      if (c.column_id && !validColumn(c.column_id, c.board_id)) db.prepare('UPDATE cards SET column_id = NULL WHERE id = ?').run(id);
    }

    // Arrows follow moved cards when both ends land on one board; otherwise they go.
    const arrowsMoved = [];
    const arrowsDeleted = [];
    if (moved.size) {
      const ids = [...moved.keys()];
      const q = placeholders(ids.length);
      const touching = db.prepare(`SELECT * FROM arrows WHERE from_card IN (${q}) OR to_card IN (${q})`).all(...ids, ...ids).map(parse);
      for (const a of touching) {
        const fb = getCard(a.from_card).board_id;
        const tb = getCard(a.to_card).board_id;
        if (fb !== tb) {
          if (!owns(a, actor)) throw new HttpError(409, "Moving that card would delete somebody else's arrow");
          db.prepare('DELETE FROM arrows WHERE id = ?').run(a.id);
          record(actor, 'delete', 'arrow', a, null, a.label);
          arrowsDeleted.push({ id: a.id, board_id: a.board_id });
        } else if (fb !== a.board_id) {
          db.prepare('UPDATE arrows SET board_id = ? WHERE id = ?').run(fb, a.id);
          record(actor, 'move', 'arrow', a, { ...a, board_id: fb }, a.label);
          arrowsMoved.push({ arrow: getArrow(a.id), from: a.board_id });
        }
      }
    }
    const changes = [...before].map(([id, old]) => ({ before: old, after: decorate(getCard(id)) }));
    for (const c of changes) record(actor, 'edit', 'card', c.before, c.after, cardTitle(c.after));
    return { changes, arrowsMoved, arrowsDeleted };
  });

  // Delete cards; columns take their stacked cards, board cards take their whole board tree.
  // Returns a snapshot that restore() can put back.
  const deleteCards = write((ids) => {
    if (!Array.isArray(ids)) throw new HttpError(400, 'Expected a list of card ids');
    const cards = new Map();
    const roots = [];
    const queue = ids.filter(isId);
    while (queue.length) {
      const id = queue.shift();
      if (cards.has(id)) continue;
      const c = getCard(id);
      if (!c) continue;
      cards.set(id, c);
      if (c.type === 'column') queue.push(...db.prepare('SELECT id FROM cards WHERE column_id = ?').all(id).map((r) => r.id));
      if (c.type === 'board' && c.data.boardId && c.data.boardId !== 'root') roots.push(c.data.boardId);
    }
    const boardIds = [...new Set(roots.flatMap(subtreeIds))];
    const snapshot = { boards: boardIds.map(getBoard).filter(Boolean), cards: [...cards.values()], arrows: [] };
    for (const b of boardIds) snapshot.cards.push(...cardsOf(b));
    // Saved items waiting on those boards go with them (ON DELETE CASCADE); keep them for undo.
    snapshot.clips = boardIds.length ? db.prepare(`SELECT * FROM clips WHERE board_id IN (${placeholders(boardIds.length)})`).all(...boardIds).map(parse) : [];
    const arrows = new Map();
    for (const b of boardIds) for (const a of arrowsOf(b)) arrows.set(a.id, a);
    if (cards.size) {
      const list = [...cards.keys()];
      const q = placeholders(list.length);
      for (const a of db.prepare(`SELECT * FROM arrows WHERE from_card IN (${q}) OR to_card IN (${q})`).all(...list, ...list)) {
        arrows.set(a.id, parse(a));
      }
    }
    snapshot.arrows = [...arrows.values()];
    const removed = [...cards.values()].map((c) => ({ id: c.id, board_id: c.board_id }));
    const removedArrows = snapshot.arrows.filter((a) => !boardIds.includes(a.board_id)).map((a) => ({ id: a.id, board_id: a.board_id }));
    for (const c of snapshot.cards) record(null, 'delete', 'card', c, null, cardTitle(c));
    for (const a of snapshot.arrows) record(null, 'delete', 'arrow', a, null, a.label);
    for (const c of snapshot.clips) record(null, 'delete', 'clip', c, null, clipTitle(c));
    unindex('card', snapshot.cards.map((c) => c.id));
    unindex('board', boardIds);
    for (const b of roots) db.prepare('DELETE FROM boards WHERE id = ?').run(b);
    for (const id of cards.keys()) db.prepare('DELETE FROM cards WHERE id = ?').run(id);
    return { snapshot, removed, removedArrows, removedClips: snapshot.clips.map((c) => c.id) };
  });

  // Put back what deleteCards removed. Rows that already exist are left alone.
  const restore = write((snapshot) => {
    if (!obj(snapshot)) throw new HttpError(400, 'Expected a snapshot');
    const boards = Array.isArray(snapshot.boards) ? [...snapshot.boards] : [];
    const restoredBoards = [];
    while (boards.length) {
      const before = boards.length;
      for (let i = boards.length - 1; i >= 0; i--) {
        const b = boards[i];
        if (getBoard(b.id)) {
          boards.splice(i, 1);
        } else if (!b.parent_id || getBoard(b.parent_id)) {
          db.prepare(insertSql('boards', BOARD_COLS)).run(pack(b));
          restoredBoards.push(b.id);
          boards.splice(i, 1);
        }
      }
      if (boards.length === before) throw new HttpError(409, 'Cannot restore: a parent board no longer exists');
    }
    const cards = [];
    for (const c of snapshot.cards ?? []) {
      if (getCard(c.id)) continue;
      if (!getBoard(c.board_id)) throw new HttpError(409, 'Cannot restore: the board this card was on no longer exists');
      db.prepare(insertSql('cards', CARD_COLS)).run(pack({ ...c, owner_id: c.owner_id ?? null }));
      cards.push(c.id);
    }
    const arrows = [];
    for (const a of snapshot.arrows ?? []) {
      if (getArrow(a.id) || !getCard(a.from_card) || !getCard(a.to_card) || !getBoard(a.board_id)) continue;
      db.prepare(insertSql('arrows', ARROW_COLS)).run(pack({ ...a, owner_id: a.owner_id ?? null }));
      arrows.push(a.id);
    }
    const clips = [];
    for (const c of snapshot.clips ?? []) {
      if (!obj(c) || !isId(c.id) || getClip(c.id) || !getBoard(c.board_id) || !CLIP_KINDS.has(c.kind)) continue;
      db.prepare('INSERT INTO clips (id, board_id, kind, data, created_at) VALUES (?, ?, ?, ?, ?)').run(c.id, c.board_id, c.kind, JSON.stringify(obj(c.data) ? c.data : {}), Number(c.created_at) || now());
      clips.push(c.id);
    }
    for (const id of restoredBoards) indexBoard(id);
    for (const id of cards) indexCard(id);
    for (const c of cards.map(getCard)) record(null, 'restore', 'card', null, c, cardTitle(c));
    for (const a of arrows.map(getArrow)) record(null, 'restore', 'arrow', null, a, a.label);
    for (const c of clips.map(getClip)) record(null, 'restore', 'clip', null, c, clipTitle(c));
    return {
      boards: restoredBoards,
      cards: cards.map(getCard).map(decorate),
      arrows: arrows.map(getArrow),
      clips: clips.map(getClip),
    };
  });

  // ---- arrows ----
  const createArrow = write((boardId, a, { actor = null } = {}) => {
    if (!getBoard(boardId)) throw new HttpError(404, 'Board not found');
    if (!obj(a)) throw new HttpError(400, 'Arrow must be an object');
    if (a.id != null && !isId(a.id)) throw new HttpError(400, 'Bad arrow id');
    const from = getCard(a.from_card);
    const to = getCard(a.to_card);
    if (!from || !to || from.board_id !== boardId || to.board_id !== boardId) {
      throw new HttpError(400, 'Both ends of an arrow must be cards on this board');
    }
    const id = a.id || newId();
    if (getArrow(id)) throw new HttpError(409, `Arrow ${id} already exists`);
    db.prepare(insertSql('arrows', ARROW_COLS)).run(
      pack({ id, board_id: boardId, from_card: from.id, to_card: to.id, label: str(a.label, 500), color: str(a.color, 50), data: obj(a.data) ?? {}, created_at: now(), owner_id: actor?.id ?? null })
    );
    const made = getArrow(id);
    record(actor, 'create', 'arrow', null, made, made.label);
    return made;
  });

  const patchArrow = write((id, p, { actor = null } = {}) => {
    const arrow = getArrow(id);
    if (!arrow) throw new HttpError(404, 'Arrow not found');
    if (!owns(arrow, actor)) throw notYours('arrows');
    const next = {};
    if ('label' in p) next.label = str(p.label, 500);
    if ('color' in p) next.color = str(p.color, 50);
    if (obj(p.data)) next.data = JSON.stringify({ ...arrow.data, ...p.data });
    if (!Object.keys(next).length) return arrow;
    if (!actor) next.owner_id = null; // master changed it: now master's
    const sets = Object.keys(next).map((k) => `${k} = :${k}`).join(', ');
    db.prepare(`UPDATE arrows SET ${sets} WHERE id = :id`).run({ ...next, id });
    const after = getArrow(id);
    record(actor, 'edit', 'arrow', arrow, after, after.label);
    return after;
  });

  const deleteArrow = write((id) => {
    const arrow = getArrow(id);
    if (!arrow) throw new HttpError(404, 'Arrow not found');
    db.prepare('DELETE FROM arrows WHERE id = ?').run(id);
    record(null, 'delete', 'arrow', arrow, null, arrow.label);
    return arrow;
  });

  // ---- saved items (clips): things saved from web pages, waiting in a board's inbox ----
  const CLIP_KINDS = new Set(['image', 'link', 'text']);
  const getClip = (id) => parse(db.prepare('SELECT * FROM clips WHERE id = ?').get(id));
  const clipTitle = (c) => c.data.title || c.data.text || c.data.page_title || c.data.alt || '';
  const createClip = write((boardId, kind, data) => {
    if (!getBoard(boardId)) throw new HttpError(404, 'Board not found');
    if (!CLIP_KINDS.has(kind)) throw new HttpError(400, `Unknown kind: ${kind}`);
    const id = newId();
    db.prepare('INSERT INTO clips (id, board_id, kind, data, created_at) VALUES (?, ?, ?, ?, ?)').run(id, boardId, kind, JSON.stringify(data || {}), now());
    const made = getClip(id);
    record(null, 'create', 'clip', null, made, clipTitle(made));
    return made;
  });
  const listClips = (boardId) =>
    (boardId ? db.prepare('SELECT * FROM clips WHERE board_id = ? ORDER BY created_at DESC').all(boardId) : db.prepare('SELECT * FROM clips ORDER BY created_at DESC').all()).map(parse);
  // quiet: the server filling in a link's preview, not somebody's change.
  const patchClip = write((id, p, { quiet = false } = {}) => {
    const clip = getClip(id);
    if (!clip) throw new HttpError(404, 'Saved item not found');
    if (p.board_id && !getBoard(p.board_id)) throw new HttpError(404, 'Board not found');
    const data = obj(p.data) ? JSON.stringify({ ...clip.data, ...p.data }) : JSON.stringify(clip.data);
    db.prepare('UPDATE clips SET board_id = ?, data = ? WHERE id = ?').run(p.board_id || clip.board_id, data, id);
    const after = getClip(id);
    if (!quiet) record(null, 'edit', 'clip', clip, after, clipTitle(after));
    return after;
  });
  const deleteClip = write((id, { action = 'delete' } = {}) => {
    const clip = getClip(id);
    if (!clip) throw new HttpError(404, 'Saved item not found');
    db.prepare('DELETE FROM clips WHERE id = ?').run(id);
    record(null, action, 'clip', clip, null, clipTitle(clip));
    return clip;
  });
  // Turn a clip into a card at (x, y) and take it out of the inbox, in one transaction.
  const placeClip = write((id, boardId, x, y, card) => {
    const clip = deleteClip(id, { action: 'place' });
    const [made] = createCards(boardId || clip.board_id, [{ ...card, x, y }]);
    return { clip, card: made };
  });

  // A board with everything nested under it, plus the files its cards use.
  function exportTree(boardId) {
    if (!getBoard(boardId)) throw new HttpError(404, 'Board not found');
    const ids = subtreeIds(boardId);
    const cards = ids.flatMap(cardsOf);
    const boards = ids.map(getBoard);
    const fileIds = [...cards.flatMap((c) => [c.data.fileId, c.data.image]), ...boards.map(coverFileOf)].filter(Boolean);
    return { boards, cards, arrows: ids.flatMap(arrowsOf), files: Object.values(filesByIds(fileIds)) };
  }

  // ---- files ----
  const insertFile = (f) =>
    db.prepare(insertSql('files', ['id', 'name', 'mime', 'ext', 'size', 'width', 'height', 'sha256', 'display_ext', 'alpha', 'color', 'created_at'])).run({ alpha: null, color: null, ...f });
  const setFileAlpha = (id, alpha) => db.prepare('UPDATE files SET alpha = ? WHERE id = ?').run(alpha ? 1 : 0, id);
  const setFileColor = (id, color) => db.prepare('UPDATE files SET color = ? WHERE id = ?').run(color, id);
  // A PDF's first page or a video's frame, drawn by the browser (web/src/pdf.js, video.js): its size,
  // and the page count or the length.
  const setFilePreview = (id, { width, height, color, pages = null, duration = null }) =>
    db.prepare('UPDATE files SET width = ?, height = ?, color = ?, pages = ?, duration = ? WHERE id = ?').run(width, height, color, pages, duration, id);
  const getFile = (id) => db.prepare('SELECT * FROM files WHERE id = ?').get(id) ?? null;

  return {
    db,
    getMeta,
    setMeta,
    asOne,
    record,
    listHistory,
    allHistory,
    mergeHistory,
    pruneHistory,
    getBoard,
    getCard,
    listBoards,
    breadcrumbs,
    boardPayload,
    patchBoard,
    createCards,
    patchCards,
    deleteCards,
    restore,
    createArrow,
    patchArrow,
    deleteArrow,
    insertFile,
    setFileAlpha,
    setFileColor,
    setFilePreview,
    getFile,
    getClip,
    createClip,
    listClips,
    patchClip,
    deleteClip,
    placeClip,
    exportTree,
    allFiles: () => db.prepare('SELECT * FROM files').all(),
    filesNotOnDrive: () => db.prepare('SELECT f.* FROM files f LEFT JOIN drive_files d ON d.local_id = f.id WHERE d.local_id IS NULL').all(),
    markOnDrive: (localId, driveId) =>
      db.prepare('INSERT OR REPLACE INTO drive_files (local_id, drive_id, uploaded_at) VALUES (?, ?, ?)').run(localId, driveId, Date.now()),
    clearDriveFiles: () => db.exec('DELETE FROM drive_files'),
    sweepUnused,
    unusedSummary,
    forgetFile,
    search,
    byTag,
    listTags,
    listLabels,
    stats,
    close: () => db.close(),
  };
}
