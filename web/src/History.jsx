import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { DEMO } from './demo.js';
import { useHowTo } from './howto.js';
import { Icon } from './icons.jsx';
import { formatBytes } from './Menu.jsx';
import { htmlText } from './util.js';

const VERBS = { create: 'added', edit: 'changed', move: 'moved', delete: 'deleted', restore: 'put back', place: 'took from saved items', clear: 'cleared' };
const KINDS = { card: ['card', 'cards'], board: ['board', 'boards'], arrow: ['arrow', 'arrows'], clip: ['saved item', 'saved items'], key: ['password', 'passwords'] };
const FIELDS = {
  board_id: 'Board', w: 'Width', h: 'Height', z: 'Layer', sort: 'Order in column', column_id: 'Column', color: 'Colour', owner_id: 'Owner', title: 'Name', name: 'Name', role: 'Role', arrange: 'May arrange your cards', type: 'Kind', kind: 'Kind', label: 'Label', password: 'Password',
  'data.html': 'Text', 'data.title': 'Title', 'data.labels': 'Labels', 'data.caption': 'Caption', 'data.url': 'Link', 'data.items': 'Items', 'data.cover': 'Cover', 'data.text': 'Text',
}; // prettier-ignore
const fieldName = (f) => FIELDS[f] || f.replace(/^data\.ink_p(\d+)$/, 'Drawing on page $1').replace(/^data\.ink$/, 'Drawing').replace(/^data\./, '').replace(/_/g, ' ');

// One line per thing somebody did: rows of one batch belong together.
function grouped(rows) {
  const out = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last?.batch === r.batch) last.rows.push(r);
    else out.push({ batch: r.batch, rows: [r] });
  }
  return out;
}

function summary({ rows }, boards) {
  const r = rows[0];
  if (r.kind === 'history') return 'cleared the history';
  if (r.kind === 'backup') return 'restored the Google Drive backup';
  const verb = new Set(rows.map((x) => x.action)).size === 1 ? VERBS[r.action] || r.action : 'changed';
  const same = rows.every((x) => x.kind === r.kind);
  const [one, many] = KINDS[r.kind] || ['item', 'items'];
  const what = rows.length === 1 ? (r.title ? `${one} “${r.title.length > 60 ? r.title.slice(0, 60) + '…' : r.title}”` : `${/^[aeiou]/.test(one) ? 'an' : 'a'} ${one}`) : `${rows.length} ${same ? many : 'items'}`;
  const to = r.changes.board_id;
  const where = verb === 'moved' && to?.[0] && to[1] ? ` from ${boardName(to[0], boards)} to ${boardName(to[1], boards)}` : r.board_id && r.kind !== 'board' ? ` on ${boardName(r.board_id, boards)}` : '';
  return `${verb} ${what}${where}`;
}
const boardName = (id, boards) => (id == null ? '–' : boards[id] ?? 'a deleted board');

