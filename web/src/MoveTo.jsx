import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons.jsx';

// Search without accents or capitals, like the big search.
const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
const nameOf = (b) => b.title || (b.id === 'root' ? 'Home' : 'Untitled');

// "Move to board": every board in a tree that folds. A click picks a board and unfolds it; Move moves.
// boards: as /api/boards lists them. here: the board the cards are on. moving: ids of the boards that
// move along (with what is inside them). Neither can be picked.
export default function MoveTo({ boards, here, moving, count, onMove, onClose }) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(null); // the row the keyboard is on; picked too, when it may be
  const [folds, setFolds] = useState({}); // id -> open, where it differs from the start
  const panel = useRef(null);
  const input = useRef(null);
  const list = useRef(null);
  const downOutside = useRef(false);

  const { byId, inside } = useMemo(() => {
    const byId = new Map(boards.map((b) => [b.id, b]));
    const inside = new Map();
    for (const b of boards) if (b.parent_id) inside.set(b.parent_id, [...(inside.get(b.parent_id) || []), b]);
    return { byId, inside };
  }, [boards]);
  // From Home down to the board itself.
  const pathOf = (id) => {
    const out = [];
    for (let b = byId.get(id); b && !out.includes(b); b = byId.get(b.parent_id)) out.unshift(b);
    return out;
  };
  const herePath = new Set(pathOf(here).map((b) => b.id));
  const isOpen = (id) => folds[id] ?? herePath.has(id);
  const opened = useRef(null); // just unfolded: to be scrolled into view with what is inside
  const fold = (id, open) => {
    opened.current = open ? id : null;
    setFolds((f) => ({ ...f, [id]: open }));
  };
  const why = (id) => (id === here ? 'You are here' : pathOf(id).some((b) => moving.has(b.id)) ? 'Being moved' : null);

  const term = plain(q.trim());
  const rows = [];
  const walk = (b, depth) => {
    rows.push({ b, depth });
    if (isOpen(b.id)) for (const c of inside.get(b.id) || []) walk(c, depth + 1);
  };
  if (term) for (const b of boards) plain(nameOf(b)).includes(term) && rows.push({ b, depth: 0 });
  else if (byId.has('root')) walk(byId.get('root'), 0);

  // Only a board that is on screen in the list can be picked: folded away or filtered out, it no longer is.
  const row = rows.find((r) => r.b.id === at);
  const picked = row && !why(at) ? row.b : null;
  const where = (b) => pathOf(b.id).map(nameOf).join(' / ');

  const pick = (id) => {
    if (inside.has(id) && !term && !isOpen(id)) fold(id, true);
    if (!why(id)) setAt(id);
    list.current.focus(); // on a phone this also puts the keyboard away
  };

  useEffect(() => {
    const before = document.activeElement;
    // On a touch screen the box waits for a tap, or the keyboard would cover the boards.
    (matchMedia('(pointer: coarse)').matches ? list : input).current.focus();
    return () => before?.focus?.();
  }, []);
  const ready = boards.length > 0;
  useEffect(() => {
    list.current.querySelector('.move-row.here')?.scrollIntoView({ block: 'center' });
  }, [ready]);
  useEffect(() => {
    list.current.querySelector('.move-row.at')?.scrollIntoView({ block: 'nearest' });
  }, [at]);
  useEffect(() => {
    const show = (id) => document.getElementById('move-' + id)?.scrollIntoView({ block: 'nearest' });
    if (!opened.current) return;
    show(inside.get(opened.current).at(-1).id);
    show(opened.current); // last, so it stays in view above a long list
  }, [folds]); // eslint-disable-line react-hooks/exhaustive-deps

  // While the window is open every key is its own: none may reach the board behind it.
  useEffect(() => {
    const onKey = (e) => {
      e.stopPropagation();
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const typing = e.target === input.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab') {
        const stops = [...panel.current.querySelectorAll('input, button:not(:disabled):not([tabindex="-1"]), [tabindex="0"]')];
        const i = stops.indexOf(document.activeElement);
        const next = e.shiftKey ? (i <= 0 ? stops.length - 1 : i - 1) : i === stops.length - 1 ? 0 : i + 1;
        e.preventDefault();
        stops[next].focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!rows.length) return;
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const i = rows.findIndex((r) => r.b.id === at);
        const from = i >= 0 ? i : term ? (step > 0 ? -1 : rows.length) : rows.findIndex((r) => r.b.id === here);
        setAt(rows[Math.min(rows.length - 1, Math.max(0, from + step))].b.id);
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && row && !term && !(typing && q)) {
        e.preventDefault();
        const open = inside.has(at) && isOpen(at);
        if (e.key === 'ArrowRight') {
          if (inside.has(at)) open ? setAt(inside.get(at)[0].id) : fold(at, true);
        } else if (open) fold(at, false);
        else if (row.b.parent_id) setAt(row.b.parent_id);
      } else if (e.key === 'Enter' && !e.target.closest?.('button')) {
        e.preventDefault();
        if (picked && !e.repeat) onMove(picked.id);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // The same for copy, cut and paste, which the browser sends to the page when no text is selected.
  useEffect(() => {
    const stop = (e) => e.stopPropagation();
    const kinds = ['copy', 'cut', 'paste'];
    for (const k of kinds) window.addEventListener(k, stop, true);
    return () => kinds.forEach((k) => window.removeEventListener(k, stop, true));
  }, []);

  return (
    <div
      className="overlay move-overlay"
      onPointerDown={(e) => (downOutside.current = e.target === e.currentTarget)}
      // By where the press began, so selecting text in the box and letting go outside doesn't close it.
      onClickCapture={(e) => {
        if (!downOutside.current) return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="search-panel move-panel" role="dialog" aria-modal="true" aria-labelledby="move-title" tabIndex={-1} ref={panel}>
        <h3 id="move-title">Move {count === 1 ? 'card' : `${count} cards`} to a board</h3>
        <div className="search-input-row">
          <Icon name="search" size={18} />
          <input ref={input} placeholder="Find a board" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a board" />
        </div>
        <div className="move-list scrolls" role="tree" aria-label="Boards" tabIndex={0} ref={list} aria-activedescendant={row ? 'move-' + at : undefined}>
          {rows.map(({ b, depth }) => {
            const no = why(b.id);
            const open = !term && inside.has(b.id) ? isOpen(b.id) : undefined;
            return (
              <div
                key={b.id}
                id={'move-' + b.id}
                data-board={b.id}
                className={['move-row', b.id === at && 'at', picked === b && 'picked', no && 'no', b.id === here && 'here'].filter(Boolean).join(' ')}
                role="treeitem"
                aria-level={depth + 1}
                aria-expanded={open}
                aria-selected={picked === b}
                aria-disabled={no ? true : undefined}
                style={{ '--depth': Math.min(depth, 8) }}
                onClick={() => pick(b.id)}
              >
                {open === undefined ? (
                  !term && <span className="move-fold" />
                ) : (
                  <button
                    className={open ? 'move-fold open' : 'move-fold'}
                    tabIndex={-1}
                    aria-label={`${open ? 'Close' : 'Open'} ${nameOf(b)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      fold(b.id, !open);
                      list.current.focus();
                    }}
                  >
                    <Icon name="chevronRight" size={16} />
                  </button>
                )}
                <Icon name={b.id === 'root' ? 'home' : 'board'} size={16} />
                <span className="move-name" title={nameOf(b)}>
                  {nameOf(b)}
                  {term && b.parent_id && <span className="move-where">{pathOf(b.parent_id).map(nameOf).join(' / ')}</span>}
                </span>
                {no && <span className="move-why">{no}</span>}
              </div>
            );
          })}
          {!rows.length && <div className="sr-empty">{ready ? 'No board with that name' : 'Loading…'}</div>}
        </div>
        <div className="move-foot">
          <span className="move-to" title={picked ? where(picked) : undefined}>
            {picked ? (
              <>
                To <b>{nameOf(picked)}</b>
              </>
            ) : (
              'Pick a board'
            )}
          </span>
          <div className="confirm-buttons">
            <button onClick={onClose}>Cancel</button>
            <button className="move-go" disabled={!picked} onClick={() => onMove(picked.id)}>
              Move
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
