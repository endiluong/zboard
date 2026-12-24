import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { Icon } from './icons.jsx';

// Labels are short names on cards. Each name always gets the same colour.
const LABEL_COLORS = ['#c45ba0', '#e2553f', '#d97a2b', '#b58a12', '#3f9b5e', '#2f9a9c', '#4f6fd8', '#8a5cc9'];
export function labelColor(name) {
  let h = 0;
  for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return LABEL_COLORS[h % LABEL_COLORS.length];
}
// Same rule as the server: a label is also the #tag with spaces as dashes.
export const labelTag = (label) => String(label).trim().toLowerCase().replace(/\s+/g, '-');

// Chips on a card. They are tag chips, so clicking one searches for it. `fit` (from fitLabels) shows only
// the chips that fit in its rows, then a "+N" chip for the rest. When not even one fits beside "+N", its name
// is cut short (`fit.squeezed`), and with `counted` (the total shows next to it) it gets the "+N" chip's place.
export function LabelChips({ labels, fit, counted }) {
  if (!labels?.length) return null;
  const shown = fit ? labels.slice(0, fit.shown) : labels;
  const rest = labels.slice(shown.length);
  return (
    <div className={'card-labels' + (fit?.squeezed ? ' squeezed' : '')}>
      {shown.map((l) => (
        <span key={l} className="label-chip tag-chip" data-tag={labelTag(l)} style={{ background: labelColor(l) }} title={`Find cards labelled “${l}”`}>
          {l}
        </span>
      ))}
      {rest.length > 0 && !(fit?.squeezed && counted) && (
        <span className="label-chip label-more" title={rest.join(', ')}>
          +{rest.length}
        </span>
      )}
    </div>
  );
}

// How wide a card must be for its chips to take at most two rows. A card grows from its own width `w`
// up to `max`; chips that still don't fit in two rows hide behind a "+N" chip. `pad` is the space left
// and right of the chips. Chip sizes follow .label-chip in styles.css (12px semibold, 8px side padding,
// 4px gap). `most`: rows allowed, two unless the caller has another room for them. Returns
// { w, shown }, and squeezed (see LabelChips).
const CHIP_PAD = 16;
const CHIP_GAP = 4;
let ctx = null;
const textWidths = new Map();
function chipWidth(label) {
  let tw = textWidths.get(label);
  if (tw == null) {
    if (!ctx) {
      ctx = document.createElement('canvas').getContext('2d');
      ctx.font = `600 12px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
    }
    tw = Math.ceil(ctx.measureText(label).width) + 1;
    if (textWidths.size > 2000) textWidths.clear();
    textWidths.set(label, tw);
  }
  return tw + CHIP_PAD;
}
// Rows the chips take in `room` px, and how many fit with a "+N" chip after them.
function pack(widths, room) {
  let rows = 1;
  let x = 0;
  for (const cw of widths) {
    const c = Math.min(cw, room);
    if (x && x + CHIP_GAP + c > room) {
      rows++;
      x = c;
    } else x += (x ? CHIP_GAP : 0) + c;
  }
  return rows;
}
// Rows of chips that fit in `room` px of height: 22px each, 4px between them. Never less than one.
export const labelRows = (room) => Math.max(1, Math.floor((room + CHIP_GAP) / (22 + CHIP_GAP)));
export function fitLabels(labels, w, max, pad, most = 2) {
  if (!labels?.length || typeof document === 'undefined') return null;
  const widths = labels.map(chipWidth);
  const total = widths.reduce((a, b) => a + b, 0) + CHIP_GAP * (widths.length - 1);
  if (pack(widths, w - pad) <= most) return { w, shown: labels.length };
  // Narrowest width from w to max where everything fits in the rows (a step of 4 px is plenty).
  for (let x = Math.max(w, Math.ceil(total / most) + pad); x <= max; x += 4) {
    if (pack(widths, x - pad) <= most) return { w: x, shown: labels.length };
  }
  // Still too many rows at the widest: show as many as fit with the "+N" chip, and never fewer than one.
  let shown = labels.length - 1;
  const rows = (n) => pack([...widths.slice(0, n), chipWidth(`+${labels.length - n}`)], max - pad);
  while (shown > 1 && rows(shown) > most) shown--;
  return { w: max, shown, squeezed: most === 1 && rows(shown) > 1 };
}

// Pick labels for the selection. `current` maps label -> 'all' | 'some'.
export default function LabelPicker({ current, onToggle, onClose }) {
  const [known, setKnown] = useState([]);
  const [q, setQ] = useState('');
  const input = useRef(null);
  useEffect(() => {
    api('GET', '/api/labels')
      .then((r) => setKnown(r.labels.map((x) => x.label)))
      .catch(() => {});
    input.current?.focus();
  }, []);
  const all = useMemo(() => [...new Set([...Object.keys(current), ...known])], [current, known]);
  const term = q.trim().toLowerCase();
  const shown = term ? all.filter((l) => l.toLowerCase().includes(term)) : all;
  const exact = all.some((l) => l.toLowerCase() === term);

  const add = () => {
    const name = q.trim().replace(/\s+/g, ' ').slice(0, 30);
    if (!name) return;
    const existing = all.find((l) => l.toLowerCase() === name.toLowerCase());
    onToggle(existing || name, true);
    setQ('');
  };

  return (
    <div className="label-pop" onPointerDown={(e) => e.stopPropagation()}>
      <div className="label-search">
        <Icon name="search" size={15} />
        <input
          ref={input}
          value={q}
          placeholder="Find or create a label"
          aria-label="Find or create a label"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
            else if (e.key === 'Escape') onClose();
          }}
        />
      </div>
      <div className="label-list scrolls">
        {shown.map((l) => (
          <button key={l} className={'label-row' + (current[l] ? ' on' : '')} onClick={() => onToggle(l, current[l] !== 'all')} aria-label={'Label ' + l} aria-pressed={current[l] === 'all'}>
            <span className="label-check">{current[l] === 'all' ? '✓' : current[l] === 'some' ? '–' : ''}</span>
            <span className="label-chip" style={{ background: labelColor(l) }}>
              {l}
            </span>
          </button>
        ))}
        {term && !exact && (
          <button className="label-row label-new" onClick={add}>
            <Icon name="plus" size={14} /> Create “{q.trim().slice(0, 30)}”
          </button>
        )}
        {!shown.length && !term && <div className="label-empty">No labels yet. Type a name and press Enter.</div>}
      </div>
    </div>
  );
}
