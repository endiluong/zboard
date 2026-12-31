// Full-screen PDF reader. Loaded only when a PDF is opened (React.lazy in Board.jsx), together with
// pdf.js. pdf.js reads the file in pieces (HTTP range requests), so the first page shows before a big
// file has finished downloading. Only the pages near the screen are drawn; pages far away are dropped
// again, which keeps a long PDF light on a phone (iOS allows little memory for canvases).
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Document, Page } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import { DEMO } from './demo.js';
import DrawLayer from './Draw.jsx';
import { useHowTo } from './howto.js';
import { Icon } from './icons.jsx';
import { mapStrokes, pageInkKey, pageInks, strokePath } from './ink.js';
import { mergeStrokes } from './inkEdit.js';
import { PDF_OPTIONS, fileUrl, loadPdf, openPdfSource } from './pdf.js';
import { isMaster, owns } from './role.js';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const GAP = 12;
// Canvas sharpness, capped: phones (touch screens) at 1.5×, where canvas memory runs out first (iOS
// can kill the tab); computers at 2×.
const DPR = Math.min(typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 ? 1.5 : 2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);

// The file, read in parts by pdf.js through openPdfSource (see pdf.js for why not by pdf.js itself).
function usePdfSource(file) {
  const [source, setSource] = useState(null);
  const [libError, setLibError] = useState(null);
  const [error, setError] = useState(null);
  const [got, setGot] = useState(0); // bytes of the file read so far
  useEffect(() => {
    let live = true;
    let tr = null;
    loadPdf().then(
      () =>
        openPdfSource(file.id, {
          keep: true,
          onBytes: (n) => live && setGot((g) => g + n),
          onError: (e) => live && setError(e),
        }).then(
          (t) => {
            tr = t;
            if (!live) return t.abort();
            setSource(t);
          },
          (e) => live && setError(e)
        ),
      (e) => live && setLibError(e)
    );
    return () => {
      live = false;
      tr?.abort();
    };
  }, [file.id]);
  return { source, ready: !!source, libError, error, setError, got };
}

// The page count and page shapes, for the scroll height: page 1's for every page to start with; a page
// with another shape corrects its own when it is drawn (onPageLoad). Asking for every page up front
// would make pdf.js download parts of all of them, which a big file read in pieces shouldn't do.
function usePdfDoc() {
  const [doc, setDoc] = useState(null); // { numPages, ratios: [h/w per page] }
  const onLoad = useCallback(async (pdf) => {
    try {
      const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
      setDoc({ numPages: pdf.numPages, ratios: Array.from({ length: pdf.numPages }, () => first.height / first.width) });
    } catch {} // closed meanwhile
  }, []);
  const onPageLoad = useCallback((page) => {
    const v = page.getViewport({ scale: 1 });
    const r = v.height / v.width;
    setDoc((d) => {
      if (!d || Math.abs(d.ratios[page.pageNumber - 1] - r) < 0.001) return d;
      const ratios = [...d.ratios];
      ratios[page.pageNumber - 1] = r;
      return { ...d, ratios };
    });
  }, []);
  return { doc, onLoad, onPageLoad };
}

// Which pages are within a screen of the view (drawn), and which one fills most of it (the counter).
function usePageWatch(scroller, pageEls, numPages) {
  const [near, setNear] = useState(() => new Set([1]));
  const [current, setCurrent] = useState(1);
  useEffect(() => {
    if (!numPages) return;
    const root = scroller.current;
    const shown = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        setNear((prev) => {
          const next = new Set(prev);
          for (const e of entries) e.isIntersecting ? next.add(+e.target.dataset.page) : next.delete(+e.target.dataset.page);
          return next.size === prev.size && [...next].every((n) => prev.has(n)) ? prev : next;
        });
      },
      { root, rootMargin: '100% 0px' }
    );
    const io2 = new IntersectionObserver(
      (entries) => {
        for (const e of entries) shown.set(+e.target.dataset.page, e.intersectionRatio);
        let best = 1;
        let most = -1;
        for (const [n, r] of shown) if (r > most || (r === most && n < best)) [best, most] = [n, r];
        setCurrent(best);
      },
      { root, threshold: [0, 0.25, 0.5, 0.75, 1] }
    );
    for (const el of pageEls.current.values()) {
      io.observe(el);
      io2.observe(el);
    }
    return () => {
      io.disconnect();
      io2.disconnect();
    };
  }, [numPages]); // eslint-disable-line react-hooks/exhaustive-deps
  return { near, current };
}

