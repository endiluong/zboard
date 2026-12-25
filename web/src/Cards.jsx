import { Fragment, Suspense, lazy, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { defineElementTypes } from '@scope/board-react';
import { cardFileId, hostOf, htmlText, isWebLink, sanitize, uid } from './util.js';
import { canAdd, owns } from './role.js';
import { Icon } from './icons.jsx';
import { CoverTile } from './Cover.jsx';
import { strokePath } from './ink.js';
import { LabelChips, fitLabels, labelRows } from './Labels.jsx';
import { rotatedImgStyle } from './ImageEditor.jsx';
import { inkFor } from './Cover.jsx';
import { colorName } from './colorNames.js';
import { PDF_SUPPORTED, isPdf } from './pdf.js';
import { formatDuration, isVideo, videoUrl } from './video.js';
import { formatBytes } from './Menu.jsx';
import { TEXT_MAX, isMarkdown, isText, useTextHtml } from './text.js';

const LABEL_PAD = 24; // the space left and right of a card's label chips (styles.css, .card-labels)

// A PDF read inside its card: with pdf.js, loaded only when it is first used (PdfReader.jsx).
const CardPdf = lazy(() => import('./PdfReader.jsx').then((m) => ({ default: m.CardPdf })));

const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

// Card colour: the old named pastels ('yellow', …) are classes; a picked colour is a hex value.
export const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

// lowRes is 'thumb' | 'mini' | 'micro' (older code passed true/false).
const sizeName = (v) => (v === true ? 'mini' : v === false || !v ? 'thumb' : v);

// A picture that never shows the browser's broken-image icon. Until it has loaded it is invisible, so the
// card's own colour (and a soft shimmer, see styles.css) shows instead. A request that drops (a weak
// mobile signal) is tried again after 1, 3 and 10 s, then whenever the connection comes back or the app
// is opened again. Switching src (zooming swaps thumb ↔ mini) keeps the loaded picture visible.
const RETRY_MS = [1000, 3000, 10000];
export function SafeImg({ src, ...rest }) {
  const [st, setSt] = useState({ src, tries: 0, status: 'loading' });
  if (st.src !== src) setSt((p) => ({ src, tries: 0, status: p.status === 'loaded' ? 'loaded' : 'loading' }));
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el?.complete && el.naturalWidth > 0) setSt((p) => (p.status === 'loaded' ? p : { ...p, status: 'loaded' }));
  }, []);
  useEffect(() => {
    if (st.status !== 'failed') return;
    const again = () => setSt((p) => (p.status === 'failed' ? { ...p, tries: p.tries + 1, status: 'retry' } : p));
    if (st.tries < RETRY_MS.length) {
      const t = setTimeout(again, RETRY_MS[st.tries]);
      return () => clearTimeout(t);
    }
    const onVisible = () => document.visibilityState === 'visible' && again();
    addEventListener('online', again);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      removeEventListener('online', again);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [st.status, st.tries]);
  const url = st.tries ? `${src}${src.includes('?') ? '&' : '?'}r=${st.tries}` : src;
  return (
    <img
      ref={ref}
      src={url}
      data-img={st.status === 'loaded' ? 'loaded' : 'loading'}
      onLoad={() => setSt((p) => (p.status === 'loaded' ? p : { ...p, status: 'loaded' }))}
      onError={() => setSt((p) => ({ ...p, status: 'failed' }))}
      {...rest}
    />
  );
}

function placeCaretAtEnd(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const s = window.getSelection();
  s.removeAllRanges();
  s.addRange(range);
}

// Wrap #tags in text nodes (outside links) with clickable chips. Display only, never saved.
const TAG_RE = /(^|[^\p{L}\p{N}_&#/])#([\p{L}\p{N}_-]{1,50})/gu;
function decorateTags(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (walker.currentNode.nodeValue.includes('#') && !walker.currentNode.parentElement.closest('a')) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue;
    TAG_RE.lastIndex = 0;
    if (!TAG_RE.test(text)) continue;
    TAG_RE.lastIndex = 0; // matchAll starts from lastIndex
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of text.matchAll(TAG_RE)) {
      const start = m.index + m[1].length;
      frag.append(text.slice(last, start));
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      chip.dataset.tag = m[2].toLowerCase();
      chip.textContent = '#' + m[2];
      frag.append(chip);
      last = start + 1 + m[2].length;
    }
    frag.append(text.slice(last));
    node.replaceWith(frag);
  }
}

function NoteBody({ card, editing, actions }) {
  const ref = useRef(null);
  const html = card.data.html || '';
  useLayoutEffect(() => {
    const el = ref.current;
    el.innerHTML = sanitize(html);
    if (editing) {
      el.focus();
      placeCaretAtEnd(el);
    } else {
      decorateTags(el);
    }
  }, [html, editing]);
  return (
    <div
      ref={ref}
      className="note-body rich"
      contentEditable={editing ? 'true' : 'false'}
      suppressContentEditableWarning
      data-placeholder="Write something…"
      onBlur={() => editing && actions.finishNote(card.id, sanitize(ref.current.innerHTML))}
    />
  );
}

