// zboard import <folder>: the folder becomes a board on the current board, each folder inside it a board
// inside that, and so on. Pictures become image cards; PDFs, videos and other files become file cards;
// .txt and .md files become notes. A post.json in a folder adds a note with its title, date and description
// and link cards for its url and links (docs/guide.md, "Importing a folder tree").
//
// Running it again adds only what's missing. A board made by an import remembers the folder it came from
// (importKey on its card), so two folders with the same title (two posts called "WIP") stay two boards.
// Files are matched by name and size. --dry-run walks the same code without writing anything.
// A board that has pictures and has never had a cover gets one: its cover.* picture, else its first one
// (--no-cover leaves covers alone). A cover chosen or reset in the app is never changed.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.heic': 'image/heic', '.heif': 'image/heif', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.m4v': 'video/x-m4v',
  '.mov': 'video/quicktime', '.webm': 'video/webm', '.ogv': 'video/ogg', '.zip': 'application/zip',
};
const mimeOf = (name) => MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
// Hidden files, Windows' folder files, the post description and downloads Chrome hasn't finished.
const SKIP = /^\.|^(desktop\.ini|thumbs\.db|post\.json)$|\.(crdownload|part|partial|tmp)$/i;
const NOTE_FILE = /\.(txt|md)$/i;
const VIDEO_FILE = /\.(mp4|m4v|mov|webm|ogv)$/i;
const TITLE_MAX = 500; // the server cuts board titles here
const naturalCmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const fileKey = (name, size) => `${name.toLowerCase()}\u0000${size}`;
const size = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const GAP = 24;
const MEDIA_COLS = 4;

