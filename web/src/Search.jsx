import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Icon } from './icons.jsx';

const TYPE_ICON = { note: 'note', todo: 'todo', image: 'image', file: 'file', link: 'link', board: 'board', column: 'column' };

// Server snippets mark matches with \u0001 … \u0002.
function Snippet({ text }) {
  const parts = String(text || '').split(/\u0001([^\u0002]*)\u0002/);
  return parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}

// The line under the box when a search has no results: why, and what to do about it.
function Status({ answer, onRetry }) {
  if (answer.status === 'ok') return <li className="sr-empty">No matches</li>;
  if (answer.status === 'failed')
    return (
      <li className="sr-empty sr-failed">
        <span role="alert">Search failed: {answer.error.replace(/\.+$/, '')}.</span>{' '}
        {/* No focus on mousedown, so typing, arrows and Esc stay with the search box. */}
        <button className="sr-retry" onMouseDown={(e) => e.preventDefault()} onClick={onRetry}>
          Try again
        </button>
      </li>
    );
  // Loading: say so only when this query failed before ("Try again", or the same query retyped).
  return answer.error ? <li className="sr-empty">Searching…</li> : null;
}

// Search looks top-down from the board you are on: it and every board under it. From Home, everything.
export default function Search({ initial, boardId, boardTitle, onClose }) {
  const within = boardId && boardId !== 'root' ? boardId : null;
  const inParam = within ? `&in=${encodeURIComponent(within)}` : '';
  const [q, setQ] = useState(initial?.tag ? '#' + initial.tag : initial?.q || '');
  const [tags, setTags] = useState([]);
  const [active, setActive] = useState(0);
  // The latest search and how it went. status: 'idle' (empty box), 'loading' (a request is out),
  // 'ok' or 'failed'. results stay from the last answer while the next one loads; error is kept
  // while the same query is tried again, so the panel can say "Searching…" instead of "No matches".
  const [answer, setAnswer] = useState({ query: '', status: 'idle', results: [], error: null });
  const [attempt, setAttempt] = useState(0); // bumped by "Try again"
  const retrying = useRef(false); // the next search is a "Try again": no debounce, shown for a moment
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const results = answer.results;

  useEffect(() => {
    api('GET', `/api/tags${within ? `?in=${encodeURIComponent(within)}` : ''}`)
      .then((r) => setTags(r.tags))
      .catch(() => {});
  }, [within]);

  const tagOnly = /^#[\p{L}\p{N}_-]+$/u.test(q.trim()) ? q.trim().slice(1) : null;
  useEffect(() => {
    let alive = true;
    const query = q.trim();
    if (!query) {
      setAnswer({ query: '', status: 'idle', results: [], error: null });
      return;
    }
    const retry = retrying.current;
    retrying.current = false;
    const t = setTimeout(async () => {
      setAnswer((a) => ({ ...a, query, status: 'loading', error: a.query === query ? a.error : null }));
      const url = (tagOnly ? `/api/search?tag=${encodeURIComponent(tagOnly)}` : `/api/search?q=${encodeURIComponent(query)}`) + inParam;
      const started = Date.now();
      let results, error;
      try {
        results = (await api('GET', url))?.results;
        // A 200 that isn't our JSON (say, a proxy's login page) is a failure too.
        if (!Array.isArray(results)) error = 'Unexpected answer from the server';
      } catch (e) {
        error = e.message || 'Something went wrong';
      }
      // A failed retry stays on "Searching…" for at least 400 ms, so a server that is still
      // down visibly tried again instead of looking like the button did nothing.
      if (error && retry) await new Promise((ok) => setTimeout(ok, 400 - (Date.now() - started)));
      if (!alive) return;
      if (error) setAnswer({ query, status: 'failed', results: [], error });
      else {
        setAnswer({ query, status: 'ok', results, error: null });
        setActive(0);
      }
    }, retry ? 0 : 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, tagOnly, attempt, inParam]);

  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // Esc closes wherever focus is (the input handles its own Esc in onKey).
  useEffect(() => {
    const onEsc = (e) => e.key === 'Escape' && e.target !== inputRef.current && onClose();
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  function open(r) {
    location.hash = r.kind === 'board' ? `#/b/${r.id}` : `#/b/${r.board_id}?focus=${r.id}`;
    onClose();
  }

  // Run the same search again. A click never takes focus (onMouseDown), so focus is moved back to
  // the box only after a keyboard press, which keeps a phone's closed keyboard closed on a tap.
  function retry(e) {
    retrying.current = true;
    setAttempt((n) => n + 1);
    if (document.activeElement === e.currentTarget) inputRef.current?.focus();
  }

  function onKey(e) {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && results[active]) open(results[active]);
  }

  return (
    <div className="overlay search-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="search-panel" role="dialog" aria-label="Search">
        <div className="search-input-row">
          <Icon name="search" size={18} />
          <input ref={inputRef} autoFocus placeholder={within ? `Search in ${boardTitle || 'this board'}, or #tag` : 'Search cards and boards, or #tag'} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} aria-label="Search" />
          <kbd>Esc</kbd>
          <button className="search-cancel" onClick={onClose}>
            Cancel
          </button>
        </div>
        {within && (
          <div className="search-scope">
            <Icon name="board" size={14} />
            <span>
              In <b>{boardTitle || 'this board'}</b> and the boards inside it. Search from Home to look everywhere.
            </span>
          </div>
        )}
        {q.trim() ? (
          <ul className="search-results scrolls" ref={listRef}>
            {results.map((r, i) => (
              <li key={r.kind + r.id} className={i === active ? 'active' : ''} onMouseEnter={() => setActive(i)} onClick={() => open(r)}>
                <Icon name={TYPE_ICON[r.type] || 'note'} size={18} />
                <div className="sr-main">
                  <div className="sr-snippet">
                    <Snippet text={r.snippet || (r.type === 'image' ? 'Image' : r.type === 'file' ? 'File' : r.type)} />
                  </div>
                  <div className="sr-where">{r.kind === 'board' ? (r.board_title ? `Board in ${r.board_title}` : 'Board') : r.board_title}</div>
                </div>
              </li>
            ))}
            {!results.length && answer.query === q.trim() && <Status answer={answer} onRetry={retry} />}
          </ul>
        ) : (
          <div className="tag-cloud scrolls">
            {tags.length ? (
              tags.map((t) => (
                <button key={t.tag} className="tag-chip" onClick={() => setQ('#' + t.tag)}>
                  #{t.tag} <span>{t.count}</span>
                </button>
              ))
            ) : (
              <div className="sr-empty">Write #tags in notes, to-dos or captions to see them here.</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