function TodoBody({ card, editing, actions }) {
  const locked = !owns(card);
  const items = card.data.items || [];
  const focusNext = useRef(null);
  const titleRef = useRef(null);
  const save = (patch) => actions.saveData(card.id, patch);

  useEffect(() => {
    if (editing) titleRef.current?.focus();
  }, [editing]);
  useLayoutEffect(() => {
    if (focusNext.current) {
      const el = document.querySelector(`[data-item-id="${focusNext.current}"]`);
      focusNext.current = null;
      el?.focus();
    }
  });

  function addAfter(index) {
    const item = { id: uid(), text: '', done: false };
    const next = [...items];
    next.splice(index + 1, 0, item);
    focusNext.current = item.id;
    save({ items: next });
  }

  return (
    <div className="todo-body">
      <input
        ref={titleRef}
        className="todo-title"
        readOnly={locked}
        placeholder="To-do list"
        defaultValue={card.data.title || ''}
        key={'t' + (card.data.title || '')}
        onBlur={(e) => {
          if (e.target.value !== (card.data.title || '')) save({ title: e.target.value });
          if (editing) actions.stopEdit(card.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (locked) return;
            if (items.length) document.querySelector(`[data-item-id="${items[0].id}"]`)?.focus();
            else addAfter(-1);
          }
        }}
      />
      <ul className="todo-items">
        {items.map((it, i) => (
          <li key={it.id} className={it.done ? 'done' : ''}>
            <input
              type="checkbox"
              checked={!!it.done}
              disabled={locked}
              onChange={() => save({ items: items.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)) })}
              aria-label="Done"
            />
            <input
              className="todo-text"
              readOnly={locked}
              data-item-id={it.id}
              defaultValue={it.text}
              key={it.id + ':' + it.text}
              placeholder="Item"
              onBlur={(e) => {
                if (e.target.value !== it.text) save({ items: items.map((x) => (x.id === it.id ? { ...x, text: e.target.value } : x)) });
              }}
              onKeyDown={(e) => {
                if (locked) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const text = e.target.value;
                  const next = items.map((x) => (x.id === it.id ? { ...x, text } : x));
                  const item = { id: uid(), text: '', done: false };
                  next.splice(i + 1, 0, item);
                  focusNext.current = item.id;
                  save({ items: next });
                } else if (e.key === 'Backspace' && !e.target.value) {
                  e.preventDefault();
                  focusNext.current = items[i - 1]?.id ?? null;
                  save({ items: items.filter((x) => x.id !== it.id) });
                }
              }}
            />
          </li>
        ))}
      </ul>
      {!locked && (
        <button className="todo-add" onClick={() => addAfter(items.length - 1)}>
          <Icon name="plus" size={14} /> Add item
        </button>
      )}
    </div>
  );
}

function ImageBody({ card, editing, selected, inColumn, file, actions, lowRes, labelFit }) {
  const d = card.data;
  const fileId = d.fileId;
  useEffect(() => {
    if (fileId && !file) actions.ensureFile(fileId);
  }, [fileId, file, actions]);
  const site = isWebLink(d.source_url) ? hostOf(d.source_url) : ''; // never a link that isn't a web address
  // Crop and rotation are drawn, never baked into the file: a stage the size of the whole
  // (rotated) picture, shifted so the crop box fills the frame.
  const rot = d.rotate || 0;
  const known = file?.width && file?.height;
  const rw = known ? (rot % 180 ? file.height : file.width) : 1;
  const rh = known ? (rot % 180 ? file.width : file.height) : 1;
  const c = known && d.crop ? d.crop : { x: 0, y: 0, w: 1, h: 1 };
  const edited = known && (rot || d.crop);
  const ratio = known ? `${c.w * rw} / ${c.h * rh}` : undefined;
  const src = fileId && `/files/${fileId}/${sizeName(lowRes)}`;
  const img = src && (
    <SafeImg
      src={src}
      alt={d.caption || d.alt || file?.name || ''}
      title={d.alt || undefined}
      draggable={false}
      loading="lazy"
      decoding="async"
      style={edited ? rotatedImgStyle(rot, rw, rh) : undefined}
    />
  );
  return (
    <>
      <div className="img-wrap" style={{ aspectRatio: ratio, backgroundColor: !file?.alpha && file?.color ? file.color : undefined }}>
        {edited ? (
          <div className="img-stage" style={{ width: `${100 / c.w}%`, height: `${100 / c.h}%`, left: `${(-c.x / c.w) * 100}%`, top: `${(-c.y / c.h) * 100}%` }}>
            {img}
          </div>
        ) : (
          img
        )}
        <LabelChips labels={d.labels} fit={labelFit} />
        {d.ink?.strokes?.length > 0 && (
          <svg className="img-ink" viewBox={`0 0 ${d.ink.vw || 1000} ${d.ink.vh || 1000}`} preserveAspectRatio="none">
            {d.ink.strokes.map((st, i) => (
              <path key={i} d={strokePath(st)} fill={st.c} />
            ))}
          </svg>
        )}
      </div>
      <Caption card={card} editing={editing} selected={selected} inColumn={inColumn} actions={actions} />
      {site && (
        <div className="img-source">
          From{' '}
          <a href={d.source_url} target="_blank" rel="noopener noreferrer" title={d.source_title || d.source_url} draggable={false}>
            {site}
          </a>
        </div>
      )}
    </>
  );
}

