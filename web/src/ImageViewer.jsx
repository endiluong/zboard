import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';

// Full-screen image viewer. Opens with the whole image fitted to the screen; click (or double-tap)
// zooms to 100 % at that point and back, the wheel and a two-finger pinch zoom around the pointer,
// dragging pans a zoomed image. A click on the dark backdrop or Esc (Board.jsx) closes it.
const PAD = 24;
const MAX = 8;

export default function ImageViewer({ src, onClose }) {
  const box = useRef(null);
  const [nat, setNat] = useState(null); // natural size { w, h }
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [view, setView] = useState(null); // { s, x, y }: scale and top-left of the image on screen
  const V = useRef(null);
  V.current = view;

  const fitScale = nat ? Math.min(1, (vp.w - PAD * 2) / nat.w, (vp.h - PAD * 2) / nat.h) : 1;
  const F = useRef(fitScale);
  F.current = fitScale;

  // Keep the image centred along an axis where it is smaller than the screen, and its edges from
  // coming inside the screen along one where it is bigger.
  const clamp = useCallback(
    (v) => {
      if (!nat) return v;
      const s = Math.min(MAX, Math.max(F.current, v.s));
      const w = nat.w * s;
      const h = nat.h * s;
      const x = w <= vp.w ? (vp.w - w) / 2 : Math.min(0, Math.max(vp.w - w, v.x));
      const y = h <= vp.h ? (vp.h - h) / 2 : Math.min(0, Math.max(vp.h - h, v.y));
      return { s, x, y };
    },
    [nat, vp]
  );
  const fit = useCallback(() => setView(clamp({ s: F.current, x: 0, y: 0 })), [clamp]);

  // Zoom to scale `s`, keeping the image point under screen point (cx, cy) where it is.
  const zoomAt = useCallback(
    (s, cx, cy, from = V.current) => {
      if (!from) return;
      const k = Math.min(MAX, Math.max(F.current, s)) / from.s;
      setView(clamp({ s: from.s * k, x: cx - (cx - from.x) * k, y: cy - (cy - from.y) * k }));
    },
    [clamp]
  );
  const fitted = () => !V.current || V.current.s <= F.current * 1.001;
  const toggleAt = (cx, cy) => {
    if (!fitted()) return fit();
    zoomAt(F.current < 0.75 ? 1 : F.current * 2, cx, cy);
  };

  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // First load, and the screen changing size: fitted stays fitted, a zoom stays clamped.
  const wasFitted = useRef(true);
  useLayoutEffect(() => {
    if (!nat) return;
    if (!V.current || wasFitted.current) fit();
    else setView(clamp(V.current));
  }, [nat, vp, fit, clamp]);
  useEffect(() => {
    wasFitted.current = fitted();
  });

  // Wheel zoom (also a trackpad pinch, which arrives as a wheel with ctrlKey). Non-passive, so the
  // page itself never zooms.
  useEffect(() => {
    const el = box.current;
    const onWheel = (e) => {
      e.preventDefault();
      const v = V.current;
      if (!v) return;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(v.s * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  useEffect(() => {
    const onKey = (e) => {
      const c = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      if (e.key === '+' || e.key === '=') zoomAt((V.current?.s || 1) * 1.5, c.x, c.y);
      else if (e.key === '-') zoomAt((V.current?.s || 1) / 1.5, c.x, c.y);
      else if (e.key === '0') fit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomAt, fit]);

  // Pointer gestures: one pointer pans (and is a click / tap if it barely moved), two pinch.
  const pts = useRef(new Map());
  const g = useRef(null);
  const lastTap = useRef(null);
  const onPointerDown = (e) => {
    if (e.target.closest('.iv-bar')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      box.current.setPointerCapture(e.pointerId); // keep panning when the pointer leaves the window
    } catch {
      /* pointer already gone */
    }
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const v = V.current;
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      g.current = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: v };
    } else if (pts.current.size === 1) {
      g.current = { type: 'pan', sx: e.clientX, sy: e.clientY, v0: v, moved: false, onImg: e.target.tagName === 'IMG', touch: e.pointerType !== 'mouse' };
    }
  };
  const onPointerMove = (e) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const cur = g.current;
    if (!cur) return;
    if (cur.type === 'pinch' && pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = Math.hypot(a.x - b.x, a.y - b.y) / cur.d0;
      const s = Math.min(MAX, Math.max(F.current * 0.999, cur.v0.s * k));
      const r = s / cur.v0.s;
      setView(clamp({ s, x: m.x - (cur.m0.x - cur.v0.x) * r, y: m.y - (cur.m0.y - cur.v0.y) * r }));
    } else if (cur.type === 'pan') {
      const dx = e.clientX - cur.sx;
      const dy = e.clientY - cur.sy;
      if (!cur.moved && Math.hypot(dx, dy) < 5) return;
      cur.moved = true;
      if (cur.v0) setView(clamp({ ...cur.v0, x: cur.v0.x + dx, y: cur.v0.y + dy }));
    }
  };
  const onPointerUp = (e) => {
    if (!pts.current.delete(e.pointerId)) return;
    const cur = g.current;
    if (cur?.type === 'pinch') {
      // Lifting one finger of a pinch: the other carries on as a pan, never as a tap.
      const rest = [...pts.current.values()][0];
      g.current = rest ? { type: 'pan', sx: rest.x, sy: rest.y, v0: V.current, moved: true } : null;
      return;
    }
    g.current = null;
    if (!cur || cur.moved || e.type === 'pointercancel') return;
    if (!cur.touch) {
      // Mouse: a click on the image zooms in / back to fit, a click beside it closes.
      if (cur.onImg || !fitted()) toggleAt(e.clientX, e.clientY);
      else onClose();
      return;
    }
    // Touch: double-tap zooms in / back to fit; a single tap beside a fitted image closes.
    const now = performance.now();
    const prev = lastTap.current;
    if (prev && now - prev.t < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 30) {
      clearTimeout(prev.timer);
      lastTap.current = null;
      toggleAt(e.clientX, e.clientY);
      return;
    }
    const tap = { t: now, x: e.clientX, y: e.clientY };
    if (!cur.onImg && fitted()) tap.timer = setTimeout(() => lastTap.current === tap && onClose(), 320);
    lastTap.current = tap;
  };
  useEffect(() => () => clearTimeout(lastTap.current?.timer), []);

  const zoomBy = (f) => zoomAt((V.current?.s || 1) * f, vp.w / 2, vp.h / 2);
  const pct = view ? Math.round(view.s * 100) : null;
  const isFitted = !view || view.s <= fitScale * 1.001;
  const canZoomIn = view && view.s < MAX - 0.001;

  return (
    <div
      className={'lightbox' + (isFitted ? '' : ' zoomed')}
      ref={box}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      role="dialog"
      aria-label="Image viewer"
    >
      <img
        src={src}
        alt=""
        draggable={false}
        onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
        style={
          nat && view
            ? { width: nat.w, height: nat.h, transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }
            : { visibility: 'hidden' }
        }
      />
      <div className="iv-bar" onPointerDown={(e) => e.stopPropagation()}>
        <button onClick={() => zoomBy(1 / 1.5)} disabled={isFitted} aria-label="Zoom out" data-tip="Zoom out (−)">
          <Icon name="minus" size={18} />
        </button>
        <button className="iv-pct" onClick={() => view && zoomAt(1, vp.w / 2, vp.h / 2)} aria-label="Actual size" data-tip="Actual size">
          {pct != null ? pct + '%' : ''}
        </button>
        <button onClick={() => zoomBy(1.5)} disabled={!canZoomIn} aria-label="Zoom in" data-tip="Zoom in (+)">
          <Icon name="plus" size={18} />
        </button>
        <button onClick={fit} disabled={isFitted} aria-label="Fit to screen" data-tip="Fit to screen (0)">
          <Icon name="fit" size={18} />
        </button>
        <span className="iv-sep" />
        <button onClick={onClose} aria-label="Close" data-tip="Close (Esc)">
          <Icon name="x" size={18} />
        </button>
      </div>
    </div>
  );
}