module.exports = function registerImport(z) {
  const { command, api, listing, resolveBoard, pathOf, placeNew, titleOf, say, dim, bold, green, red, yellow, short, esc, mdToHtml, htmlText, ZError, state, IS_WSL } = z;

  // ---- reading the folder (nothing is written until the whole tree has been read) ----
  function httpUrl(v, where, warnings) {
    if (typeof v !== 'string' || !v.trim()) return null;
    try {
      const u = new URL(v.trim());
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
    } catch {}
    warnings.push(`${where}: "${short(v.trim(), 80)}" is not an http(s) link, left out`);
    return null;
  }

  function readPost(dir, warnings) {
    const p = path.join(dir, 'post.json');
    if (!fs.existsSync(p)) return null;
    let post;
    try {
      post = JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) {
      throw new ZError(`Can't read ${p}: ${e.message}`);
    }
    if (!post || typeof post !== 'object' || Array.isArray(post)) throw new ZError(`${p} must hold a JSON object.`);
    const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const links = (Array.isArray(post.links) ? post.links : [])
      .map((l) => (typeof l === 'string' ? { url: httpUrl(l, p, warnings), title: null } : { url: httpUrl(l?.url, p, warnings), title: str(l?.title) }))
      .filter((l) => l.url);
    return { title: str(post.title), date: str(post.date), url: httpUrl(post.url, p, warnings), description: str(post.description), links };
  }

  // { key, title, dir, post, boards: [...], notes: [paths], files: [{ path, name, size }] }
  function scan(dir, warnings) {
    const post = readPost(dir, warnings);
    const node = { key: path.basename(dir), dir, post, boards: [], notes: [], files: [] };
    node.title = (post?.title || node.key).slice(0, TITLE_MAX);
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !SKIP.test(e.name));
    for (const e of entries.sort((a, b) => naturalCmp(a.name, b.name))) {
      const p = path.join(dir, e.name);
      const stat = fs.statSync(p, { throwIfNoEntry: false });
      if (!stat) continue;
      if (stat.isDirectory()) node.boards.push(scan(p, warnings));
      else if (!stat.isFile()) continue;
      else if (!stat.size) warnings.push(`${p}: empty file, left out`);
      else if (NOTE_FILE.test(e.name)) node.notes.push(p);
      else node.files.push({ path: p, name: e.name, size: stat.size });
    }
    // Posts in date order when they have dates (undated ones first, by name).
    node.boards.sort((a, b) => (a.post?.date || '').localeCompare(b.post?.date || '') || naturalCmp(a.key, b.key));
    return node;
  }

  // ---- uploading ----
  let sending = null; // the upload on its way, removed again if the import is stopped (Ctrl-C)
  let stopped = false; // Ctrl-C in the zboard shell: finish the current piece, then stop
  async function dropSending() {
    const id = sending;
    sending = null;
    if (id) await api('DELETE', `/api/uploads/${id}`).catch(() => {});
  }

  // One file through the resumable upload (any size up to the server's limit), piece by piece from disk.
  async function uploadFile(f, boardId, progress) {
    const { upload } = await api('POST', '/api/uploads', { name: f.name, mime: mimeOf(f.name), size: f.size, board_id: boardId });
    sending = upload.id;
    const fd = fs.openSync(f.path, 'r');
    try {
      const buf = Buffer.alloc(upload.piece_size);
      for (let n = 0; n < upload.pieces; n++) {
        if (stopped) throw new ZError('Stopped.');
        const len = fs.readSync(fd, buf, 0, upload.piece_size, n * upload.piece_size);
        const piece = buf.subarray(0, len);
        const sha = crypto.createHash('sha256').update(piece).digest('hex');
        await api('PUT', `/api/uploads/${upload.id}/pieces/${n}`, piece, { headers: { 'x-piece-sha256': sha } });
        progress?.((n + 1) / upload.pieces);
      }
      const { file } = await api('POST', `/api/uploads/${upload.id}/finish`);
      sending = null;
      return file;
    } catch (e) {
      await dropSending(); // the app would offer to resume it, but has no copy to resume from
      throw e;
    } finally {
      fs.closeSync(fd);
    }
  }

  // ---- placing ----
  // Where a card's bottom edge is, roughly (the board doesn't store heights; these err on the tall side).
  function bottomOf(c, files) {
    const w = c.w || 240;
    const f = files[c.data?.fileId];
    if (c.type === 'image') return c.y + (f?.width ? Math.round((w * f.height) / f.width) : w) + 40;
    if (c.type === 'file') return c.y + (/\.pdf$/i.test(f?.name || '') ? Math.round(w * 1.42) + 70 : VIDEO_FILE.test(f?.name || '') ? Math.round((w * 9) / 16) + 80 : 120);
    if (c.type === 'link') return c.y + (c.data?.image ? 260 : 80);
    if (c.type === 'note') {
      const lines = htmlText(c.data?.html).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 34)), 0);
      return c.y + 40 + lines * 26;
    }
    return c.y + (c.type === 'board' ? 160 : 200);
  }

  function postHtml(title, post) {
    const parts = [`<h3>${esc(title)}</h3>`];
    if (post.date) parts.push(`<div><i>${esc(post.date)}</i></div>`);
    if (post.description) parts.push('<div><br></div>', mdToHtml(post.description));
    return parts.join('');
  }

  // The board card for a folder: the one an earlier import made from it, else (once) a board with its title
  // that no import made, else a new one. Returns { card, isNew }.
  async function boardFor(node, cards, claimed, create, opts) {
    let card = cards.find((c) => c.type === 'board' && c.data?.importKey === node.key);
    if (!card) {
      card = cards.find((c) => c.type === 'board' && !c.data?.importKey && !claimed.has(c.id) && titleOf(c).toLowerCase() === node.title.toLowerCase());
      if (card && !opts.dryRun) await api('PATCH', '/api/cards', [{ id: card.id, data: { importKey: node.key } }]);
    }
    if (card) {
      claimed.add(card.id);
      return { card, isNew: false };
    }
    return { card: await create({ type: 'board', title: node.title, data: { importKey: node.key } }), isNew: true };
  }

  // The picture a folder's board shows as its cover: cover.jpg/png/... else the first picture, by name.
  // Returns { name, file } (file: its picture card's file on the board; none yet in a dry run), or null.
  function coverPick(node, cards, files) {
    const onBoard = new Map();
    for (const c of cards) {
      const f = c.type === 'image' && files[c.data?.fileId];
      if (f && /^image\//.test(f.mime || '') && !onBoard.has(fileKey(f.name, f.size))) onBoard.set(fileKey(f.name, f.size), f);
    }
    const pics = node.files.filter((f) => /^image\//.test(mimeOf(f.name)) && (!cards.length || onBoard.has(fileKey(f.name, f.size))));
    const pick = pics.find((f) => /^cover\.[^.]+$/i.test(f.name)) || pics[0];
    return pick ? { name: pick.name, file: onBoard.get(fileKey(pick.name, pick.size)) || null } : null;
  }

  // Adds what's missing from one folder to one board (boardId null: a board a dry run would have made).
  async function importInto(node, boardId, opts, out, depth) {
    const pad = '  '.repeat(depth + 1);
    const dry = opts.dryRun;
    const list = boardId ? await listing(boardId) : { cards: [], files: {} };
    const files = { ...list.files };
    const cards = [...list.cards];
    let floor = cards.filter((c) => !c.column_id).reduce((y, c) => Math.max(y, bottomOf(c, files)), 0) + 40;
    const create = async (c) => {
      if (dry) return { ...c, id: null, data: { ...c.data } };
      const { card } = await api('POST', `/api/boards/${encodeURIComponent(boardId)}/cards`, c);
      cards.push(card);
      return card;
    };

    // Sub-folders: a row of board cards.
    const claimed = new Set();
    const subs = [];
    let fresh = 0;
    for (const b of node.boards) {
      const at = { x: 40 + (fresh % 8) * 180, y: floor + Math.floor(fresh / 8) * 180 };
      const { card, isNew } = await boardFor(b, cards, claimed, (c) => create({ ...c, ...at }), opts);
      if (isNew) fresh++;
      subs.push({ node: b, card, isNew });
    }
    out.boards += fresh;
    if (fresh) floor += Math.ceil(fresh / 8) * 180;

    // The post: link cards, then its note, down the left; files in a grid to the right.
    const notes = cards.filter((c) => c.type === 'note').map((c) => c.data?.html || '');
    const href = (u) => {
      try {
        return new URL(u).href;
      } catch {
        return u;
      }
    };
    const urls = new Set(cards.filter((c) => c.type === 'link').map((c) => href(c.data?.url)));
    const textCards = [];
    const links = [...(node.post?.url ? [{ url: node.post.url, title: node.title }] : []), ...(node.post?.links || [])];
    for (const l of links) {
      if (urls.has(l.url)) continue;
      urls.add(l.url);
      textCards.push({ type: 'link', w: 260, data: { url: l.url, title: l.title || l.url, site: new URL(l.url).hostname.replace(/^www\./, '') } });
    }
    if (node.post && (node.post.date || node.post.description) && !notes.some((h) => h.startsWith(`<h3>${esc(node.title)}</h3>`))) {
      textCards.push({ type: 'note', w: 320, data: { html: postHtml(node.title, node.post) } });
    }
    for (const p of node.notes) {
      const html = mdToHtml(fs.readFileSync(p, 'utf8'));
      if (html && !notes.includes(html)) textCards.push({ type: 'note', w: 320, data: { html } });
    }
    const have = new Set(
      cards.filter((c) => (c.type === 'image' || c.type === 'file') && files[c.data?.fileId]).map((c) => fileKey(files[c.data.fileId].name, files[c.data.fileId].size))
    );
    const tooBig = node.files.filter((f) => !have.has(fileKey(f.name, f.size)) && opts.maxBytes && f.size > opts.maxBytes);
    const todo = node.files.filter((f) => !have.has(fileKey(f.name, f.size)) && !tooBig.includes(f));
    out.skipped += node.files.length - todo.length - tooBig.length;
    out.tooBig.push(...tooBig);

    const what = [];
    if (fresh) what.push(plural(fresh, 'board'));
    if (textCards.length) what.push(plural(textCards.length, 'note/link card'));
    if (todo.length) what.push(`${plural(todo.length, 'file')} (${size(todo.reduce((s, f) => s + f.size, 0))})`);
    if (node.files.length > todo.length + tooBig.length) what.push(dim(`${node.files.length - todo.length - tooBig.length} already here`));
    if (tooBig.length) what.push(red(`${tooBig.length} over the upload limit`));
    say(`${pad}${bold(node.title)}${boardId ? '' : dim(' (new)')}${what.length ? ': ' + what.join(', ') : dim(': nothing new')}`);

    let y = floor;
    for (const c of textCards) {
      if (c.type === 'link' && !dry && opts.previews) {
        try {
          const p = await api('GET', `/api/link-preview?url=${encodeURIComponent(c.data.url)}`);
          c.data = { url: c.data.url, title: c.data.title !== c.data.url ? c.data.title : p.title, description: p.description, site: p.site, image: p.image };
        } catch {}
      }
      const made = await create({ ...c, x: 40, y });
      y = bottomOf(made, files) + GAP;
      out.cards++;
    }
    const left = textCards.length ? 40 + 320 + 40 : 40;
    const colY = Array(MEDIA_COLS).fill(floor);
    for (const f of tooBig) say(`${pad}  ${red('✗')} ${f.name} ${dim(size(f.size))}: larger than the server's upload limit (MAX_UPLOAD_MB)`);
    for (const f of todo) {
      if (stopped) break;
      if (dry) {
        say(`${pad}  ${dim('+')} ${f.name} ${dim(size(f.size))}`);
        out.cards++;
        continue;
      }
      const tty = process.stderr.isTTY;
      let file;
      try {
        file = await uploadFile(f, boardId, tty ? (p) => process.stderr.write(`\r${pad}  ${short(f.name, 50)} ${Math.round(p * 100)}%  `) : null);
      } catch (e) {
        if (stopped) break;
        say(`${tty ? '\r\x1b[K' : ''}${pad}  ${red('✗')} ${f.name}: ${e.message}`);
        out.failed.push(f.path);
        continue;
      }
      files[file.id] = file;
      out.bytes += f.size;
      const col = colY.indexOf(Math.min(...colY));
      const type = file.width && !/\.pdf$/i.test(f.name) ? 'image' : 'file';
      const made = await create({ type, x: left + col * (240 + GAP), y: colY[col], w: type === 'image' ? 240 : 220, data: { fileId: file.id, caption: '' } });
      colY[col] = bottomOf(made, files) + GAP;
      out.cards++;
      say(`${tty ? '\r\x1b[K' : ''}${pad}  ${green('✓')} ${f.name} ${dim(size(f.size))}`);
    }

    if (opts.covers && !stopped && !(list.board?.data && 'cover' in list.board.data)) {
      const pic = coverPick(node, dry ? [] : cards, files);
      if (pic && dry) say(`${pad}  ${dim('cover:')} ${pic.name}`);
      else if (pic?.file) {
        try {
          await api('PATCH', `/api/boards/${encodeURIComponent(boardId)}`, { data: { cover: { kind: 'image', fileId: pic.file.id } } });
          out.covers++;
          say(`${pad}  ${green('✓')} cover: ${pic.name}`);
        } catch (e) {
          say(`${pad}  ${red('✗')} cover ${pic.name}: ${e.message}`);
        }
      }
    }

    for (const s of subs) if (!stopped) await importInto(s.node, s.card.data?.boardId || null, opts, out, depth + 1);
  }

  function localPath(p) {
    // A Windows path (C:\Users\...) given in WSL.
    if (IS_WSL && /^[a-z]:[\\/]/i.test(p)) return spawnSync('wslpath', ['-u', p], { encoding: 'utf8' }).stdout.trim() || p;
    return p;
  }

  const USAGE = 'import <folder> [--into <board>] [--dry-run] [--no-previews] [--no-cover]';
  command('import', `${USAGE}   folder tree → boards and cards`, async (args) => {
    const opts = { dryRun: false, previews: true, covers: true };
    let into = null;
    const words = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--dry-run' || args[i] === '-n') opts.dryRun = true;
      else if (args[i] === '--no-previews') opts.previews = false;
      else if (args[i] === '--no-cover') opts.covers = false;
      else if (args[i] === '--into') {
        const rest = [];
        while (i + 1 < args.length && !args[i + 1].startsWith('--') && args[i + 1] !== '-n') rest.push(args[++i]);
        into = rest.join(' ');
      } else words.push(args[i]);
    }
    if (!words.length) throw new ZError(`Usage: ${USAGE}`);
    // One word per argument from the shell keeps the path as typed; unquoted words in the zboard shell are joined back.
    const dir = localPath(words.join(' '));
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new ZError(`No such folder: ${dir}`);
    // Ctrl-C: from bash, remove the upload on its way and exit; in the zboard shell, stop after the
    // current piece and go back to the prompt. The shell's readline is paused (raw mode) while a command
    // runs, so the terminal is switched back to cooked mode to turn Ctrl-C into a signal again.
    const out = { boards: 0, cards: 0, covers: 0, skipped: 0, bytes: 0, failed: [], tooBig: [] };
    stopped = false;
    const stop = () => {
      if (state.interactive) {
        stopped = true;
        return;
      }
      process.stderr.write('\nStopped.\n');
      dropSending().finally(() => process.exit(130));
    };
    const raw = process.stdin.isTTY && process.stdin.isRaw;
    if (raw) process.stdin.setRawMode(false);
    process.on('SIGINT', stop);
    try {
      const warnings = [];
      const tree = scan(path.resolve(dir), warnings);
      for (const w of warnings) say(yellow('! ') + w);
      const parent = into ? await resolveBoard(into) : state.board;
      opts.maxBytes = ((await api('GET', '/api/me').catch(() => ({}))).max_upload_mb || 0) * 1024 * 1024;
      say(`${opts.dryRun ? 'Would import' : 'Importing'} ${tree.dir} into ${await pathOf(parent)}`);
      await new Promise((r) => setImmediate(r)); // a Ctrl-C pressed while the folder was read
      if (stopped) throw new ZError('Stopped. Nothing was changed.');
      // The folder itself is a board on the target board.
      const list = await listing(parent);
      const create = async (c) => (opts.dryRun ? { ...c, data: { ...c.data } } : (await api('POST', `/api/boards/${encodeURIComponent(parent)}/cards`, { ...c, ...(await placeNew(list)) })).card);
      const { card, isNew } = await boardFor(tree, list.cards, new Set(), create, opts);
      if (isNew) out.boards++;
      await importInto(tree, card.data?.boardId || null, opts, out, 0);
    } finally {
      process.removeListener('SIGINT', stop);
      if (raw) process.stdin.setRawMode(true);
      state.boards = null;
    }
    const sum = `${plural(out.boards, 'board')}, ${plural(out.cards, 'card')}`;
    say(
      opts.dryRun
        ? `Would add ${sum}. Nothing was changed.`
        : `Added ${sum}${out.bytes ? ` (${size(out.bytes)} uploaded)` : ''}${out.covers ? `, ${plural(out.covers, 'cover')}` : ''}${out.skipped ? `, ${plural(out.skipped, 'file')} already there` : ''}.`
    );
    if (stopped) throw new ZError(`Stopped. ${dim('Run the same import again to finish.')}`);
    if (out.tooBig.length) say(yellow('! ') + `${plural(out.tooBig.length, 'file')} over the upload limit left out; raise MAX_UPLOAD_MB in the server's .env to add them.`);
    if (out.failed.length) throw new ZError(`${plural(out.failed.length, 'file')} failed; run the same import again to retry them.`);
  });
};
