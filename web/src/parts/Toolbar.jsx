// The bar on the left (at the bottom on a phone): what can be added, or the actions of what is selected.
import { useEffect, useRef, useState } from 'react';
import { ARROW_COLORS } from '../arrows.js';
import ColorPicker from '../ColorPicker.jsx';
import { DEMO } from '../demo.js';
import { Icon } from '../icons.jsx';
import LabelPicker from '../Labels.jsx';
import { pageInks } from '../ink.js';
import { fileUrl, isPdf } from '../pdf.js';
import { canAdd, isMaster, mayArrange, owns } from '../role.js';
import { readable } from '../text.js';
import { TOOLS } from '../tools.js';
import { line } from '../shade.js';

// app: what Board.jsx can do. arrow: the selected one, { a, st: its look }. hidden: no actions now. connecting: an arrow
// waits for the card it goes to.
export default function Toolbar({ app, cards, files, sel, arrow, hidden, moving, connecting }) {
  const { addTool, openTool, undo, openDrawing, takePhoto, openCard, startEdit, editCard, openInk, editImage, toggleCover, openMoveTo, canMove, setColor, setStrip, toggleLabel, arrangeGrid, arrangeByLabel, arrangeTight, evenImages, patchArrow, deleteArrow, pickColourFrom, readInCard, duplicate, copy, bringToFront, sendToBack, deleteCards } = app;
  const aside = useRef(null);
  const [pop, setPop] = useState(null); // open popover: { kind, top, left, bottom }
  useEffect(() => setPop(null), [sel, arrow?.a.id, moving, connecting]);
  const single = sel.size === 1 ? cards[[...sel][0]] : null;
  const actionsOn = !hidden && (sel.size > 0 || !!arrow);
  const openPop = (kind) => (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const w = aside.current.parentElement.getBoundingClientRect();
    setPop((p) => (p?.kind === kind ? null : { kind, top: Math.max(8, r.top - w.top), left: r.right - w.left + 8, bottom: w.bottom - r.top + 8 }));
  };
  const act = (label, icon, onClick, extra = {}) => (
    <button key={label} className={'tool act' + (extra.cls ? ' ' + extra.cls : '') + (extra.on ? ' on' : '') + (extra.pop && pop?.kind === extra.pop ? ' open' : '')} onClick={onClick} data-tip={extra.tip || label} aria-label={extra.aria || label} aria-pressed={extra.pressed}>
      {typeof icon === 'string' ? <Icon name={icon} size={22} /> : icon}
      <span>{label}</span>
    </button>
  );
  const selCards = [...sel].map((id) => cards[id]).filter(Boolean);
  // On a phone the actions of these cards fill the bar: there "Move to board" and Caption are the first rows under More.
  // With a mouse there is no Arrow in it, and only a picture has that many.
  const fullBar = (app.startArrow ? ['image', 'file', 'board', 'link'] : ['image']).includes(single?.type) && !single.column_id && owns(single);
  const captionInMore = !!app.startArrow && fullBar && (single.type === 'image' || single.type === 'file');
  const labelState = {};
  for (const c of selCards) for (const l of c.data.labels || []) labelState[l] = (labelState[l] || 0) + 1;
  for (const l of Object.keys(labelState)) labelState[l] = labelState[l] === selCards.length ? 'all' : 'some';

  const weightIcon = (st, size) => (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
      <line x1="3" y1="11" x2="19" y2="11" stroke="currentColor" strokeWidth={st.width + 0.5} strokeLinecap="round" />
    </svg>
  );

  function panelButtons() {
    if (connecting)
      return [
        act('Cancel', 'x', app.stopArrow),
        <p key="say" className="tb-say" role="status">
          Tap the card to connect to
        </p>,
      ];
    const back = act('Done', 'chevronLeft', app.deselect, { tip: 'Done (Esc)' });
    if (arrow) {
      const { a, st } = arrow;
      if (!owns(a)) return [back];
      return [
        back,
        act('Color', <span className="arrow-color-dot" style={{ background: line(a.color) || 'var(--arrow)' }} />, openPop('arrowColor'), { aria: 'Arrow colour', pop: 'arrowColor' }),
        act('Start', 'arrowStart', () => patchArrow(a.id, { data: { start: !st.start } }), { on: st.start, pressed: st.start, aria: 'Start arrowhead', tip: 'Arrowhead at start' }),
        act('End', 'arrowEnd', () => patchArrow(a.id, { data: { end: !st.end } }), { on: st.end, pressed: st.end, aria: 'End arrowhead', tip: 'Arrowhead at end' }),
        act('Label', 'label', openPop('arrowLabel'), { aria: 'Label', pop: 'arrowLabel', tip: 'Label (or double-click the arrow)' }),
        act('Dashed', 'dashed', () => patchArrow(a.id, { data: { dashed: !st.dashed } }), { on: st.dashed, pressed: st.dashed, cls: 'low-extra' }),
        act(
          'Weight',
          weightIcon(st, 22),
          () => patchArrow(a.id, { data: { weight: (st.weight % 3) + 1 } }),
          { tip: `Weight: ${['thin', 'normal', 'thick'][st.weight - 1]} (click to change)`, cls: 'low-extra' }
        ),
        act('More', 'dots', openPop('arrowMore'), { aria: 'More actions', pop: 'arrowMore', cls: 'low-only' }),
        isMaster() && act('Delete', 'trash', () => deleteArrow(a.id), { aria: 'Delete arrow', tip: 'Delete (Del)' }),
      ];
    }
    const out = [back];
    const t = single?.type;
    const own = selCards.every(owns);
    if (single && !own) {
      // Somebody else's card: it can be looked at.
      if (t === 'board' || t === 'link' || t === 'image') out.push(act('Open', 'open', () => openCard(single)));
      else if (t === 'file') out.push(act(readable(files[single.data.fileId]) ? 'Read' : 'Download', readable(files[single.data.fileId]) ? 'open' : 'download', () => openCard(single)));
    } else if (single) {
      if (t === 'board') out.push(act('Open', 'open', () => openCard(single)), act('Cover', 'image', () => toggleCover(single.id), { tip: 'Cover: icon, text and colour' }));
      else if (t === 'link') out.push(act('Open', 'open', () => openCard(single)), act('Edit', 'edit', () => startEdit(single.id), { aria: 'Edit link', tip: 'Edit link (Enter)' }));
      else if (t === 'image') {
        if (!single.column_id) out.push(act('Draw on', 'draw', () => openInk(single), { aria: 'Draw on image', tip: 'Draw on image' }));
        out.push(act('Edit', 'crop', () => editImage(single.id), { aria: 'Edit image', tip: 'Crop and rotate' }), act('Caption', 'caption', () => editCard(single.id), { tip: 'Caption (searchable)', cls: captionInMore && 'tool-extra' }));
      } else if (t === 'file') {
        const read = readable(files[single.data.fileId]);
        const pdf = read && isPdf(files[single.data.fileId]);
        out.push(act(read ? 'Read' : 'Download', read ? 'open' : 'download', () => openCard(single), { tip: read ? 'Read (double-click)' : 'Download' }));
        if (pdf) out.push(act('Draw on', 'draw', () => app.drawOnPdf(single), { aria: 'Draw on PDF', tip: 'Draw on its pages' }));
        out.push(act('Caption', 'caption', () => editCard(single.id), { tip: 'Caption (searchable)', cls: captionInMore && 'tool-extra' }));
      } else if (t === 'drawing') out.push(act('Edit', 'draw', () => openDrawing(single), { aria: 'Edit drawing', tip: 'Edit drawing (double-click)' }));
      else out.push(act('Edit', 'edit', () => startEdit(single.id), { tip: 'Edit (Enter)' }));
    }
    if (single && !single.column_id && canAdd() && app.startArrow) out.push(act('Arrow', 'arrowEnd', () => app.startArrow(single.id), { aria: 'Connect with an arrow', tip: 'Connect with an arrow' }));
    if (own && !selCards.every((c) => c.type === 'drawing' || c.type === 'color')) out.push(act('Color', 'palette', openPop('color'), { aria: 'Colour', pop: 'color', tip: 'Colour' }));
    const tidy = selCards.every(mayArrange);
    if (tidy) out.push(act('Labels', 'tag', openPop('labels'), { pop: 'labels', tip: 'Labels (searchable)' }));
    if (tidy && selCards.filter((c) => !c.column_id).length > 1) out.push(act('Arrange', 'grid', openPop('arrange'), { pop: 'arrange', aria: 'Arrange', tip: 'Arrange: tidy grid, group by label, pack tight, even image sizes' }));
    if (selCards.length && canMove([...sel])) out.push(act('Move', 'moveTo', () => openMoveTo([...sel]), { aria: 'Move to board', tip: 'Move to another board', cls: fullBar && 'tool-extra' }));
    out.push(act('More', 'dots', openPop('more'), { pop: 'more', aria: 'More actions', tip: 'More' }));
    return out;
  }

  function popContent() {
    const close = () => setPop(null);
    const row = (label, icon, onClick, extra = {}) =>
      extra.href ? (
        <a key={label} className="pop-row" href={extra.href} download={extra.download} onClick={close}>
          <Icon name={icon} size={16} />
          {label}
        </a>
      ) : (
        <button
          key={label}
          className={'pop-row' + (extra.cls ? ' ' + extra.cls : '') + (extra.danger ? ' danger' : '') + (extra.on ? ' on' : '')}
          aria-pressed={extra.on}
          onClick={() => {
            if (!extra.stay) close();
            onClick();
          }}
        >
          {typeof icon === 'string' ? <Icon name={icon} size={16} /> : icon}
          {label}
          {extra.keys && <kbd>{extra.keys}</kbd>}
        </button>
      );
    if (pop.kind === 'addMore')
      return (
        <div className="pop-menu">
          {TOOLS.filter((t) => t.extra).map((t) => row(t.label, t.icon, () => addTool(t.kind)))}
          {row('Camera', 'camera', () => takePhoto(), { cls: 'pop-low' })}
        </div>
      );
    if (pop.kind === 'color')
      return (
        <ColorPicker
          bg={single?.color ?? null}
          strip={single?.data.strip ?? null}
          showStrip={!selCards.every((c) => c.type === 'board')}
          onBg={(c) => setColor(c)}
          onStrip={(c) => setStrip(c)}
        />
      );
    if (pop.kind === 'arrange') {
      const imgCount = selCards.filter((c) => c.type === 'image' && !c.column_id).length;
      return (
        <div className="pop-menu">
          {row('Tidy grid', 'grid', arrangeGrid)}
          {row('Group by label', 'tag', arrangeByLabel)}
          {row('Pack tight', 'pack', arrangeTight)}
          {imgCount > 1 && selCards.every(owns) && row('Even out image sizes', 'resize', evenImages)}
        </div>
      );
    }
    if (pop.kind === 'labels') return <LabelPicker current={labelState} onToggle={toggleLabel} onClose={close} />;
    if (pop.kind === 'arrowColor' && arrow)
      return (
        <div className="pop-swatches">
          {ARROW_COLORS.map((c) => (
            <button
              key={c || 'default'}
              className={'swatch' + ((arrow.a.color || null) === c ? ' on' : '')}
              style={{ background: line(c) || 'var(--arrow)' }}
              onClick={() => {
                patchArrow(arrow.a.id, { color: c });
                close();
              }}
              data-tip={c ? c : 'Default grey'}
              aria-label={'Arrow colour ' + (c || 'default')}
            />
          ))}
        </div>
      );
    // On a very low screen, where the bar has no room for them.
    if (pop.kind === 'arrowMore' && arrow) {
      const { a, st } = arrow;
      return (
        <div className="pop-menu">
          {row('Dashed', 'dashed', () => patchArrow(a.id, { data: { dashed: !st.dashed } }), { on: st.dashed, stay: true })}
          {row('Weight', weightIcon(st, 16), () => patchArrow(a.id, { data: { weight: (st.weight % 3) + 1 } }), { stay: true })}
        </div>
      );
    }
    if (pop.kind === 'arrowLabel' && arrow) return arrowLabelInput(close);
    if (pop.kind === 'more') {
      const ids = [...sel];
      const own = selCards.every(owns);
      const rows = [];
      if (fullBar && canMove(ids)) rows.push(row('Move to board', 'moveTo', () => openMoveTo(ids), { cls: 'pop-phone' }));
      if (captionInMore) rows.push(row('Caption', 'caption', () => editCard(single.id), { cls: 'pop-phone' }));
      if (single?.type === 'image') {
        const f = files[single.data.fileId];
        rows.push(
          row('Open full size', 'open', () => openCard(single)),
          row('Download original', 'download', null, { href: `/files/${single.data.fileId}?original=1`, download: f?.name || 'image' }),
          !DEMO && isMaster() && single.data.ink && row('Download with drawing', 'download', null, { href: `/api/cards/${single.id}/picture`, download: '' }),
          canAdd() && row('Pick a colour…', 'eyedropper', () => pickColourFrom(single)),
          own && row('Replace image…', 'replace', () => app.replaceImage(single.id))
        );
      }
      if (single?.type === 'file') {
        const f = files[single.data.fileId];
        if (readable(f)) rows.push(row('Read', 'open', () => openCard(single)), row('Read here', 'book', () => readInCard(single.id)));
        rows.push(row('Download', 'download', null, { href: fileUrl(single.data.fileId), download: f?.name || 'file' }));
        if (!DEMO && isMaster() && pageInks(single.data).length) rows.push(row('Download with drawings', 'download', null, { href: `/api/cards/${single.id}/pdf`, download: '' }));
      }
      rows.push(
        canAdd() && row('Duplicate', 'duplicate', () => duplicate(ids), { keys: 'Ctrl+D' }),
        row('Copy', 'copy', () => copy(ids), { keys: 'Ctrl+C' }),
        own && row('Bring to front', 'front', () => bringToFront(ids)),
        own && row('Send to back', 'back', () => sendToBack(ids)),
        isMaster() && row('Delete', 'trash', () => deleteCards(ids), { danger: true, keys: 'Del' })
      );
      return <div className="pop-menu">{rows}</div>;
    }
    return null;
  }

  function arrowLabelInput(close) {
    const a = arrow.a;
    return (
      <input
        className="arrow-label-input"
        autoFocus
        placeholder="Label"
        defaultValue={a.label || ''}
        aria-label="Arrow label"
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur();
          if (e.key === 'Escape') {
            e.target.value = a.label || '';
            e.target.blur();
          }
        }}
        onBlur={(e) => {
          const label = e.target.value.trim() || null;
          if (label !== (a.label || null)) patchArrow(a.id, { label });
          close();
        }}
      />
    );
  }

  return (
    <>
      <aside ref={aside} className={actionsOn ? 'toolbar show-actions' : 'toolbar'}>
        {!canAdd() && (
          <div className="tb-panel tb-tools view-only" aria-hidden={actionsOn || undefined}>
            <Icon name="eye" size={22} />
            <span>View only</span>
          </div>
        )}
        {canAdd() && (
          <div className="tb-panel tb-tools" aria-hidden={actionsOn || undefined}>
            {TOOLS.map((t) => (
              <button key={t.kind} className={t.extra ? 'tool tool-extra' : 'tool'} onPointerDown={(e) => openTool(t.kind, e)} data-tip={`${t.label} — click or drag`} aria-label={t.label} tabIndex={actionsOn ? -1 : undefined}>
                <Icon name={t.icon} size={22} />
                <span>{t.label}</span>
              </button>
            ))}
            <button className="tool" onClick={() => openDrawing(null)} data-tip="Draw (pen, mouse or finger)" aria-label="Draw" tabIndex={actionsOn ? -1 : undefined}>
              <Icon name="draw" size={22} />
              <span>Draw</span>
            </button>
            <button className="tool tool-camera" onClick={() => takePhoto()} data-tip="Take a photo" aria-label="Camera" tabIndex={actionsOn ? -1 : undefined}>
              <Icon name="camera" size={22} />
              <span>Camera</span>
            </button>
            <div className="tool-sep" />
            <button className="tool" onClick={undo} data-tip="Undo (Ctrl+Z)" aria-label="Undo" tabIndex={actionsOn ? -1 : undefined}>
              <Icon name="undo" size={22} />
              <span>Undo</span>
            </button>
            <button className={'tool tool-more' + (pop?.kind === 'addMore' ? ' open' : '')} onClick={openPop('addMore')} aria-label="More things to add" tabIndex={actionsOn ? -1 : undefined}>
              <Icon name="dots" size={22} />
              <span>More</span>
            </button>
          </div>
        )}
        <div className="tb-panel tb-actions item-actions" aria-label="Selected item actions">
          {actionsOn && panelButtons()}
        </div>
      </aside>
      {pop && (
        <div className="action-pop" style={{ '--pop-top': pop.top + 'px', '--pop-left': pop.left + 'px', '--pop-bottom': pop.bottom + 'px' }} onPointerDown={(e) => e.stopPropagation()}>
          {popContent()}
        </div>
      )}
    </>
  );
}