function valueText(field, v, boards, names) {
  if (field === 'owner_id') return v == null ? 'Master' : names[v] || 'another password';
  if (field === 'arrange') return v ? 'yes' : 'no';
  if (v == null || v === '') return '–';
  if (v?.too_big) return `(too large to keep: ${formatBytes(v.too_big)})`;
  if (field === 'board_id') return boardName(v, boards);
  if (field === 'data.html') return htmlText(v).trim() || '–';
  if (field === 'data.items' && Array.isArray(v)) return v.map((i) => `${i.done ? '☑' : '☐'} ${i.text}`).join('\n') || '–';
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.join(', ') || '–';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

function Change({ r, boards, names }) {
  const { x, y, ...rest } = r.changes;
  const added = r.action === 'create' || r.action === 'restore';
  const gone = r.action === 'delete' || r.action === 'place';
  // Something new or gone has one side only; its place on the board says little there.
  const fields = Object.entries(rest).filter(([f]) => !((added || gone) && ['z', 'sort', 'w', 'h', 'owner_id', 'board_id', 'data.boardId'].includes(f)));
  const place = (i) => `${Math.round((x ?? [0, 0])[i] ?? 0)}, ${Math.round((y ?? [0, 0])[i] ?? 0)}`;
  const canOpen = r.kind === 'card' && !gone && boards[r.board_id] != null;
  return (
    <div className="hist-change">
      <div className="hist-item">
        {canOpen ? <a href={`#/b/${r.board_id}?focus=${r.ref}`}>{r.title || 'Show on the board'}</a> : <span>{r.title}</span>}
        {r.ref && <code title="Id">{r.ref}</code>}
      </div>
      <dl>
        {(x || y) && !added && !gone && (
          <>
            <dt>{x && y ? 'Place (x, y)' : x ? 'Place (x)' : 'Place (y)'}</dt>
            <dd>
              <del>{x && y ? place(0) : Math.round((x || y)[0] ?? 0)}</del> → <ins>{x && y ? place(1) : Math.round((x || y)[1] ?? 0)}</ins>
            </dd>
          </>
        )}
        {fields.map(([f, [a, b]]) => (
          <div key={f} className="hist-field">
            <dt>{fieldName(f)}</dt>
            <dd>
              {!added && <del>{valueText(f, a, boards, names)}</del>}
              {!added && !gone && ' → '}
              {!gone && <ins>{valueText(f, b, boards, names)}</ins>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Entry({ g, boards, names }) {
  const [open, setOpen] = useState(false);
  const r = g.rows[0];
  const details = g.rows.some((x) => Object.keys(x.changes).length);
  return (
    <li className="hist-entry">
      <button className="hist-line" onClick={() => setOpen((o) => !o)} aria-expanded={open} disabled={!details}>
        <span>
          <b className={r.who ? 'hist-key' : ''}>{r.who_name}</b> {summary(g, boards)}
        </span>
        <time dateTime={new Date(r.at).toISOString()}>{new Date(r.at).toLocaleString()}</time>
      </button>
      {open && g.rows.slice(0, 100).map((x) => <Change key={x.id} r={x} boards={boards} names={names} />)}
      {open && g.rows.length > 100 && <div className="muted">and {g.rows.length - 100} more</div>}
    </li>
  );
}

// Who changed what, with the old and new values. Master only.
export default function History({ onClose }) {
  const [rows, setRows] = useState(null);
  useHowTo('history', rows?.length > 0);
  const [boards, setBoards] = useState({});
  const [more, setMore] = useState(false);
  const [days, setDays] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async (before) => {
    setError(null);
    try {
      const r = await api('GET', '/api/history' + (before ? `?before=${before}` : ''));
      setRows((old) => (before ? [...old, ...r.history] : r.history));
      setBoards((old) => ({ ...old, ...r.boards }));
      setMore(r.more);
      setDays(r.days);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [load, onClose]);

  async function clear() {
    if (!window.confirm('Delete the whole history? This cannot be undone. The boards stay as they are.')) return;
    try {
      await api('DELETE', '/api/history');
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  const names = Object.fromEntries([...(rows || [])].reverse().filter((r) => r.who).map((r) => [r.who, r.who_name]));
  return (
    <div className="overlay clear" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu-panel hist-panel scrolls" role="dialog" aria-label="History">
        <header className="hist-head">
          <h3>History</h3>
          <button className="icon-btn" onClick={() => load()} aria-label="Refresh" title="Refresh">
            <Icon name="refresh" size={16} />
          </button>
          <button className="icon-btn" onClick={onClose} aria-label="Close history" title="Close">
            <Icon name="x" size={18} />
          </button>
        </header>
        {error && <div className="error-text hist-note">{error}</div>}
        {!rows && !error && <div className="muted hist-note">Loading…</div>}
        {rows?.length === 0 && <div className="muted hist-note">Nothing has changed yet.</div>}
        <ul className="hist-list" onClick={(e) => e.target.closest('a') && onClose()}>
          {grouped(rows || []).map((g) => (
            <Entry key={g.rows[0].id} g={g} boards={boards} names={names} />
          ))}
        </ul>
        <footer className="hist-foot menu-buttons">
          {more && <button onClick={() => load(rows[rows.length - 1].id)}>Show older</button>}
          {!DEMO && rows?.length > 0 && (
            <button className="danger-button" onClick={clear}>
              Clear history
            </button>
          )}
          {days && <span className="muted">Kept for {days} days.</span>}
        </footer>
      </div>
    </div>
  );
}
