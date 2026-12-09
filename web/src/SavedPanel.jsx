import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import { hostOf } from './util.js';

export const CLIP_DRAG_TYPE = 'application/x-zboard-clip';
const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const HOLD_MS = 300;
const NARROW = '(max-width: 700px)'; // same breakpoint as the phone strip in styles.css

// Tile grid. Desktop: squares in as many columns as fit (two in the 320px panel), scrolled down.
// Phones: one row of squares as tall as the strip, scrolled sideways.
const PAD = 10;
const GAP = 10;
const MIN_TILE = 132;
const OVERSCAN = 2; // rows (or columns on phones) kept beyond each edge of the view

// Where every tile goes, and which ones are near enough to the view to be worth rendering. Only those
// are mounted, so a few hundred saved items cost the same as a dozen, and their pictures load as they
// scroll into view.
function useTileLayout(ref, count) {
  const [box, setBox] = useState({ w: 0, h: 0, pos: 0, row: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const narrow = typeof matchMedia === 'function' ? matchMedia(NARROW) : null;
    let frame = 0;
    const read = () => {
      frame = 0;
      const row = !!narrow?.matches;
      const next = { w: el.clientWidth, h: el.clientHeight, pos: row ? el.scrollLeft : el.scrollTop, row };
      setBox((b) => (b.w === next.w && b.h === next.h && b.pos === next.pos && b.row === next.row ? b : next));
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    el.addEventListener('scroll', soon, { passive: true });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(soon) : null;
    ro?.observe(el);
    narrow?.addEventListener?.('change', soon);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', soon);
      ro?.disconnect();
      narrow?.removeEventListener?.('change', soon);
    };
  }, [ref]);

  const w = box.w || 320;
  const h = box.h || 600;
  if (box.row) {
    const tile = Math.max(60, h - 2 * PAD);
    const step = tile + GAP;
    const first = Math.max(0, Math.floor((box.pos - PAD) / step) - OVERSCAN);
    const last = Math.min(count - 1, Math.ceil((box.pos + w - PAD) / step) + OVERSCAN);
    return {
      tile,
      track: { width: count ? 2 * PAD + count * step - GAP : 0, height: '100%' },
      first,
      last,
      at: (i) => ({ left: PAD + i * step, top: PAD }),
    };
  }
  const cols = Math.max(1, Math.floor((w - 2 * PAD + GAP) / (MIN_TILE + GAP)));
  const tile = Math.floor((w - 2 * PAD - (cols - 1) * GAP) / cols);
  const step = tile + GAP;
  const rows = Math.ceil(count / cols);
  const firstRow = Math.max(0, Math.floor((box.pos - PAD) / step) - OVERSCAN);
  const lastRow = Math.ceil((box.pos + h - PAD) / step) + OVERSCAN;
  return {
    tile,
    track: { height: rows ? 2 * PAD + rows * step - GAP : 0 },
    first: firstRow * cols,
    last: Math.min(count - 1, (lastRow + 1) * cols - 1),
    at: (i) => ({ left: PAD + (i % cols) * step, top: PAD + Math.floor(i / cols) * step }),
  };
}

// Phones and tablets: hold an item, then drag it out onto the board (the browser's own drag and drop
// doesn't work there, and holding a picture opened iOS's "Save image / Copy" menu instead). Moving
// before the hold scrolls the list as usual.
function useTouchPickUp(ref, clip, onLift) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer = 0;
    let start = null;
    let lifted = false;
    const reset = () => {
      clearTimeout(timer);
      start = null;
      lifted = false;
    };
    const down = (e) => {
      if (e.touches.length !== 1 || e.target.closest('button')) return;
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY };
      timer = setTimeout(() => {
        lifted = true;
        navigator.vibrate?.(10);
        onLift.current?.start(clip, start.x, start.y);
      }, HOLD_MS);
    };
    const move = (e) => {
      if (!start) return;
      const t = e.touches[0];
      if (lifted) {
        e.preventDefault(); // the finger drags the item, not the list
        onLift.current?.move(t.clientX, t.clientY);
      } else if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > 8) reset(); // a scroll
    };
    const up = (e) => {
      if (lifted) {
        e.preventDefault();
        const t = e.changedTouches[0];
        onLift.current?.end(t.clientX, t.clientY, e.type === 'touchend');
      }
      reset();
    };
    const menu = (e) => e.preventDefault(); // Android's long-press menu
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up, { passive: false });
    el.addEventListener('touchcancel', up, { passive: false });
    el.addEventListener('contextmenu', menu);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
      el.removeEventListener('contextmenu', menu);
    };
  }, [ref, clip, onLift]);
}