// The searchable line under a picture or a file.
function Caption({ card, editing, selected, inColumn, actions }) {
  const d = card.data;
  if (editing) {
    return (
      <input
        className="caption-input"
        autoFocus
        placeholder={d.alt ? `Caption (page said: ${d.alt.slice(0, 60)})` : 'Add a caption (searchable)'}
        defaultValue={d.caption || ''}
        onBlur={(e) => {
          if (e.target.value !== (d.caption || '')) actions.saveData(card.id, { caption: e.target.value });
          actions.stopEdit(card.id);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
      />
    );
  }
  if (d.caption) return <div className="caption">{d.caption}</div>;
  if (!selected || inColumn || !owns(card)) return null;
  return (
    <button className="caption-add" onClick={() => actions.editCard(card.id)}>
      Add a caption
    </button>
  );
}

// Any file that isn't a picture. A PDF shows its first page (drawn once by the browser, see pdf.js)
// and opens in the reader; other files show their type and download when opened.
// The tallest a PDF or video card's picture gets, as height ÷ width. A4 (1.41) and US Letter (1.29)
// pages and portrait phone videos (1.78) show whole; a page taller than that (a one-page infographic,
// a long scroll) shows its top, so one file can't stretch down the whole board.
const MAX_TALL = { pdf: 1.5, video: 1.8 };

// An uploaded video playing inside its card, so the rest of the board stays usable (notes beside it,
// say). start: { at, paused }, where the full-screen player left off. Drag the card by its name strip.
function CardVideo({ card, file, start, actions }) {
  const ref = useRef(null);
  return (
    <div className="card-video" style={{ aspectRatio: file.width ? `${file.width} / ${Math.min(file.height, file.width * MAX_TALL.video)}` : '16 / 9' }}>
      <video
        ref={ref}
        src={videoUrl(file.id)}
        poster={file.width ? `/files/${file.id}/thumb?v=${file.width}x${file.height}` : undefined}
        controls
        autoPlay={!start.paused}
        playsInline
        preload="metadata"
        onLoadedMetadata={() => start.at && (ref.current.currentTime = start.at)}
        onError={() => actions.playFull(card.id)} // it says why, and offers another way to open it
      />
    </div>
  );
}

// The beginning of a Markdown or text file, drawn on its card (text.js reads only its first few KB).
function TextPreview({ file }) {
  const { html, error } = useTextHtml(file, true);
  return (
    <div className={'text-preview md-doc' + (isMarkdown(file) ? '' : ' is-txt')} aria-hidden="true">
      {html ? <div dangerouslySetInnerHTML={{ __html: html }} /> : error ? <div className="text-preview-none">{(file.ext || '').replace('.', '').toUpperCase() || 'TEXT'}</div> : null}
    </div>
  );
}

// A Markdown or text file read inside its card, scrollable on its own (the board doesn't pan under it).
// at: a ref the scroll position is kept in, as a fraction, so full screen opens at the same place.
function CardText({ file, at }) {
  const { html, error, big } = useTextHtml(file);
  const download = (
    <a href={`/files/${file.id}?original=1`} download={file.name || 'file'} target="_blank" rel="noopener noreferrer">
      Download
    </a>
  );
  return (
    <div
      className="card-reader-scroll scrolls text-in-card"
      tabIndex={0}
      aria-label={`Reading ${file.name || 'file'}`}
      onScroll={(e) => {
        const el = e.currentTarget;
        at.current = el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0;
      }}
    >
      {big ? (
        <div className="card-reader-msg">
          Too big to show here ({formatBytes(file.size)}; up to {formatBytes(TEXT_MAX)}). {download}
        </div>
      ) : error ? (
        <div className="card-reader-msg">This file can&apos;t be shown. {download}</div>
      ) : html == null ? (
        <div className="card-reader-msg" role="status">
          <span className="pdf-spin pdf-page-spin card-reader-spin" aria-hidden="true" />
        </div>
      ) : (
        <div className={'md-doc' + (isMarkdown(file) ? '' : ' is-txt')} dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  );
}

// PDF cards whose labels are showing. They start hidden, as they cover the page, and hide again when you
// leave the board (Board.jsx). Kept here, not in the card: one scrolled off the screen is unmounted.
// By board too: one moved to another board, and opened there, starts hidden.
const labelsShown = new Set(); // `<board id> <card id>`
export const hidePdfLabels = () => labelsShown.clear();

// A PDF, Markdown or text file open inside its card (one at a time, like a video: Board.jsx `clip`).
// It takes the place of the card's picture, the same size, so the card doesn't jump. Drag the card by its
// name strip; ✕ or Escape closes it.
function CardReader({ file, pdf, box, scale, page, at }) {
  return (
    <div className={'card-reader' + (pdf ? ' is-pdf' : '')} style={box}>
      {pdf ? (
        <Suspense fallback={<div className="card-reader-msg" />}>
          <CardPdf file={file} scale={scale} onPage={(n, of) => page.set(n, of)} />
        </Suspense>
      ) : (
        <CardText file={file} at={at} />
      )}
    </div>
  );
}

function FileBody({ card, editing, selected, inColumn, colW, file, actions, lowRes, labelFit, playing, settledS }) {
  const d = card.data;
  const fileId = d.fileId;
  const pdf = isPdf(file);
  const video = !pdf && isVideo(file);
  const text = !pdf && !video && isText(file);
  // Read here: never for a PDF in a browser too old for pdf.js (pdf.js, PDF_SUPPORTED).
  const canRead = (pdf && PDF_SUPPORTED) || text;
  const reading = canRead && playing?.read;
  // Where the reader in the card is, for its counter and to open full screen at the same place.
  const [pageNow, setPageNow] = useState(null); // { n, of }
  const textAt = useRef(0);
  useEffect(() => {
    if (!reading) setPageNow(null);
    textAt.current = 0;
  }, [reading]);
  useEffect(() => {
    if (fileId && !file) actions.ensureFile(fileId);
  }, [fileId, file, actions]);
  useEffect(() => {
    if ((pdf || video) && !file.width) actions.ensurePreview(fileId, video);
  }, [pdf, video, file?.width, fileId, actions]);
  const ext = (file?.ext || '').replace('.', '').toUpperCase().slice(0, 5) || 'FILE';
  const kind = pdf ? ' is-pdf' : video ? ' is-video' : text ? ' is-text' : '';
  const facts = [
    pdf ? (reading && pageNow ? `Page ${pageNow.n} of ${pageNow.of}` : file.pages ? `${file.pages} page${file.pages === 1 ? '' : 's'}` : 'PDF') : video ? formatDuration(file.duration) || 'Video' : ext,
    file?.size ? formatBytes(file.size) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const pageBox = pdf && file.width ? { aspectRatio: `${file.width} / ${Math.min(file.height, file.width * MAX_TALL.pdf)}` } : null;
  // The labels sit on the file's picture or tile, which keeps its size: as many rows as fit above "Read
  // here" and under the text or the big extension, then "+N". A video's picture keeps the usual two rows.
  const cardW = inColumn ? colW - 22 : widthOf(card); // 22: the column's border and padding (styles.css, .col-body)
  const picture = pdf && file.width ? Math.min(file.height / file.width, MAX_TALL.pdf) : 0;
  const tileH = (cardW - 2) * (picture || (text ? 5 / 4 : pdf ? 4 / 3 : 3 / 4));
  const labelRoom = tileH - (canRead || pdf ? 44 : 10) - (picture ? 6 : text ? 56 : 40);
  const most = Math.min(labelRows(labelRoom), inColumn ? Infinity : 2);
  // A PDF's labels show only when asked for, with the button at its bottom left. "Read here" is only its
  // icon on a card too narrow for both. On a page too short for a row of labels above the buttons (a slide
  // or a banner on a narrow card), the labels take the place of "Read here" while they show.
  const pdfLabels = pdf && d.labels?.length > 0;
  const labelsKey = `${card.board_id} ${card.id}`;
  const [showLabels, setShowLabels] = useState(() => labelsShown.has(labelsKey));
  const toggleLabels = () => {
    if (showLabels) labelsShown.delete(labelsKey);
    else labelsShown.add(labelsKey);
    setShowLabels(!showLabels);
  };
  const beside = pdfLabels && !!picture && tileH < 68;
  const pad = beside ? 70 : LABEL_PAD;
  const fileFit = useMemo(() => fitLabels(d.labels, cardW, cardW, pad, most), [d.labels, cardW, pad, most]);
  const iconOnly = pdfLabels && (beside || cardW < 190);
  const readHere = canRead && !(beside && showLabels) && (
    <button className={'file-read' + (iconOnly ? ' icon-only' : '')} title={iconOnly ? 'Read here' : undefined} onClick={() => actions.readInCard(card.id)} aria-label="Read here" data-tip="Read here, in the card">
      <Icon name="book" size={15} />
      <span>Read here</span>
    </button>
  );
  const labelsWord = `${showLabels ? 'Hide' : 'Show'} ${d.labels?.length === 1 ? 'the label' : `the ${d.labels?.length} labels`}`;
  const pdfLabelChips = pdfLabels && (
    <>
      <button className={'file-labels-btn' + (showLabels ? ' on' : '')} onClick={toggleLabels} aria-expanded={showLabels} aria-label={labelsWord} title={labelsWord}>
        <Icon name="tag" size={14} />
        <span>{d.labels.length}</span>
      </button>
      {showLabels && <LabelChips labels={d.labels} fit={fileFit} counted={beside} />}
    </>
  );
  return (
    <>
      {video && playing ? (
        <CardVideo card={card} file={file} start={playing} actions={actions} />
      ) : reading ? (
        <CardReader
          file={file}
          pdf={pdf}
          box={pageBox || (pdf ? { aspectRatio: '3 / 4' } : null)}
          scale={settledS}
          page={{ set: (n, of) => setPageNow((p) => (p?.n === n && p?.of === of ? p : { n, of })) }}
          at={textAt}
        />
      ) : (pdf || video) && file.width ? (
        <div className={'img-wrap file-page' + (beside ? ' labels-beside' : '')} style={{ ...(pageBox || { aspectRatio: `${file.width} / ${Math.min(file.height, file.width * MAX_TALL.video)}` }), backgroundColor: file.color || '#ffffff' }}>
          {/* ?v: a redrawn preview gets a new address, so no cache shows the old one. */}
          <SafeImg src={`/files/${fileId}/${sizeName(lowRes)}?v=${file.width}x${file.height}`} alt={file.name || ''} draggable={false} loading="lazy" decoding="async" />
          {video && (
            <>
              <button className="file-play" onClick={() => actions.playInCard(card.id)} aria-label="Play video" data-tip="Play here">
                <Icon name="play" size={22} />
              </button>
              {file.duration > 0 && <span className="file-duration">{formatDuration(file.duration)}</span>}
            </>
          )}
          {readHere}
          {pdf ? pdfLabelChips : <LabelChips labels={d.labels} fit={labelFit} />}
        </div>
      ) : text ? (
        <div className="file-tile file-text-tile">
          <TextPreview file={file} />
          {readHere}
          <LabelChips labels={d.labels} fit={fileFit} />
        </div>
      ) : (
        <div className={'file-tile' + kind}>
          <span className="file-ext">{ext}</span>
          {pdf && readHere}
          {pdf ? pdfLabelChips : <LabelChips labels={d.labels} fit={fileFit} />}
        </div>
      )}
      <div className="file-meta">
        <span className={'file-badge' + kind}>{ext}</span>
        <span className="file-text">
          <span className="file-name">{file?.name || 'File'}</span>
          <span className="file-facts">{facts}</span>
        </span>
        {((video && playing) || reading) && (
          <span className="file-video-btns">
            <button
              onClick={() => (reading ? actions.readFull(card.id, pdf ? { page: pageNow?.n || 1 } : { at: textAt.current }) : actions.playFull(card.id))}
              aria-label="Full screen"
              data-tip="Full screen"
            >
              <Icon name="fit" size={16} />
            </button>
            <button onClick={() => actions.closeClip()} aria-label={reading ? 'Close reader' : 'Stop video'} data-tip={reading ? 'Close (Esc)' : 'Stop'}>
              <Icon name="x" size={16} />
            </button>
          </span>
        )}
      </div>
      <Caption card={card} editing={editing} selected={selected} inColumn={inColumn} actions={actions} />
    </>
  );
}

function LinkBody({ card, editing, actions, lowRes }) {
  const d = card.data;
  if (!d.url && !owns(card)) return <div className="link-empty">No link yet</div>;
  if (!d.url || editing) {
    return (
      <div className="link-empty">
        <Icon name="link" size={16} />
        <input
          className="link-input"
          autoFocus
          placeholder="Paste a link and press Enter"
          defaultValue={d.url || ''}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const v = e.target.value.trim();
              if (v) actions.setLink(card.id, /^https?:\/\//i.test(v) ? v : 'https://' + v);
              actions.stopEdit(card.id);
            }
          }}
          onBlur={(e) => {
            actions.stopEdit(card.id);
            if (!e.target.value.trim() && !d.url) actions.dropIfFresh(card.id);
          }}
        />
      </div>
    );
  }
  const video = youtubeId(d.url);
  if (video) return <VideoBody card={card} video={video} lowRes={lowRes} />;
  return (
    <div className="link-body">
      {d.image && <SafeImg className="link-img" src={`/files/${d.image}/${sizeName(lowRes)}`} alt="" draggable={false} loading="lazy" decoding="async" />}
      <div className="link-meta">
        <div className="link-title">{d.loading ? 'Fetching preview…' : d.title || d.url}</div>
        {d.description && <div className="link-desc">{d.description}</div>}
        <div className="link-site">{d.site || hostOf(d.url)}</div>
      </div>
    </div>
  );
}

// YouTube links: watch, youtu.be, shorts, live and embed URLs. Returns { id, start } or null.
export function youtubeId(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else id = u.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/)?.[1] ?? null;
  }
  if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
  const t = u.searchParams.get('t') || u.searchParams.get('start') || '';
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  const start = m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  return { id, start };
}

// Plays inside the card. Drag the card by its title strip while the video is showing.
function VideoBody({ card, video, lowRes }) {
  const d = card.data;
  const [playing, setPlaying] = useState(false);
  const thumb = d.image ? `/files/${d.image}/${sizeName(lowRes)}` : `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;
  return (
    <div className="link-body video-body">
      <div className="video-frame">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0${video.start ? '&start=' + video.start : ''}`}
            title={d.title || 'YouTube video'}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : (
          <>
            <SafeImg src={thumb} alt="" draggable={false} loading="lazy" decoding="async" />
            <button className="video-play" onClick={() => setPlaying(true)} aria-label="Play video" data-tip="Play here">
              <Icon name="play" size={22} />
            </button>
          </>
        )}
      </div>
      <div className="link-meta">
        <div className="link-title">{d.loading ? 'Fetching preview…' : d.title || d.url}</div>
        <div className="link-site video-site">
          <span>YouTube</span>
          {playing && (
            <button className="video-stop" onClick={() => setPlaying(false)}>
              Stop
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// The board's picture cover, drawn like a picture card, with the number of cards inside in the corner.
function BoardPicture({ card, file, actions, lowRes }) {
  const child = card.child;
  const fileId = child.cover.fileId;
  useEffect(() => {
    if (fileId && !file) actions.ensureFile(fileId);
  }, [fileId, file, actions]);
  const ratio = file?.width && file?.height ? `${file.width} / ${file.height}` : '4 / 3';
  return (
    <div className="img-wrap board-picture" style={{ aspectRatio: ratio, backgroundColor: !file?.alpha && file?.color ? file.color : undefined }}>
      <SafeImg src={`/files/${fileId}/${sizeName(lowRes)}`} alt="" draggable={false} loading="lazy" decoding="async" />
      <div className="board-badge" aria-label={`${child.count} card${child.count === 1 ? '' : 's'}`}>
        <Icon name="files" size={13} />
        <span>{child.count}</span>
      </div>
    </div>
  );
}

function BoardBody({ card, editing, actions, file, lowRes, inColumn }) {
  const child = card.child;
  // A picture cover fills the card on the board; in a column it is the small tile, like any cover.
  const picture = !inColumn && child?.cover?.kind === 'image' && !!child.cover.fileId;
  return (
    <div className={picture ? 'board-body has-picture' : 'board-body'}>
      {picture ? (
        <BoardPicture card={card} file={file} actions={actions} lowRes={lowRes} />
      ) : (
        <CoverTile cover={child?.cover?.bg || !isHex(card.color) ? child?.cover : { ...(child?.cover || {}), bg: card.color }} fallback={<Icon name="board" size={28} />} />
      )}
      {editing ? (
        <input
          className="board-title-input"
          autoFocus
          defaultValue={child?.title || ''}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            if (child && e.target.value !== child.title) actions.renameBoard(card.id, e.target.value);
            actions.stopEdit(card.id);
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
        />
      ) : (
        <div className="board-title">{child?.title || 'Untitled'}</div>
      )}
      {!picture && <div className="board-count">{child ? `${child.count} card${child.count === 1 ? '' : 's'}` : ''}</div>}
    </div>
  );
}

function ColumnBody({ card, editing, kids, clip, sel, editingId, files, actions, dropIndex, dragIds, cutIds, lowRes, lowResNow, settledS }) {
  return (
    <>
      <div className="col-head">
        {editing ? (
          <input
            className="col-title-input"
            autoFocus
            defaultValue={card.data.title || ''}
            placeholder="Column"
            onBlur={(e) => {
              if (e.target.value !== (card.data.title || '')) actions.saveData(card.id, { title: e.target.value });
              actions.stopEdit(card.id);
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
          />
        ) : (
          <div className="col-title">{card.data.title || 'Column'}</div>
        )}
        <div className="col-count">{kids.length}</div>
      </div>
      <div className="col-body" data-drop-column={card.id}>
        {kids.map((k, i) => (
          <Fragment key={k.id}>
            {dropIndex === i && <div className="drop-line" />}
            <CardView
              card={k}
              inColumn
              colW={widthOf(card)}
              selected={sel.has(k.id)}
              editing={editingId === k.id}
              file={files[cardFileId(k)]}
              playing={clip?.cardId === k.id ? clip : null}
              actions={actions}
              dragging={dragIds.has(k.id)}
              cut={cutIds?.has(k.id)}
              lowRes={lowRes}
              lowResNow={lowResNow}
              settledS={settledS}
            />
          </Fragment>
        ))}
        {dropIndex === kids.length && <div className="drop-line" />}
        {!kids.length && dropIndex == null && <div className="col-empty">Drop cards here</div>}
      </div>
    </>
  );
}

// Strokes drawn as SVG, scaled to the card's width. Double-click to draw on it again.
function DrawingBody({ card }) {
  const d = card.data;
  return (
    <svg className="drawing-svg" viewBox={`0 0 ${d.vw || 1} ${d.vh || 1}`} style={{ aspectRatio: `${d.vw || 1} / ${d.vh || 1}` }}>
      {(d.strokes || []).map((st, i) => (
        <path key={i} d={strokePath(st)} fill={st.c} />
      ))}
    </svg>
  );
}

// A colour swatch: the colour, its hex code and a name (the nearest web colour name unless typed).
// Editing: hex code, the system colour picker, and an eyedropper where the browser has one.
function ColorBody({ card, editing, actions }) {
  const d = card.data;
  const hex = isHex(d.hex) ? d.hex.toLowerCase() : '#ecbc1c';
  const timer = useRef(0);
  const setHex = (h) => isHex(h) && h.toLowerCase() !== hex && actions.saveData(card.id, { hex: h.toLowerCase() });
  const fromScreen = async () => {
    try {
      const r = await new window.EyeDropper().open();
      setHex(r.sRGBHex);
    } catch {}
  };
  const commitOnEnter = (e) => e.key === 'Enter' && e.target.blur();
  return (
    <>
      <div className="color-swatch" style={{ background: hex, color: inkFor(hex) }}>
        <span className="color-hex">{hex.toUpperCase()}</span>
      </div>
      {editing ? (
        <div className="color-edit" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && actions.stopEdit(card.id)}>
          <div className="color-edit-row">
            <label className="color-well" style={{ background: hex }} data-tip="Choose a colour">
              <input
                type="color"
                defaultValue={hex}
                aria-label="Choose a colour"
                // The system picker reports every drag step; save once it rests.
                onChange={(e) => {
                  const v = e.target.value;
                  clearTimeout(timer.current);
                  timer.current = setTimeout(() => setHex(v), 250);
                }}
              />
            </label>
            <input
              className="color-hex-input"
              key={hex}
              autoFocus
              defaultValue={hex.toUpperCase()}
              aria-label="Hex code"
              onKeyDown={commitOnEnter}
              onBlur={(e) => {
                const v = '#' + e.target.value.trim().replace(/^#/, '');
                if (isHex(v)) setHex(v);
                else e.target.value = hex.toUpperCase(); // not a colour: show the current one again
              }}
            />
            {'EyeDropper' in window && (
              <button className="color-dropper" onMouseDown={(e) => e.preventDefault()} onClick={fromScreen} data-tip="Pick a colour from the screen" aria-label="Pick a colour from the screen">
                <Icon name="eyedropper" size={16} />
              </button>
            )}
          </div>
          <input
            className="color-name-input"
            defaultValue={d.name || ''}
            placeholder={colorName(hex)}
            aria-label="Colour name"
            onKeyDown={commitOnEnter}
            onBlur={(e) => e.target.value.trim() !== (d.name || '') && actions.saveData(card.id, { name: e.target.value.trim() })}
          />
        </div>
      ) : (
        <div className="color-name">{d.name || colorName(hex)}</div>
      )}
    </>
  );
}

// A kind of card made by a newer ZBoard than this one (a phone still running an old copy).
function UnknownBody() {
  return (
    <div className="card-unknown">
      <Icon name="refresh" size={22} />
      <span>Reload ZBoard to see this card</span>
    </div>
  );
}

// How tall a card is that isn't drawn: a guess from what is in it (cardIndex.js). Better too tall than too short.
const HEAD = 80; // about what a card has around its text
const linesOf = (text, w) => Math.ceil(String(text || '').length / Math.max(1, (w - 28) / 9));
function noteHeight({ data: d }, w) {
  let h = HEAD;
  // Each paragraph, list item or break ends its line; a line break in the text can too.
  for (const part of String(d?.html || '').split(/<\/(?:p|div|li|h\d|pre|blockquote)>|<br[^>]*>|\n/i)) h += 34 * Math.max(1, linesOf(part.replace(/<[^>]*>/g, ''), w));
  return h;
}
const todoHeight = ({ data: d }, w) => (d?.items || []).reduce((h, i) => h + 8 + 24 * Math.max(1, linesOf(i.text, w) * 1.3), HEAD);
function pictureHeight({ data: d }, w, file) {
  const tall = file?.width && file?.height ? (d?.rotate % 180 ? file.width / file.height : file.height / file.width) : 1.5;
  return HEAD + w * tall * (d?.crop ? d.crop.h / d.crop.w : 1) + 24 * linesOf(d?.caption, w);
}

// The kinds of cards: what the engine needs (Body, width) and, where a kind isn't like most cards,
//   height(card, w, file)  the guess above
//   likely(card, guess, file)  how tall it probably is, for the plain box that stands in while it waits to be drawn
//                          (`guess` is the height above)
//   faint(card, file)      true: it is see-through or no full box itself, so that box is only a hint
//   tone(card, file)       that box's colour, where it isn't the card's own background
//   open(card, app)        what opening it does; `app` is Board.jsx's side of it
//   opens(card)            false: a double click edits it, though it has an `open`
//   text(card)             what copying it puts on the system clipboard
//   chips                  false: its Body shows the labels itself, or it has none
//   chipsMax, chipsPad     the widest it grows for its label chips, and the space left and right of them
//   bare                   drawn without a card's background and colour strip
//   outline                its own look when selected (styles.css, .sel-<outline>)
// A new kind also needs the server (CARD_TYPES in server/src/db.js), land.js (how tall it lands on another
// board), FarSnapshot.jsx (its picture far out), tools.js, boardMenu.js and parts/Toolbar.jsx.
const plainText = ({ data: d }) => d?.caption || d?.title || '';
const COMMON = { height: () => HEAD, text: plainText, chips: true, chipsMax: 360, chipsPad: () => LABEL_PAD, likely: (c, guess) => guess, tone: () => undefined, faint: () => false };
const TYPES = {
  note: { Body: NoteBody, width: 240, height: noteHeight, likely: (c, guess) => 44 + (guess - HEAD) * 0.55, text: (c) => htmlText(c.data?.html) },
  todo: {
    Body: TodoBody,
    width: 240,
    height: todoHeight,
    likely: (c, guess) => 74 + (guess - HEAD) * 0.75,
    text: ({ data: d }) => [d?.title, ...(d?.items || []).map((i) => `${i.done ? '[x]' : '[ ]'} ${i.text}`)].filter(Boolean).join('\n'),
  },
  // A picture or file card never grows for its chips: its picture would grow with it and cover its neighbours.
  image: {
    Body: ImageBody,
    width: 240,
    height: pictureHeight,
    likely: (c, guess) => guess - HEAD,
    tone: (c, file) => (c.color ? undefined : file?.color),
    faint: (c, file) => isCutout(c, file) && !c.color,
    open: (c, app) => c.data.fileId && app.showPicture(c.data.fileId),
    chips: false,
    chipsMax: 0,
  },
  file: { Body: FileBody, width: 220, height: pictureHeight, open: (c, app) => c.data.fileId && app.openFile(c), chips: false, chipsMax: 0 },
  link: {
    Body: LinkBody,
    width: 260,
    height: (c, w) => HEAD + w + 80, // its picture, title and text
    likely: (c, guess) => (c.data.image || youtubeId(c.data.url) ? guess * 0.55 : 64) + (c.data.description ? 36 : 0),
    open: (c) => isWebLink(c.data.url) && window.open(c.data.url, '_blank', 'noopener'),
    opens: (c) => !!c.data.url,
    text: (c) => c.data?.url || '',
  },
  // A plain board's and a drawing's chips run edge to edge, others sit 10-12 px in (styles.css, .card-labels).
  board: {
    Body: BoardBody,
    width: 140,
    open: (c, app) => c.data.boardId && app.openBoard(c),
    text: (c) => c.child?.title || '',
    chipsMax: 320,
    chipsPad: (c) => (c.child?.cover?.kind === 'image' ? LABEL_PAD : 0),
    likely: (c) => (c.column_id ? 50 : c.child?.cover?.kind === 'image' ? 180 : 110), // a row in a column
    faint: (c) => c.child?.cover?.kind !== 'image',
    bare: true,
    outline: 'board',
  },
  drawing: { Body: DrawingBody, width: 240, height: ({ data: d }, w) => (w * (d?.vh || 1)) / (d?.vw || 1), faint: () => true, open: (c, app) => app.openDrawing(c), chipsPad: () => 0, outline: 'drawing' },
  color: { Body: ColorBody, width: 200, likely: () => 167, tone: ({ data: d }) => (isHex(d.hex) ? d.hex : '#ecbc1c') },
  column: { Body: ColumnBody, width: 280, faint: (c) => !c.color, chips: false, chipsMax: 0 }, // guessed without the cards in it
};
export const cardTypes = defineElementTypes(Object.fromEntries(Object.entries(TYPES).map(([name, type]) => [name, { ...COMMON, ...type }])), { ...COMMON, Body: UnknownBody, width: 240 });
export const widthOf = (card) => card.w || cardTypes.get(card.type).width;

export const CardView = memo(function CardView(props) {
  const { card, inColumn, selected, editing, dragging, live, cut, hidden } = props;
  // Image size: a card that mounts mid-zoom takes the size for the current zoom; after that it only
  // follows the settled zoom, so a zoom never makes every visible image reload at once.
  const [lowRes, setLowRes] = useState(props.lowResNow ?? props.lowRes);
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) setLowRes(props.lowRes);
    mounted.current = true;
  }, [props.lowRes, props.settledS]);
  const type = cardTypes.get(card.type);
  const { Body } = type;
  const bg = isHex(card.color) && !type.bare ? { background: card.color, color: inkFor(card.color) === '#ffffff' ? '#f5f5f4' : undefined } : null;
  // Selecting never changes the stack: a card under another stays under it (its frame and handles are
  // drawn above everything by SelectionFrame). Only a card being typed in comes forward while it lasts.
  // A card with many labels shows wider (up to its chipsMax) so its chips take at most two rows. Only the
  // shown width changes: card.w is kept, so the card shrinks back when labels are taken off.
  const w = widthOf(card);
  const labels = card.data?.labels;
  const labelFit = useMemo(() => (inColumn ? null : labelFitOf(card, w)), [labels, w, inColumn, card.type, card.child?.cover?.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = inColumn ? bg || undefined : { left: card.x, top: card.y, width: labelFit?.w ?? w, zIndex: editing ? 1e6 + (card.z || 0) : card.z, ...bg };
  const cutout = isCutout(card, props.file);
  const cls = ['card', `card-${card.type}`, cutout && 'cutout', selected && 'selected', editing && 'editing', dragging && 'dragging', live && 'live', cut && 'cut', hidden && (card.type === 'image' ? 'ink-hide' : 'ink-editing'), card.color && !isHex(card.color) && `c-${card.color}`, isHex(card.color) && 'has-bg', inColumn && 'in-column']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls} style={style} data-card-id={card.id} data-drop-board={card.type === 'board' ? card.data.boardId : undefined}>
      {card.data?.strip && !type.bare && <div className="card-strip" style={{ background: card.data.strip }} />}
      <Body {...props} lowRes={lowRes} labelFit={labelFit} />
      {type.chips && <LabelChips labels={card.data.labels} fit={labelFit} />}
    </div>
  );
});

function labelFitOf(card, w) {
  const { chipsMax, chipsPad } = cardTypes.get(card.type);
  return fitLabels(card.data?.labels, w, Math.max(w, chipsMax), chipsPad(card));
}
// How wide a card of width w shows on the board.
export const shownWidth = (card, w) => labelFitOf(card, w)?.w ?? w;

// A see-through PNG: drawn without a card frame.
export const isCutout = (card, file) => card.type === 'image' && file?.alpha === 1;

// The selected card's outline and handles, in a layer above every card: a card that sits under a
// neighbour stays there when selected, and its handles can still be seen and grabbed. This is the only
// selected look of a card on the board (styles.css, .sel-frame); a card in a column has none and keeps
// .card.in-column.selected. Boards, drawings and cut-outs get their own outline.
export function SelectionFrame({ card, file, rect, settledS, lift }) {
  const kind = isCutout(card, file) ? 'cutout' : cardTypes.get(card.type).outline;
  return (
    <div className={kind ? `sel-frame sel-${kind}` : 'sel-frame'} data-handle-for={card.id} data-lift={lift} style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
      {/* Touch screens: an Arrow button above the card (finger-sized, keeps the corners clear) and a
          circle on the bottom-right corner to resize by pulling it. Moving is hold-and-drag on the
          card itself. Same size on screen at any zoom. */}
      {TOUCH ? (
        <>
          {canAdd() && (
            <div className="handle-pill" style={{ '--hs': 1 / (settledS || 1) }}>
              <div className="handle pill-btn pill-arrow" data-handle="arrow" aria-label="Connect with an arrow">
                <Icon name="arrowEnd" size={20} />
              </div>
            </div>
          )}
          {owns(card) && (
            <div className="handle handle-move handle-resize-touch" data-handle="resize" aria-label="Resize" style={{ '--hs': 1 / (settledS || 1) }}>
              <Icon name="resize" size={18} />
            </div>
          )}
        </>
      ) : (
        <>
          {owns(card) && <div className="handle handle-resize" data-handle="resize" data-tip="Resize" />}
          {canAdd() && <div className="handle handle-arrow" data-handle="arrow" data-tip="Drag to a card to connect" />}
        </>
      )}
    </div>
  );
}