// Width of the scroller's content box (up to max), followed as it changes.
function useFitWidth(scroller, max) {
  const [fitW, setFitW] = useState(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    const measure = () => {
      const pad = parseFloat(getComputedStyle(el).paddingLeft) + parseFloat(getComputedStyle(el).paddingRight);
      setFitW(Math.max(0, Math.min(el.clientWidth - pad, max)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [max]); // eslint-disable-line react-hooks/exhaustive-deps
  return fitW;
}

// What is drawn on a page, over it.
const PageInk = memo(({ ink }) => (
  <svg className="pdf-ink" viewBox={`0 0 ${ink.vw} ${ink.vh}`} preserveAspectRatio="xMidYMin slice">
    {ink.strokes.map((st, i) => (
      <path key={i} d={strokePath(st)} fill={st.c} />
    ))}
  </svg>
));

// Drawing on the pages, over the scroller. One finger or the mouse draws; the wheel, two fingers and the bar's
// buttons still move and zoom the pages. Strokes are in units of the page's width when drawing began (unit).
function PdfDraw({ scroller, pageEls, doc, width, unit, data, onSave, onCancel }) {
  const box = useRef(null);
  const [at, setAt] = useState(null); // where page 1's corner is, in px from the scroller's
  const measure = useCallback(() => {
    const el = pageEls.current.get(1);
    if (!el) return;
    const a = scroller.current.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    setAt((p) => (p && p.x === b.left - a.left && p.y === b.top - a.top ? p : { x: b.left - a.left, y: b.top - a.top }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(measure);
  useEffect(() => {
    const el = scroller.current;
    const onScroll = () => flushSync(measure); // in the same frame as the pages move
    el.addEventListener('scroll', onScroll);
    window.addEventListener('resize', measure);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
    };
  }, [measure]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = width / unit;
  const pages = useMemo(() => {
    let y = 0;
    return doc.ratios.map((r, i) => {
      const h = Math.round(width * r);
      const pg = { k: i + 1, x: 0, y: y / s, w: unit, h: h / s };
      y += h + GAP;
      return pg;
    });
  }, [doc, width, unit, s]);

  // The strokes to begin with, and which kept one each of them is: one left alone is saved as it was.
  const [start] = useState(() => {
    const kept = new Map();
    const strokes = pageInks(data).flatMap(([k, ink]) =>
      mapStrokes(ink.strokes, unit / ink.vw, 0, 0).map((st, i) => {
        const own = { ...st, k };
        kept.set(own, ink.strokes[i]);
        return own;
      })
    );
    return { kept, strokes, before: Object.fromEntries(pageInks(data).map(([k, ink]) => [k, ink.strokes])) };
  });
  // What to save, from what the card has at that moment: another device may have drawn on it meanwhile.
  const save = (strokes) => {
    const own = new Map(strokes.map((st) => [st, start.kept.get(st) || (({ k, ...it }) => mapStrokes([it], 1000 / unit, 0, 0)[0])(st)]));
    return onSave((data) => changes(strokes, own, data));
  };
  const changes = (strokes, own, data) => {
    const changed = {};
    for (const n of new Set([...start.strokes, ...strokes].map((st) => st.k))) {
      const now = strokes.filter((st) => st.k === n);
      const was = start.strokes.filter((st) => st.k === n);
      if (now.length === was.length && now.every((st, i) => st === was[i])) continue;
      const list = mergeStrokes(data[pageInkKey(n)]?.strokes || [], start.before[n] || [], now.map((st) => own.get(st)));
      changed[pageInkKey(n)] = list.length ? { strokes: list, vw: 1000, vh: Math.max(1, Math.round(1000 * doc.ratios[n - 1])) } : null;
    }
    return changed;
  };

  // Two fingers scroll. The first one has begun a stroke; the drawing layer drops it when the second lands.
  const pts = useRef(new Map());
  const pan = useRef(null);
  const middle = () => {
    const all = [...pts.current.values()];
    return { x: all.reduce((n, p) => n + p.x, 0) / all.length, y: all.reduce((n, p) => n + p.y, 0) / all.length };
  };
  const down = (e) => {
    if (e.pointerType === 'mouse' || e.target.closest('.draw-bar')) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pan.current) e.stopPropagation(); // a finger back down while the other still scrolls: no stroke
    if (pts.current.size >= 2) pan.current = middle();
  };
  const move = (e) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pan.current) return;
    const m = middle();
    scroller.current.scrollBy(pan.current.x - m.x, pan.current.y - m.y);
    pan.current = m;
  };
  const up = (e) => {
    if (!pts.current.delete(e.pointerId)) return;
    if (pan.current) pan.current = pts.current.size ? middle() : null;
  };

  return (
    <div className="pdf-draw" ref={box} onPointerDownCapture={down} onPointerMoveCapture={move} onPointerUpCapture={up} onPointerCancelCapture={up}>
      {at && <DrawLayer view={{ ...at, s }} canvasRef={box} initial={start.strokes} pages={pages} onSave={save} onCancel={onCancel} />}
    </div>
  );
}

// The pages, each a box of its final size from the start (so the scroll height is right), drawn only
// near the view.
// data: the card's, for the drawings on its pages.
function pageList({ doc, width, gap, near, pageEls, onPageLoad, dpr, data }) {
  const pages = [];
  if (!doc) return pages;
  for (let n = 1; n <= doc.numPages; n++) {
    const h = Math.round(width * doc.ratios[n - 1]);
    pages.push(
      <div
        key={n}
        className="pdf-page"
        data-page={n}
        ref={(el) => (el ? pageEls.current.set(n, el) : pageEls.current.delete(n))}
        style={{ width, height: h, marginBottom: gap }}
      >
        {/* Under the page: shows until the page's picture is drawn over it. */}
        <span className="pdf-spin pdf-page-spin" aria-hidden="true" />
        {near.has(n) && width > 0 && (
          <Page pageNumber={n} width={width} devicePixelRatio={dpr} loading="" renderTextLayer renderAnnotationLayer onLoadSuccess={onPageLoad} onRenderError={() => {}} />
        )}
        {near.has(n) && data?.[pageInkKey(n)] && <PageInk ink={data[pageInkKey(n)]} />}
      </div>
    );
  }
  return pages;
}

// startPage: the page to open at (from the reader inside the card). card: whose drawings show on the pages, and
// onSaveInk(card, change) saves them (saveOnCard in Board.jsx). draw: open ready to draw.
export default function PdfReader({ file, startPage = 1, card: live, draw, onSaveInk, onClose }) {
  // The card can leave the board while it is read here (another device): it shows as it was last.
  const last = useRef(live);
  if (live) last.current = live;
  const card = last.current;
  const mayDraw = !!card && owns(card);
  const [drawing, setDrawing] = useState(null); // { unit } while drawing
  const [saving, setSaving] = useState(false); // the download choices are open
  const inked = pageInks(card?.data).length > 0;
  const { source, ready, libError, error, setError, got } = usePdfSource(file);
  const { doc, onLoad, onPageLoad } = usePdfDoc();
  const [zoom, setZoom] = useState(1);
  const scroller = useRef(null);
  const pageEls = useRef(new Map());
  const { near, current } = usePageWatch(scroller, pageEls, doc?.numPages);

  // Still nothing after a while (a very slow connection, or a browser pdf.js can't run in): say so
  // and offer the file itself, which the phone's own viewer can open. It keeps trying meanwhile.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (doc || error || libError) return;
    const t = setTimeout(() => setSlow(true), 15000);
    return () => clearTimeout(t);
  }, [doc, error, libError]);

  // Page width that fits the screen (up to a comfortable reading width on a computer).
  const fitW = useFitWidth(scroller, 900);
  const width = Math.round(fitW * zoom);

  // Opened from the card at a later page: go there once the pages have their places.
  const started = useRef(startPage <= 1);
  useLayoutEffect(() => {
    if (started.current || !doc || !width) return;
    started.current = true;
    pageEls.current.get(Math.min(startPage, doc.numPages))?.scrollIntoView({ block: 'start' });
  }, [doc, width, startPage]);

  const canDraw = !!(mayDraw && doc && fitW);
  useHowTo('pdf', canDraw);
  const startDrawing = () => {
    setSaving(false);
    setDrawing({ unit: fitW });
  };
  const asked = useRef(draw);
  useEffect(() => {
    if (!asked.current || !canDraw) return;
    asked.current = false;
    startDrawing();
  }, [canDraw]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the same spot in the document when zooming.
  const zoomTo = useCallback(
    (z) => {
      const el = scroller.current;
      const frac = el.scrollHeight ? (el.scrollTop + el.clientHeight / 2) / el.scrollHeight : 0;
      setZoom(z);
      requestAnimationFrame(() => (el.scrollTop = frac * el.scrollHeight - el.clientHeight / 2));
    },
    []
  );
  const step = (dir) => {
    const i = ZOOMS.findIndex((z) => z >= zoom - 0.001);
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.length - 1 : i) + dir))];
    if (next !== zoom) zoomTo(next);
  };

  const goTo = (n) => {
    const el = pageEls.current.get(Math.max(1, Math.min(doc?.numPages || 1, n)));
    el?.scrollIntoView({ block: 'start' });
  };

  useEffect(() => {
    const down = (e) => {
      if (e.key === 'Escape' && drawing) return; // the drawing layer's
      if (e.key === 'Escape') saving ? setSaving(false) : onClose();
      else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) step(1);
      else if ((e.ctrlKey || e.metaKey) && e.key === '-') step(-1);
      else if ((e.ctrlKey || e.metaKey) && e.key === '0') zoomTo(1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  });

  // Ctrl + wheel (and a trackpad pinch) zooms the pages, not the whole app. While drawing, a plain wheel is
  // passed on to the pages under the drawing layer.
  useEffect(() => {
    const el = scroller.current.parentElement;
    let acc = 0;
    const wheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) {
        if (!e.target.closest('.pdf-draw')) return;
        e.preventDefault();
        const k = e.deltaMode === 1 ? 16 : 1;
        return scroller.current.scrollBy(e.shiftKey && !e.deltaX ? e.deltaY * k : e.deltaX * k, e.shiftKey && !e.deltaX ? 0 : e.deltaY * k);
      }
      e.preventDefault();
      acc += e.deltaY;
      if (Math.abs(acc) > 40) {
        step(acc > 0 ? -1 : 1);
        acc = 0;
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const opening = (
    <div className="pdf-msg" role="status">
      <span className="pdf-spin" aria-hidden="true" />
      Opening…
      {got > 0 && (
        <div className="pdf-slow">
          {(got / 1048576).toFixed(1)}
          {file.size ? ` / ${(file.size / 1048576).toFixed(1)}` : ''} MB loaded
        </div>
      )}
      {slow && (
        <div className="pdf-slow">
          This is taking long.{' '}
          {/* A new window: in the home-screen app this opens over it with a Done button, instead of
              replacing the app with no way back. */}
          <a href={fileUrl(file.id)} target="_blank" rel="noopener noreferrer">
            Open it in the phone&apos;s viewer
          </a>
        </div>
      )}
    </div>
  );

  const name = file.name || 'Document.pdf';

  const pages = pageList({ doc, width, gap: GAP, near, pageEls, onPageLoad, dpr: DPR, data: drawing ? null : card?.data });

  return createPortal(
    <div
      className="pdf-reader"
      role="dialog"
      aria-label={name}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <header className="pdf-bar">
        <button className="pdf-btn" onClick={onClose} disabled={!!drawing} aria-label="Close" data-tip="Close (Esc)">
          <Icon name="x" size={20} />
        </button>
        <div className="pdf-title" title={name}>
          {name}
        </div>
        {doc && (
          <div className="pdf-count" aria-live="polite">
            <input
              key={current}
              className="pdf-goto"
              inputMode="numeric"
              defaultValue={current}
              aria-label="Page"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  goTo(parseInt(e.target.value, 10) || 1);
                  e.target.blur();
                }
              }}
              onFocus={(e) => e.target.select()}
            />
            <span>/ {doc.numPages}</span>
          </div>
        )}
        {mayDraw && (
          <button className={'pdf-btn' + (drawing ? ' on' : '')} onClick={startDrawing} disabled={!canDraw || !!drawing} aria-label="Draw on the pages" data-tip="Draw on the pages">
            <Icon name="draw" size={18} />
          </button>
        )}
        <div className="pdf-zoom">
          <button className="pdf-btn" onClick={() => step(-1)} disabled={zoom <= ZOOMS[0]} aria-label="Zoom out">
            <Icon name="minus" size={18} />
          </button>
          <button className="pdf-pct" onClick={() => zoomTo(1)} aria-label="Fit width">
            {Math.round(zoom * 100)}%
          </button>
          <button className="pdf-btn" onClick={() => step(1)} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} aria-label="Zoom in">
            <Icon name="plus" size={18} />
          </button>
        </div>
        {/* target=_blank: on an iPhone home-screen app this opens over the app (with Done) instead of
            replacing it; computers still download it. */}
        {inked && !DEMO && isMaster() ? (
          <div className="iv-popwrap">
            <button className="pdf-btn" onClick={() => setSaving(!saving)} disabled={!!drawing} aria-label="Download" aria-expanded={saving} data-tip={saving ? undefined : 'Download'}>
              <Icon name="download" size={19} />
            </button>
            {saving && (
              <div className="iv-pop" onClick={() => setSaving(false)}>
                <a href={`/api/cards/${card.id}/pdf`} download="" target="_blank" rel="noopener noreferrer">
                  With drawings
                </a>
                <a href={fileUrl(file.id)} download={name} target="_blank" rel="noopener noreferrer">
                  Original
                </a>
              </div>
            )}
          </div>
        ) : (
          <a className="pdf-btn" href={fileUrl(file.id)} download={name} target="_blank" rel="noopener noreferrer" aria-label="Download" data-tip="Download">
            <Icon name="download" size={19} />
          </a>
        )}
      </header>
      <div className="pdf-body" onPointerDown={() => setSaving(false)}>
        <div className="pdf-scroll" ref={scroller}>
          {libError ? (
            <div className="pdf-msg">Couldn&apos;t load the PDF reader. Check the connection and open the file again.</div>
          ) : error && !doc ? (
            <div className="pdf-msg">
              This PDF can&apos;t be shown{error?.message ? `: ${error.message}` : ''}.{' '}
              <a href={fileUrl(file.id)} target="_blank" rel="noopener noreferrer" className="pdf-slow-link">
                Open it in the phone&apos;s viewer
              </a>
            </div>
          ) : ready ? (
            <Document
              file={source}
              options={PDF_OPTIONS}
              onLoadSuccess={onLoad}
              onLoadError={setError}
              loading={opening}
              error={<div className="pdf-msg">This PDF can&apos;t be shown{error?.message ? `: ${error.message}` : ''}.</div>}
              externalLinkTarget="_blank"
              className="pdf-doc"
            >
              {pages}
            </Document>
          ) : (
            opening
          )}
        </div>
        {drawing && doc && width > 0 && (
          <PdfDraw
            {...{ scroller, pageEls, doc, width }}
            unit={drawing.unit}
            data={card?.data}
            onSave={async (change) => {
              if (await onSaveInk(card, change)) setDrawing(null);
            }}
            onCancel={() => setDrawing(null)}
          />
        )}
      </div>
    </div>,
    document.body
  );
}