function SavedItem({ clip, children, onLift, style }) {
  const ref = useRef(null);
  useTouchPickUp(ref, clip, onLift);
  return (
    <div
      ref={ref}
      className="saved-item"
      style={style}
      data-clip-id={clip.id}
      draggable={!TOUCH}
      onDragStart={(e) => {
        e.dataTransfer.setData(CLIP_DRAG_TYPE, clip.id);
        e.dataTransfer.effectAllowed = 'copyMove';
      }}
    >
      {children}
    </div>
  );
}

function ghostSrc(clip) {
  const id = clip.kind === 'image' ? clip.data.fileId : clip.data.image;
  return id ? `/files/${id}/thumb` : null;
}

// Fades in once loaded, so a fast scroll shows grey squares filling in rather than pictures popping.
function Thumb({ id }) {
  const [ready, setReady] = useState(false);
  return (
    <img
      className={'saved-thumb' + (ready ? ' ready' : '')}
      src={`/files/${id}/thumb`}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onLoad={() => setReady(true)}
      onError={() => setReady(true)}
    />
  );
}

function Preview({ clip }) {
  const d = clip.data;
  if (clip.kind === 'image') return <Thumb id={d.fileId} />;
  if (clip.kind === 'link')
    return (
      <div className={'saved-link' + (d.image ? ' has-image' : '')}>
        {d.image && <Thumb id={d.image} />}
        <div className="saved-caption">
          <div className="saved-title">{d.title || d.url}</div>
          <div className="saved-site">{d.site || hostOf(d.url)}</div>
        </div>
      </div>
    );
  return <div className="saved-text">{d.text}</div>;
}

// Inbox of things saved with the browser extension. Drag one onto the board to make it a card.
// onDropAt(clipId, clientX, clientY) places it where the finger let go; false if that isn't the board.
export default function SavedPanel({ clips, boardId, boardTitles, onPlace, onDropAt, onDelete, onClose }) {
  const [scope, setScope] = useState('board');
  const [ghost, setGhost] = useState(null); // { clip, x, y } while a finger carries an item
  const list = scope === 'board' ? clips.filter((c) => c.board_id === boardId) : clips;
  const lift = useRef(null);
  const carried = useRef(null);
  const listRef = useRef(null);
  const grid = useTileLayout(listRef, list.length);
  useEffect(() => {
    listRef.current?.scrollTo?.(0, 0);
  }, [scope]);
  lift.current = {
    start: (clip, x, y) => {
      carried.current = clip;
      setGhost({ clip, x, y });
    },
    move: (x, y) => setGhost((g) => g && { ...g, x, y }),
    end: (x, y, dropped) => {
      const clip = carried.current;
      carried.current = null;
      setGhost(null);
      if (clip && dropped) onDropAt?.(clip.id, x, y);
    },
  };
  return (
    <aside className="saved-panel" aria-label="Saved items">
      <header className="saved-head">
        <div className="saved-heading">Saved items</div>
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={scope === 'board'} className={scope === 'board' ? 'on' : ''} onClick={() => setScope('board')}>
            This board
          </button>
          <button role="tab" aria-selected={scope === 'all'} className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
            All boards
          </button>
        </div>
        <button className="icon-btn" onClick={onClose} data-tip="Close" aria-label="Close saved items">
          <Icon name="x" size={18} />
        </button>
      </header>
      <div className="saved-list scrolls" ref={listRef}>
        {list.length > 0 && (
          <div className="saved-track" style={grid.track}>
            {list.slice(grid.first, grid.last + 1).map((clip, k) => (
              <SavedItem key={clip.id} clip={clip} onLift={lift} style={{ ...grid.at(grid.first + k), width: grid.tile, height: grid.tile }}>
                <Preview clip={clip} />
                <div className="saved-foot">
                  <span className="saved-from">
                    {scope === 'all' && clip.board_id !== boardId ? `${boardTitles[clip.board_id] || 'Another board'} · ` : ''}
                    {clip.data.page_url ? hostOf(clip.data.page_url) : ''}
                  </span>
                  <button className="icon-btn" onClick={() => onPlace(clip.id)} data-tip="Add to this board" aria-label="Add to this board">
                    <Icon name="plus" size={16} />
                  </button>
                  <button className="icon-btn danger" onClick={() => onDelete(clip.id)} data-tip="Delete" aria-label="Delete saved item">
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </SavedItem>
            ))}
          </div>
        )}
        {!list.length && (
          <div className="saved-empty">
            {scope === 'board' ? 'Nothing saved to this board yet.' : 'Nothing saved yet.'} Save images, links and text from any web page with the ZBoard Clipper extension (Menu → Browser extension), then drag them onto the board.
          </div>
        )}
      </div>
      {ghost && (
        <div className="saved-ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">
          {ghostSrc(ghost.clip) ? <img src={ghostSrc(ghost.clip)} alt="" /> : <div className="saved-ghost-text">{ghost.clip.data.text || ghost.clip.data.title || ghost.clip.data.url}</div>}
        </div>
      )}
    </aside>
  );
}