// A PDF read inside its card on the board (Cards.jsx), so the rest of the board stays usable. Pages
// fit the card's width; they are drawn sharper as the board is zoomed in (scale), up to 3×.
// onPage(n): the page that fills most of it, for the card's counter and for opening full screen there.
export function CardPdf({ file, data, scale = 1, onPage }) {
  const { source, ready, libError, error, setError } = usePdfSource(file);
  const { doc, onLoad, onPageLoad } = usePdfDoc();
  const scroller = useRef(null);
  const pageEls = useRef(new Map());
  const { near, current } = usePageWatch(scroller, pageEls, doc?.numPages);
  const width = Math.round(useFitWidth(scroller, 4000));
  const dpr = Math.min(3, Math.max(1, DPR * Math.min(scale, 2)));
  useEffect(() => {
    if (doc) onPage?.(current, doc.numPages);
  }, [current, doc?.numPages]); // eslint-disable-line react-hooks/exhaustive-deps

  const msg = (text) => <div className="card-reader-msg">{text}</div>;
  const opening = (
    <div className="card-reader-msg" role="status">
      <span className="pdf-spin pdf-page-spin card-reader-spin" aria-hidden="true" />
    </div>
  );
  return (
    <div className="card-reader-scroll scrolls pdf-in-card" ref={scroller} tabIndex={0} aria-label={`Reading ${file.name || 'PDF'}`}>
      {libError ? (
        msg("Couldn't load the PDF reader.")
      ) : error && !doc ? (
        msg("This PDF can't be shown.")
      ) : ready ? (
        <Document file={source} options={PDF_OPTIONS} onLoadSuccess={onLoad} onLoadError={setError} loading={opening} error={msg("This PDF can't be shown.")} externalLinkTarget="_blank" className="pdf-doc">
          {pageList({ doc, width, gap: 6, near, pageEls, onPageLoad, dpr, data })}
        </Document>
      ) : (
        opening
      )}
    </div>
  );
}
