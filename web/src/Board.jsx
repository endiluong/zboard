import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { bornOrder, boundsOf, createBoard, edgePoint, intersects, packTight, stackOrder } from 'zboard-core';
import { boxIn, drawDrag, drawResize } from 'zboard-core-dom';
import { BoardProvider, Canvas, FIRST_SIZE, Host, Slot, useBoard, useBoardEvent } from 'zboard-core-react';
import { api, openEvents, save, uploadFile, uploadFiles, uploadLimit } from './api.js';
import { PIECE, cancelUpload, getJobs, onFinished, repickUpload, resumeUploads, retryUpload, startUpload, subscribe } from './uploads.js';
import { bootDone } from './boot.js';
import { CardView, SelectionFrame, TOUCH, cardTypes, hidePdfLabels, shownWidth, widthOf } from './Cards.jsx';
import { isHex } from './cardSizes.js';
import ImageViewer from './ImageViewer.jsx';
import ContextMenu from './ContextMenu.jsx';
import MoveTo from './MoveTo.jsx';
import { landing } from './land.js';
import CoverPicker from './Cover.jsx';
import { arrowStyle } from './arrows.js';
import { menuItems } from './boardMenu.js';
import { useClipboard } from './clipboard.js';
import { layout } from './layout.js';
import FormatBar from './parts/FormatBar.jsx';
import Toast from './parts/Toast.jsx';
import Toolbar from './parts/Toolbar.jsx';
import ZoomBar from './parts/ZoomBar.jsx';
import { TOOLS } from './tools.js';
import ImageEditor from './ImageEditor.jsx';
import { line, own } from './shade.js';
import FarSnapshot from './FarSnapshot.jsx';
import { dropTargetAt, hitAt, useBoardInput } from './boardInput.js';
import { createCardIndex } from './cardIndex.js';
import { CULL_AFTER, cullKeyAt } from './culling.js';
import { useSteppedCards } from './useSteppedCards.js';
import DrawLayer from './Draw.jsx';
import { inkBounds, mapStrokes, wholePictureInk } from './ink.js';
import { endInk, startInk } from './inkEdit.js';
import SavedPanel, { CLIP_DRAG_TYPE } from './SavedPanel.jsx';
import { madeBoards, openBoard, saveFailed, sync } from './saves.js';
import { patched } from './sync.js';
import { cachedBoard, fetchBoard, prefetchBoard, remember, saveBoardName, setOpenInfo } from './boardCache.js';
import { TouchHandles } from './TouchHandles.jsx';
import { useHowTo } from './howto.js';
import { Icon } from './icons.jsx';
import { fileUrl, isPdf, makePdfPreview } from './pdf.js';
import { isVideo, makeVideoPreview } from './video.js';
import { readable } from './text.js';
import VideoPlayer from './VideoPlayer.jsx';
import { formatBytes } from './Menu.jsx';
import { DEMO } from './demo.js';
import { MASTER_ONLY, NOT_YOURS, VIEW_ONLY, canAdd, isMaster, mayArrange, mayPatch, owns, whoAmI } from './role.js';
import UploadCard from './UploadCard.jsx';

// PDFs up to this size get their preview drawn from the picked file itself; bigger ones from the
// server copy, read in pieces (a phone can't comfortably hold 80 MB in memory).
const PREVIEW_FROM_MEMORY = 20 * 1024 * 1024;

// The PDF reader and pdf.js load only when a PDF is opened; the Markdown reader, its parser and
// highlighter only when a .md or .txt file is.
const PdfReader = lazy(() => import('./PdfReader.jsx'));
const TextReader = lazy(() => import('./TextReader.jsx'));
import { byId, cardFileId, clamp, htmlText, isImageFile, isUrl, sortBetween, textToHtml, uid, youtubeId } from './util.js';

const EMPTY = new Set();
const GRID = 24; // the dotted background's gap, in world px
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// The card an element belongs to: the card itself, or the selected card whose frame (and handles) it is
// part of. The frame sits outside the card in the DOM (Cards.jsx, SelectionFrame).
const cardIdAt = (el) => el?.closest?.('[data-handle-for]')?.dataset.handleFor ?? el?.closest?.('[data-card-id]')?.dataset.cardId;

// A card as the engine knows it. The same card gives the same object, so handing over a big board again costs
// little.
const elements = new WeakMap();
function elementOf(c) {
  let el = elements.get(c);
  if (!el) elements.set(c, (el = { id: c.id, type: c.type, x: c.x, y: c.y, w: widthOf(c), h: null, z: c.z ?? 0, parent: c.column_id ?? null, order: c.sort ?? null, created_at: c.created_at }));
  return el;
}

function loadView(id) {
  try {
    const v = JSON.parse(localStorage.getItem('zb:view:' + id));
    if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.s)) return v;
  } catch {}
  return null;
}

const FIRST_ZOOM = 0.55; // the online demo's first view is never further out

export default function Board({ boardId, focus, onInfo, savedOpen, onCloseSaved, onClipCount }) {
  // A board fetched ahead or seen before draws at once; load() below refreshes it from the server.
  const [cached] = useState(() => {
    const seen = cachedBoard(boardId);
    return seen && sync.over(seen, boardId);
  });
  const [cards, setCards] = useState(() => byId(cached?.cards));
  const [arrows, setArrows] = useState(() => byId(cached?.arrows));
  const [files, setFiles] = useState(() => cached?.files || {});
  const [loaded, setLoaded] = useState(!!cached);
  useEffect(() => {
    if (loaded) bootDone(); // the first board is on screen: the boot intro can go
  }, [loaded]);
  useHowTo('board', loaded);
  const [panelHold, setPanelHold] = useState(false); // see the touch tap handler
  const panelHoldTimer = useRef(0);
  const worldRef = useRef(null);
  const canvasRef = useRef(null);
  const needsRender = useRef(null); // (view) => bool: a pan step React must see, set on every render
  // The board engine. It keeps the undo steps, reads the pointers, moves the view and resizes cards; the
  // rest of the board moves into it step by step. It could resize the whole selection at once; canResize keeps
  // it to the card whose handle is pulled.
  const [engine] = useState(() =>
    createBoard({
      view: loadView(boardId) || { x: 80, y: 40, s: 1 },
      host: {
        hitAt: (e) => hitAt(e, { idAt: cardIdAt, isMac: IS_MAC, editing: S.current.editing }),
        findDropTarget: (e, carried) => dropTargetAt(e, carried, { idAt: cardIdAt, find: findHint, typeOf: (id) => S.current.cards[id]?.type }),
        canvasRect() {
          const el = canvasRef.current;
          const { left, top } = el.getBoundingClientRect();
          return { x: left, y: top, w: el.clientWidth, h: el.clientHeight };
        },
        wheelScrollsContent: (e) => !!e.target.closest('[contenteditable="true"], textarea, .scrolls'),
        panNeedsState: (v) => needsRender.current(v),
        estimateSize: (el) => ({ w: el.w, h: 200 }),
      },
      policy: { canMove: (ids) => canMoveRef.current(ids), canResize: (id, pulled) => id === pulled },
      platform: IS_MAC ? 'mac' : 'other',
    })
  );
  useBoard((s) => s.view, { board: engine }); // zooms and jumps render; a pan only when it is over or needsRender says so
  const resizing = useBoard((s) => s.resizing, { board: engine }); // ids of the cards whose handle is pulled
  const viewNow = () => engine.getTransient().view;
  const view = viewNow(); // not the state's: a render in the middle of a pan must see where the board is now
  const [sel, setSel] = useState(EMPTY);
  const [selArrow, setSelArrow] = useState(null);
  const [editing, setEditing] = useState(null);
  const [box, setBox] = useState(null);
  const [hint, setHint] = useState(null);
  const [dragIds, setDragIds] = useState(EMPTY);
  const [lift, setLift] = useState(null); // { id, v }: a card held on a touch screen (styles.css, [data-lift])
  const [tempArrow, setTempArrow] = useState(null);
  const [connecting, setConnecting] = useState(null); // touch screens: the card whose arrow waits for a tap on another card
  const [connected, setConnected] = useState(false); // just after that tap: its click still comes, and must not press what is in the card
  const [ghost, setGhost] = useState(null);
  const [lightbox, setLightbox] = useState(null); // the picture open full screen: { cardId, fileId }
  const [reader, setReader] = useState(null); // the PDF or text file open full screen: { fileId, cardId, page, at, draw }
  const [player, setPlayer] = useState(null); // the video playing full screen: { cardId, fileId, at, paused }
  const [clip, setClip] = useState(null); // what is open inside a card (one at a time): a video { cardId, at, paused } or a reader { cardId, read: true }
  const [uploads, setUploads] = useState([]); // files on their way up, shown as placeholder cards
  const uploadAborts = useRef(new Map());
  const [toast, setToast] = useState(null);
  const [coverFor, setCoverFor] = useState(null); // board card whose cover picker is open
  const [drawing, setDrawing] = useState(null); // { cardId, strokes } while drawing mode is open
  const [imgEdit, setImgEdit] = useState(null); // image card in the crop/rotate editor
  const replaceInput = useRef(null);
  const replaceFor = useRef(null);
  useEffect(() => {
    if (coverFor && !sel.has(coverFor)) setCoverFor(null);
  }, [sel, coverFor]);
  const [ctx, setCtx] = useState(null); // open context menu: { x, y, ids, at }
  const [moveIds, setMoveIds] = useState(null); // cards the "Move to board" window is open for
  const [boardList, setBoardList] = useState([]);
  const [clips, setClips] = useState([]);
  const [rectsVersion, setRectsVersion] = useState(0);

  const S = useRef({});
  S.current = { cards, arrows, files, sel, selArrow, editing, drawing, clip };

  // Top bar: the cached board's name and path at once. On leaving, remember the board as it is
  // now, so coming back never flashes an older copy.
  const info = useRef(cached && { board: cached.board, breadcrumbs: cached.breadcrumbs });
  useLayoutEffect(() => {
    setOpenInfo(info);
    if (info.current) onInfo(info.current);
    return () => {
      if (info.current) remember(boardId, { ...info.current, cards: Object.values(S.current.cards), arrows: Object.values(S.current.arrows), files: S.current.files });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A selected board card is probably about to be opened (the first tap of a double tap).
  useEffect(() => {
    const c = sel.size === 1 ? cards[[...sel][0]] : null;
    if (c?.type === 'board' && c.data.boardId) prefetchBoard(c.data.boardId);
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const fileInput = useRef(null);
  const cameraInput = useRef(null);
  const rects = useRef(new Map());
  const fresh = useRef(new Set());
  const makings = useRef(new Map()); // new cards that open for typing: id -> takes the making of it off the undo steps
  const space = useRef(false);
  const pointer = useRef(null);
  const toastTimer = useRef(null);
  const pendingFocus = useRef(focus);

  // action: optional { label, run } shown as a button in the message (e.g. Undo).
  const notify = useCallback((msg, action = null) => {
    setToast({ text: String(msg?.message || msg), action });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), action ? 5000 : 4000);
  }, []);

  // ---------- loading + live sync ----------
  const applyCards = useCallback(
    (list) =>
      setCards((prev) => {
        const n = { ...prev };
        for (const from of list) {
          const c = sync.shown(from);
          if (c?.board_id === boardId) n[c.id] = c;
          else delete n[from.id];
        }
        return n;
      }),
    [boardId]
  );
  const applyArrows = useCallback(
    (list, deleted = []) =>
      setArrows((prev) => {
        const n = { ...prev };
        for (const from of list) {
          const a = sync.shown(from);
          if (a) n[a.id] = a;
          else delete n[from.id];
        }
        for (const id of deleted) delete n[id];
        return n;
      }),
    []
  );

  const here = useRef(true); // false: another board is on the screen
  const load = useCallback(async () => {
    try {
      const d = await sync.load(boardId, () => fetchBoard(boardId));
      if (!here.current) return;
      setCards(byId(d.cards.filter((c) => c.board_id === boardId)));
      setArrows(byId(d.arrows));
      setFiles((f) => ({ ...f, ...d.files }));
      info.current = { board: d.board, breadcrumbs: d.breadcrumbs };
      onInfo(info.current);
      setLoaded(true);
    } catch (e) {
      if (!here.current) return;
      if (e.status === 404) {
        notify('That board no longer exists');
        location.hash = '#/b/root';
      } else if (e.status !== 401) notify(e);
    }
  }, [boardId, onInfo, notify]);

  useEffect(() => {
    here.current = true;
    openBoard.current = { notify, load };
    // Saves made before this board was opened (on it earlier, or a card moved here) answer to a board that is gone.
    sync.ended()?.then(() => here.current && load());
    return () => {
      here.current = false;
      openBoard.current = null;
    };
  }, [boardId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
    return openEvents(boardId, {
      cards: ({ cards: list }) => applyCards(list),
      delete: ({ ids }) =>
        setCards((prev) => {
          const n = { ...prev };
          for (const id of ids) delete n[id];
          return n;
        }),
      arrows: ({ arrows: list, deleted }) => applyArrows(list, deleted),
      board: ({ board: b, breadcrumbs }) => {
        if (b.id === boardId) onInfo({ board: b, breadcrumbs });
        else
          setCards((prev) => {
            const n = { ...prev };
            for (const c of Object.values(prev)) if (c.child?.id === b.id) n[c.id] = { ...c, child: { ...c.child, title: b.title, color: b.color, cover: b.data?.cover ?? null } };
            return n;
          });
      },
      resync: () => {
        load();
        loadClips();
      },
      reload: () => location.reload(), // the server swapped its database (Drive restore)
      clips: ({ clips: list, deleted }) =>
        setClips((prev) => {
          const gone = new Set([...deleted, ...list.map((c) => c.id)]);
          return [...list, ...prev.filter((c) => !gone.has(c.id))].sort((a, b) => b.created_at - a.created_at);
        }),
    });
  }, [boardId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => hidePdfLabels, [boardId]); // leaving the board hides the labels shown on its PDF cards

  const loadBoards = useCallback(() => {
    api('GET', '/api/boards')
      .then((r) => setBoardList(r.boards))
      .catch(() => {});
  }, []);
  const loadClips = useCallback(() => {
    if (isMaster())
      api('GET', '/api/clips')
        .then((r) => setClips(r.clips))
        .catch(() => {});
    loadBoards();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(loadClips, [loadClips]);
  // Home looks at the whole inbox: its badge counts every saved item and its panel starts on All boards.
  // Other boards count their own. Opening by itself always goes by this board's own items.
  const savedScope = boardId === 'root' ? 'all' : 'board';
  const ownClipCount = clips.filter((c) => c.board_id === boardId).length;
  const clipCount = savedScope === 'all' ? clips.length : ownClipCount;
  useEffect(() => onClipCount?.(clipCount, ownClipCount), [clipCount, ownClipCount, onClipCount]);

  // A search result on this same board only changes ?focus=.
  useEffect(() => {
    if (focus) {
      pendingFocus.current = focus;
      setRectsVersion((v) => v + 1);
    }
  }, [focus]);

  // The view is saved 300 ms after it settles, and at once when the page is hidden or closed (reload,
  // tab close, app switch) and when the board goes away (another board opened: Board is keyed by board).
  // It saves the view on the screen, so a pan React hasn't rendered yet (the fast path) is kept too. Only a view
  // this tab moved to is written: every pan or zoom makes a new view object, so one that is still the
  // object last saved (or loaded) is skipped. An idle tab that is closed, reloaded or hidden never
  // writes over a view another tab saved since.
  const savedView = useRef(viewNow());
  const saveView = useCallback(() => {
    const v = viewNow();
    if (v === savedView.current) return;
    savedView.current = v;
    try {
      localStorage.setItem('zb:view:' + boardId, JSON.stringify(v));
    } catch {}
  }, [boardId, engine]);
  useEffect(() => {
    const t = setTimeout(saveView, 300);
    return () => clearTimeout(t);
  }, [view, saveView]);
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && saveView();
    window.addEventListener('pagehide', saveView);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', saveView);
      document.removeEventListener('visibilitychange', hidden);
      saveView();
    };
  }, [saveView]);

  // ---------- geometry ----------
  const { toWorld } = engine;
  const centerWorld = useCallback(() => {
    const r = canvasRef.current.getBoundingClientRect();
    return toWorld(r.left + r.width / 2, r.top + r.height / 2);
  }, [toWorld]);

  // Card rectangles in world units, measured from offsets (never on pan). Cards culled off
  // screen keep their last size and follow their card's place; while dragging, only the dragged cards are measured, once per frame.
  const measureFrame = useRef(0);
  const [cardIndex] = useState(createCardIndex);
  const cardNode = (id) => worldRef.current?.querySelector(`[data-card-id="${CSS.escape(id)}"]`);
  // only: ids or nodes of the cards to look at.
  const measure = useCallback((only) => {
    const world = worldRef.current;
    if (!world) return;
    let m = rects.current; // copied at the first change: it holds every card of the board
    const els = only ? [...only].map((x) => (typeof x === 'string' ? cardNode(x) : x)).filter((el) => el?.isConnected) : world.querySelectorAll('[data-card-id]');
    // A card being dragged is drawn beside its place, with what is in it: `cards` gets the new one on the drop.
    const { drag } = engine.getTransient();
    const dragged = new Set(drag?.ids);
    const change = () => (m === rects.current ? (m = new Map(m)) : m);
    for (const el of els) {
      const id = el.dataset.cardId;
      const old = m.get(id);
      const box = boxIn(world, el);
      if (dragged.has(id) || dragged.has(S.current.cards[id]?.column_id)) {
        box.x = Math.round(box.x + drag.dx);
        box.y = Math.round(box.y + drag.dy);
      }
      cardIndex.measured(id);
      if (old && old.x === box.x && old.y === box.y && old.w === box.w && old.h === box.h) continue;
      change().set(id, box);
    }
    if (!only) {
      const drawn = new Set([...els].map((el) => el.dataset.cardId));
      for (const [id, r] of m) {
        const c = S.current.cards[id];
        if (!c) {
          change().delete(id);
        } else if (!drawn.has(id) && !c.column_id && (r.x !== Math.round(c.x) || r.y !== Math.round(c.y))) {
          change().set(id, { ...r, x: Math.round(c.x), y: Math.round(c.y) }); // moved while off screen (undo, another tab)
        }
      }
    }
    // Re-render only when something moved, so measuring can never feed itself.
    if (m === rects.current) return;
    rects.current = m;
    setRectsVersion((v) => v + 1);
  }, []);
  // Measured rectangle, or a guess for a card that was never on screen.
  const rectOf = (c) => rects.current.get(c.id) || { x: c.x, y: c.y, w: widthOf(c), h: 200 };
  const resized = useRef(new Set()); // nodes waiting for the next frame
  const measureSoon = useCallback(
    (nodes) => {
      for (const el of nodes) resized.current.add(el);
      cancelAnimationFrame(measureFrame.current);
      measureFrame.current = requestAnimationFrame(() => {
        const all = resized.current;
        resized.current = new Set();
        measure(all);
      });
    },
    [measure]
  );
  // While cards are dragged or a handle is pulled, the engine moves them on the page, once per frame; `cards` gets it
  // on release. Measuring moves the frame and the arrows along, rendered at once or they come one frame late.
  const dragDrawing = useRef(null);
  useEffect(() => {
    const shown = (id, w) => (S.current.cards[id] ? shownWidth(S.current.cards[id], w) : w);
    const onDraw = (ids) => flushSync(() => measure(ids));
    // Not when the drag is over: then `cards` gets its places and they are measured with it.
    const stopDrag = (dragDrawing.current = drawDrag(engine, cardNode, { onDraw: (drawn) => engine.getTransient().drag && worldRef.current && onDraw(drawn.keys()) }));
    const stopResize = drawResize(engine, { nodeOf: cardNode, shownWidth: shown, onDraw });
    return () => (stopDrag(), stopResize());
  }, [engine, measure]);
  // The engine gets every change to the cards here, and nowhere else: from this tab, the server or another
  // device. Not during a drag: the drop brings them, so the engine keeps the
  // cards as they were picked up.
  useLayoutEffect(() => {
    if (!dragIds.size || resizing.size) engine.setElements(Object.values(cards).map(elementOf));
  }, [engine, cards, dragIds, resizing]);
  useLayoutEffect(() => {
    const busy = [...engine.getState().dragging.keys(), ...engine.getState().resizing];
    measure(busy.length ? new Set(busy) : null);
  }, [cards, measure, engine]);

  // The online demo opens on a made-up moodboard: the first time, all of it is on the screen. On a phone
  // it would be too small to read, so there it starts at its left side.
  const fitFirst = useRef(DEMO && boardId === 'root' && !focus && !loadView(boardId));
  useLayoutEffect(() => {
    if (!fitFirst.current || !loaded) return;
    fitFirst.current = false;
    if (!Object.keys(cards).length) return;
    engine.setRects(rects.current, { replace: true });
    engine.fit();
    const { y, s } = engine.getTransient().view;
    if (s >= FIRST_ZOOM) return;
    const middle = canvasRef.current.clientHeight / 2;
    const left = Math.min(...Object.values(cards).map((c) => c.x));
    engine.setView({ x: 16 - left * FIRST_ZOOM, y: middle - ((middle - y) / s) * FIRST_ZOOM, s: FIRST_ZOOM });
  }, [engine, cards, loaded]);

  // The scale the view last came to rest at. Heavy work, like the image-size swap, goes by this one.
  const [settledS, setSettledS] = useState(view.s);
  useBoardEvent('settle', ({ view }) => setSettledS(view.s), { board: engine });
  const [canvasSize, setCanvasSize] = useState(FIRST_SIZE);

  // Jump to ?focus=<card> once it is there. On a big board one that is off screen isn't drawn, so not
  // measured either: then go by its own place, or its column's.
  useEffect(() => {
    const id = pendingFocus.current;
    const card = S.current.cards[id];
    if (!card || !loaded) return;
    const r = rects.current.get(id) || rectOf(S.current.cards[card.column_id] || card);
    pendingFocus.current = null;
    const c = canvasRef.current.getBoundingClientRect();
    const { s } = viewNow();
    engine.setView({ s, x: c.width / 2 - (r.x + r.w / 2) * s, y: c.height / 2 - (r.y + r.h / 2) * s });
    setSel(new Set([id]));
  }, [rectsVersion, loaded, cards]);


  // ---------- writes ----------
  const pushUndo = engine.undo.push;

  // Highest z handed out so far, including ones not rendered yet: two cards made before the next render
  // (two uploads finishing together) would otherwise get the same z and stack in no particular order.
  const zHigh = useRef(0);
  const topZ = () => Math.max(zHigh.current, ...Object.values(S.current.cards).map((c) => c.z || 0));

  const createCards = useCallback(
    async (list, { edit = false, record = true } = {}) => {
      if (!canAdd()) {
        notify(VIEW_ONLY);
        return [];
      }
      let z = topZ() + 1;
      const full = list.map((c) => ({ id: uid(), w: cardTypes.get(c.type).width, data: {}, ...c, z: c.column_id ? 0 : z++ }));
      zHigh.current = z - 1;
      const drawn = full.map((c) => ({
        board_id: boardId,
        x: 0,
        y: 0,
        h: null,
        color: null,
        column_id: null,
        sort: null,
        owner_id: whoAmI().key_id,
        ...c,
        child: c.type === 'board' ? { id: null, title: c.title || 'New board', count: 0 } : undefined,
      }));
      setCards((p) => ({ ...p, ...byId(drawn) }));
      if (edit && full[0]) {
        fresh.current.add(full[0].id);
        setSel(new Set([full[0].id]));
        setEditing(full[0].id);
      }
      const ids = full.map((c) => c.id);
      // The undo step is there from the start, not when the server has answered: Ctrl+Z right after must take back
      // this, not the change before it. Its own save waits for this one (sync.js). A save that fails takes it off.
      const forget = record && isMaster() ? pushUndo(() => deleteCards(ids, { record: false })) : null;
      if (forget && edit) makings.current.set(ids[0], forget);
      try {
        const { cards: made } = await sync.save({ ids, made: new Map(drawn.map((c) => [c.id, c])) }, async () => {
          const answer = await save('POST', `/api/boards/${encodeURIComponent(boardId)}/cards`, { cards: full });
          for (const c of answer.cards) if (c.child) madeBoards.set(c.id, c.child.id);
          return answer;
        });
        applyCards(made);
        return made;
      } catch (e) {
        forget?.();
        setCards((p) => {
          const n = { ...p };
          for (const id of ids) delete n[id];
          return n;
        });
        saveFailed(e);
        return [];
      }
    },
    [boardId, applyCards, pushUndo, notify] // deleteCards is hoisted via ref below
  );

  // Answers true once the server has deleted them.
  const deleteCards = useCallback(
    async (ids, { record = true } = {}) => {
      if (!ids.length) return;
      if (!isMaster()) {
        if (record) notify(MASTER_ONLY);
        return;
      }
      const gone = new Set(ids);
      for (const c of Object.values(S.current.cards)) if (c.column_id && gone.has(c.column_id)) gone.add(c.id);
      setCards((p) => {
        const n = { ...p };
        for (const id of gone) delete n[id];
        return n;
      });
      setArrows((p) => Object.fromEntries(Object.entries(p).filter(([, a]) => !gone.has(a.from_card) && !gone.has(a.to_card))));
      setSel((s) => (s.size ? new Set([...s].filter((id) => !gone.has(id))) : s));
      const saved = sync.save({ ids: gone, gone }, () => save('POST', '/api/cards/delete', { ids }));
      const forget =
        record &&
        pushUndo(async () => {
          const answer = await saved.catch(() => null); // undone before the server has answered
          if (!answer) return; // it said no: they are still there
          const { snapshot } = answer;
          const r = await sync.save({ ids: gone, made: new Map() }, () => save('POST', '/api/restore', { snapshot }));
          applyCards(r.cards);
          applyArrows(r.arrows);
        });
      try {
        await saved;
        return true;
      } catch (e) {
        if (forget) forget();
        saveFailed(e);
      }
    },
    [applyCards, applyArrows, pushUndo, notify]
  );

  // finish: optional, awaited before the request and answers the patches to send. For a move to another
  // board: the cards leave the screen at once, their place there is looked up meanwhile.
  // Answers true once the server has saved it.
  const patchCards = useCallback(
    async (patches, undo, finish) => {
      if (!patches.length) return;
      if (patches.some((p) => S.current.cards[p.id] && !mayPatch(S.current.cards[p.id], p))) return notify(canAdd() ? NOT_YOURS : VIEW_ONLY);
      const leaving = new Map(patches.filter((p) => p.board_id && p.board_id !== boardId).map((p) => [p.id, p.board_id]));
      for (const c of Object.values(S.current.cards)) if (c.column_id && leaving.has(c.column_id)) leaving.set(c.id, leaving.get(c.column_id));
      setCards((p) => {
        const n = { ...p };
        for (const pt of patches) {
          if (n[pt.id]) n[pt.id] = patched(n[pt.id], pt);
        }
        for (const id of leaving.keys()) delete n[id];
        return n;
      });
      if (leaving.size) {
        setArrows((p) => Object.fromEntries(Object.entries(p).filter(([, a]) => !leaving.has(a.from_card) && !leaving.has(a.to_card))));
        setSel(EMPTY);
      }
      if (undo) pushUndo(undo);
      const along = [...leaving].filter(([id]) => !patches.some((p) => p.id === id)).map(([id, board_id]) => ({ id, board_id }));
      const all = [...patches, ...along];
      try {
        const r = await sync.save({ ids: all.map((p) => p.id), patches: all }, async () => save('PATCH', '/api/cards', { cards: finish ? await finish(patches) : patches }));
        applyCards(r.cards);
        return true;
      } catch (e) {
        saveFailed(e);
      }
    },
    [boardId, applyCards, pushUndo, notify]
  );

  const createArrow = useCallback(
    async (from, to, { record = true, id = uid(), label = null, color = null, data = {} } = {}) => {
      if (!canAdd()) return notify(VIEW_ONLY);
      const arrow = { id, board_id: boardId, from_card: from, to_card: to, label, color, data, owner_id: whoAmI().key_id };
      setArrows((p) => ({ ...p, [id]: arrow }));
      const forget = record && isMaster() ? pushUndo(() => deleteArrowRef.current(id, { record: false })) : null;
      try {
        const r = await sync.save({ ids: [id, from, to], made: new Map([[id, arrow]]) }, () => save('POST', `/api/boards/${encodeURIComponent(boardId)}/arrows`, { id, from_card: from, to_card: to, label, color, data }));
        applyArrows([r.arrow]);
      } catch (e) {
        forget?.();
        applyArrows([], [id]);
        saveFailed(e);
      }
    },
    [boardId, applyArrows, pushUndo, notify]
  );

  const deleteArrow = useCallback(
    async (id, { record = true } = {}) => {
      if (!isMaster()) return notify(MASTER_ONLY);
      const a = S.current.arrows[id];
      applyArrows([], [id]);
      setSelArrow(null);
      const forget = record && a ? pushUndo(() => createArrow(a.from_card, a.to_card, { record: false, id: a.id, label: a.label, color: a.color, data: a.data })) : null;
      try {
        await sync.save({ ids: [id], gone: [id] }, () => save('DELETE', `/api/arrows/${id}`));
      } catch (e) {
        forget?.();
        saveFailed(e);
      }
    },
    [applyArrows, pushUndo, createArrow, notify]
  );
  const deleteArrowRef = useRef(deleteArrow);
  deleteArrowRef.current = deleteArrow;

  // Label, colour and style (data: start/end heads, dashed, weight). Undo restores all of them.
  const patchArrow = useCallback(
    function patchArrow(id, patch, { record = true } = {}) {
      const a = S.current.arrows[id];
      if (!a) return;
      if (!owns(a)) return notify(canAdd() ? NOT_YOURS : VIEW_ONLY);
      const st = arrowStyle(a);
      const before = { label: a.label ?? null, color: a.color ?? null, data: { start: st.start, end: st.end, dashed: st.dashed, weight: st.weight } };
      setArrows((p) => (p[id] ? { ...p, [id]: patched(p[id], patch) } : p));
      if (record) pushUndo(() => patchArrow(id, before, { record: false }));
      sync.save({ ids: [id], patches: [{ id, ...patch }] }, () => save('PATCH', `/api/arrows/${id}`, patch)).catch(saveFailed);
    },
    [pushUndo, notify]
  );

  // Moves are saved in boardInput.js: a drop in a column or a board needs more than its patches.
  useBoardEvent('commit', ({ kind, patches, before }) => kind === 'resize' && patchCards(patches, () => patchCards(before)), { board: engine });

  const undo = useCallback(async () => {
    try {
      if (!(await engine.undo.undo())) notify('Nothing to undo');
    } catch (e) {
      notify(e);
      load();
    }
  }, [notify, load]);

  const setLink = useCallback(
    async (id, url) => {
      setCards((p) => (p[id] ? { ...p, [id]: { ...p[id], data: { ...p[id].data, url, loading: true } } } : p));
      fresh.current.delete(id);
      let data = { url, title: url, description: null, site: null, image: null, loading: false };
      // The server fetches previews from other sites for master only; others keep the address as the title.
      if (isMaster()) {
        try {
          const prev = await api('GET', `/api/link-preview?url=${encodeURIComponent(url)}`);
          data = { ...data, ...prev, loading: false };
          if (prev.image) {
            const info = await api('GET', `/api/files/${prev.image}/info`).catch(() => null);
            if (info) setFiles((f) => ({ ...f, [prev.image]: info.file }));
          }
        } catch (e) {
          notify(`No preview: ${e.message}`);
        }
      }
      await sync.making(id)?.catch(() => {});
      // Videos get room to play.
      const wide = youtubeId(url) && (S.current.cards[id]?.w ?? cardTypes.get('link').width) <= cardTypes.get('link').width && !S.current.cards[id]?.column_id;
      patchCards([{ id, data, ...(wide ? { w: 400 } : {}) }]);
    },
    [patchCards, notify]
  );

  // ---------- saved items (clips) ----------
  const placeClip = useCallback(
    async (id, at) => {
      setClips((prev) => prev.filter((c) => c.id !== id));
      try {
        const { card } = await api('POST', `/api/clips/${id}/place`, { board_id: boardId, x: Math.round(at.x), y: Math.round(at.y) });
        applyCards([card]);
        setSel(new Set([card.id]));
        pushUndo(() => deleteCards([card.id], { record: false }));
      } catch (e) {
        notify(e);
        loadClips();
      }
    },
    [boardId, applyCards, pushUndo, deleteCards, notify, loadClips]
  );
  // Deleting a saved item can be undone: it leaves the list at once but is only deleted on the
  // server after the Undo message has gone (closing the page before then keeps it).
  const deleteClip = useCallback(
    (id) => {
      const clip = clips.find((c) => c.id === id);
      setClips((prev) => prev.filter((c) => c.id !== id));
      const timer = setTimeout(() => api('DELETE', `/api/clips/${id}`).catch(notify), 5000);
      notify('Saved item deleted', {
        label: 'Undo',
        run: () => {
          clearTimeout(timer);
          if (clip) setClips((prev) => [clip, ...prev.filter((c) => c.id !== id)].sort((a, b) => b.created_at - a.created_at));
        },
      });
    },
    [clips, notify]
  );

  // ---------- adding content ----------
  // A PDF's first page: drawn from the file just picked while it is small enough to hold in memory
  // (fast, nothing downloaded again); a bigger one is read from the server in pieces instead.
  // A video's frame: always from the file just picked (the browser reads it from disk, whatever its size).
  const previewFile = useCallback((f, picked) => {
    const job = isPdf(f) ? makePdfPreview(f.id, picked && picked.size <= PREVIEW_FROM_MEMORY ? picked : undefined) : isVideo(f) ? makeVideoPreview(f.id, picked) : null;
    job?.then((nf) => nf && setFiles((m) => ({ ...m, [nf.id]: nf })));
  }, []);

  // Pictures become image cards; any other file (a PDF, a ZIP…) a file card. Files too big for the
  // server are turned away before anything is sent. On the board, each file uploads in the background
  // as a placeholder card with its type and a progress bar (× cancels it), and turns into the real
  // card where it stood once it's stored; the board stays usable meanwhile.
  const addImages = useCallback(
    async (list, at) => {
      let all = [...list].filter(Boolean);
      if (!all.length) return;
      if (!canAdd()) return notify(VIEW_ONLY);
      if (DEMO && all.some((f) => !isImageFile(f))) {
        notify("PDFs and other files can't be uploaded in the demo. Host your own ZBoard to use them.");
        all = all.filter(isImageFile);
        if (!all.length) return;
      }
      const limit = await uploadLimit();
      const tooBig = all.filter((f) => f.size > limit);
      if (tooBig.length) {
        const f = tooBig[0];
        notify(`"${f.name || 'File'}" is ${formatBytes(f.size)}; the largest upload is ${formatBytes(limit)}${tooBig.length > 1 ? ` (${tooBig.length} files are too big)` : ''}.`);
        all = all.filter((f) => f.size <= limit);
        if (!all.length) return;
      }
      const cardFor = (f, extra) => ({ type: f.width && !isPdf(f) ? 'image' : 'file', data: { fileId: f.id, caption: '' }, ...extra });

      // Into a column: one go, with a message (a column has no free spot for placeholders).
      if (at.column_id) {
        const pics = all.filter(isImageFile).length;
        notify(`Uploading ${all.length} ${pics === all.length ? 'image' : 'file'}${all.length > 1 ? 's' : ''}…`);
        try {
          const made = await uploadFiles(all);
          setFiles((f) => ({ ...f, ...byId(made) }));
          setToast(null);
          await createCards(made.map((f, i) => cardFor(f, { column_id: at.column_id, sort: (at.sort ?? 0) + i * 0.001 })));
          made.forEach((f, i) => previewFile(f, all[i]));
        } catch (e) {
          notify(e);
        }
        return;
      }

      const spots = all.map((file, i) => ({ file, x: at.x + (i % 4) * 260, y: at.y + Math.floor(i / 4) * 260 }));
      // Bigger than one piece: resumable (uploads.js), kept going across boards, closed pages and lost
      // connections. Small ones go up in one request.
      const big = DEMO ? [] : spots.filter((s) => s.file.size > PIECE);
      for (const s of big) startUpload(s.file, { boardId, x: s.x, y: s.y }).catch((e) => notify(`${s.file.name}: ${e.message}`));
      const jobs = spots
        .filter((s) => !big.includes(s))
        .map(({ file, x, y }) => ({
          key: uid(),
          file,
          name: file.name || 'pasted.png',
          kind: isImageFile(file) ? 'image' : isPdf({ name: file.name, mime: file.type }) ? 'pdf' : isVideo({ name: file.name, mime: file.type }) ? 'video' : 'file',
          x,
          y,
          sent: 0,
          total: file.size,
        }));
      if (!jobs.length) return;
      setUploads((u) => [...u, ...jobs.map(({ file, ...j }) => j)]);
      const patch = (key, p) => setUploads((u) => u.map((j) => (j.key === key ? { ...j, ...p } : j)));
      const drop = (key) => setUploads((u) => u.filter((j) => j.key !== key));
      const run = async (job) => {
        const req = uploadFile(job.file, (sent, total) => patch(job.key, { sent, total }));
        uploadAborts.current.set(job.key, req.abort);
        try {
          const f = await req;
          setFiles((m) => ({ ...m, [f.id]: f }));
          drop(job.key);
          await createCards([cardFor(f, { x: job.x, y: job.y })]);
          previewFile(f, job.file);
        } catch (e) {
          if (e.cancelled) return drop(job.key);
          patch(job.key, { error: e.message });
          notify(`${job.name}: ${e.message}`);
          setTimeout(() => drop(job.key), 5000);
        } finally {
          uploadAborts.current.delete(job.key);
        }
      };
      // Two at a time: big files don't hold up the small ones for long, and the link isn't swamped.
      const queue = [...jobs];
      await Promise.all([0, 1].map(async () => {
        while (queue.length) await run(queue.shift());
      }));
    },
    [createCards, notify, previewFile, boardId]
  );

  // Big uploads (uploads.js): this board's are shown as placeholders; a finished one becomes its card.
  const [bigUploads, setBigUploads] = useState(getJobs);
  useEffect(() => {
    if (canAdd()) resumeUploads();
    const offJobs = subscribe(setBigUploads);
    const offDone = onFinished(({ card, file, movedHome, picked }) => {
      setFiles((m) => ({ ...m, [file.id]: file }));
      if (card.board_id === boardId) applyCards([card]);
      if (movedHome) notify(`${file.name}: its board was deleted, so it was put on Home.`);
      previewFile(file, picked);
    });
    return () => {
      offJobs();
      offDone();
    };
  }, [boardId, applyCards, notify, previewFile]);
  const repickFor = useRef(null);
  const repickInput = useRef(null);

  const addImageUrl = useCallback(
    async (url, at, extra = {}) => {
      // The server fetches pictures from other sites for master only; others get a link to it.
      if (!isMaster()) return void createCards([{ type: 'link', x: at.x, y: at.y, data: { url, title: extra.alt || url } }]);
      try {
        const { file } = await api('POST', '/api/upload-url', { url });
        setFiles((f) => ({ ...f, [file.id]: file }));
        await createCards([{ type: 'image', x: at.x, y: at.y, data: { fileId: file.id, caption: '', ...extra } }]);
      } catch (e) {
        notify(e);
      }
    },
    [createCards, notify]
  );

  const addLink = useCallback(
    async (url, at) => {
      const [c] = await createCards([{ type: 'link', x: at.x, y: at.y, data: { url, title: url, loading: true } }]);
      if (c) setLink(c.id, url);
    },
    [createCards, setLink]
  );

  const addText = useCallback((text, at) => createCards([{ type: 'note', x: at.x, y: at.y, data: { html: textToHtml(text) } }]), [createCards]);

  const addTool = useCallback(
    (kind, at) => {
      if (kind === 'image' || kind === 'file') {
        fileInput.current.dataset.at = JSON.stringify(at);
        fileInput.current.accept = kind === 'image' ? 'image/*' : '';
        fileInput.current.click();
        return;
      }
      const base = { type: kind, x: at.x, y: at.y, ...(at.column_id ? { column_id: at.column_id, sort: at.sort } : {}) };
      if (kind === 'note') createCards([base], { edit: true });
      else if (kind === 'todo') createCards([{ ...base, data: { title: '', items: [] } }], { edit: true });
      else if (kind === 'link') createCards([{ ...base, data: {} }], { edit: true });
      else if (kind === 'board') createCards([{ ...base, title: 'New board' }], { edit: true });
      else if (kind === 'color') createCards([{ ...base, data: { hex: '#ecbc1c' } }], { edit: true });
      else if (kind === 'column') {
        if (at.column_id) return notify("Columns can't go inside columns");
        createCards([{ type: 'column', x: at.x, y: at.y, data: { title: '' } }], { edit: true });
      }
    },
    [createCards, notify]
  );

  // ---------- card actions (passed to cards) ----------
  const lastRead = useRef(null);
  if (reader && files[reader.fileId]) lastRead.current = files[reader.fileId];
  const readFile = reader && lastRead.current?.id === reader.fileId ? lastRead.current : null; // stays when the card goes: a drawing may be under way
  const readCard = reader && cards[reader.cardId]?.data.fileId === reader.fileId ? cards[reader.cardId] : null; // the card the reader was opened from
  const stopEdit = useCallback((id) => setEditing((e) => (e === id ? null : e)), []);
  const drawnInView = useRef(0); // drawings saved since the open view opened, which Ctrl+Z there takes back
  useEffect(() => {
    drawnInView.current = 0;
  }, [lightbox, reader]);
  // Save what was drawn on a card. was: the card as it was last seen; change(data) answers the fields to save,
  // from what the card has now. Answers false when there is no card to keep it on: the drawing must then stay on
  // the screen. The card may have left this board meanwhile (another device moved or deleted it).
  const saveOnCard = useCallback(
    async (was, change) => {
      const { id } = was;
      const here = S.current.cards[id];
      const c = here || was;
      if (c.data.fileId !== was.data.fileId) {
        notify("The card has another file now, so this drawing can't be saved on it");
        return false;
      }
      const data = change(c.data);
      if (!Object.keys(data).length) return true;
      if (here) {
        const back = Object.fromEntries(Object.keys(data).map((k) => [k, c.data[k] ?? null]));
        patchCards([{ id, data }], () => patchCards([{ id, data: back }]));
        drawnInView.current++;
        return true;
      }
      const patches = [{ id, data }];
      let deleted = false;
      try {
        await sync.save({ ids: [id], patches }, async () => {
          const res = await save('PATCH', '/api/cards', { cards: patches });
          deleted = !res.cards.some((x) => x.id === id);
          if (deleted) throw new Error('This card was deleted. Put it back where it was deleted (Ctrl+Z), then save again.');
          return res;
        });
        return true;
      } catch (e) {
        notify(deleted ? e.message : e);
      }
      return false;
    },
    [patchCards, notify]
  );
  const saveInk = useCallback((card, strokes, start) => saveOnCard(card, (data) => ({ ink: endInk(strokes, start, data) })), [saveOnCard]);
  // Strokes (board units) become a drawing card sitting exactly where they were drawn.
  const saveDrawing = useCallback(
    async (strokes) => {
      const d = S.current.drawing;
      if (d?.kind === 'ink') {
        if (!(await saveInk(d.card, strokes, d.start))) return;
        setDrawing(null);
        if (S.current.cards[d.cardId]) setSel(new Set([d.cardId]));
        return;
      }
      setDrawing(null);
      if (!d) return;
      const old = d.cardId ? S.current.cards[d.cardId] : null;
      if (!strokes.length) {
        if (old) deleteCards([old.id]);
        return;
      }
      const b = inkBounds(strokes);
      const x = Math.floor(b.x);
      const y = Math.floor(b.y);
      const w = Math.max(1, Math.ceil(b.x + b.w) - x);
      const h = Math.max(1, Math.ceil(b.y + b.h) - y);
      const data = { strokes: mapStrokes(strokes, 1, -x, -y), vw: w, vh: h };
      if (old) {
        const back = { id: old.id, x: old.x, y: old.y, w: old.w, data: old.data };
        patchCards([{ id: old.id, x, y, w, data }], () => patchCards([back]));
        setSel(new Set([old.id]));
      } else {
        const [made] = await createCards([{ type: 'drawing', x, y, w, data }]);
        if (made) setSel(new Set([made.id]));
      }
    },
    [patchCards, createCards, deleteCards, saveInk]
  );

  // Add or remove a label on every selected card (one undo step).
  const toggleLabel = useCallback(
    (label, on) => {
      const cs = S.current.cards;
      const ids = [...S.current.sel].filter((id) => cs[id]);
      const patches = ids.map((id) => {
        const cur = cs[id].data.labels || [];
        return { id, data: { labels: on ? (cur.includes(label) ? cur : [...cur, label]) : cur.filter((l) => l !== label) } };
      });
      const back = ids.map((id) => ({ id, data: { labels: cs[id].data.labels || [] } }));
      patchCards(patches, () => patchCards(back));
    },
    [patchCards]
  );

  // Eyedropper on an image: the picked colour becomes a colour card beside it (Chrome / Edge).
  const pickColourFrom = useCallback(
    async (c) => {
      if (!('EyeDropper' in window)) return notify("This browser can't pick colours from the screen. Add a Color card and type the code.");
      let hex;
      try {
        hex = (await new window.EyeDropper().open()).sRGBHex;
      } catch {
        return; // cancelled
      }
      const near = Object.values(S.current.cards).filter((k) => k.type === 'color' && Math.abs(k.y - c.y) < 400 && k.x > c.x).length;
      const [made] = await createCards([{ type: 'color', x: c.x + widthOf(c) + 24, y: c.y + near * 190, data: { hex } }]);
      if (made) setSel(new Set([made.id]));
    },
    [createCards, notify]
  );

  // Swap an image card's picture, keeping its place, caption and labels.
  const replaceImage = useCallback(
    async (fileList) => {
      const id = replaceFor.current;
      const c = S.current.cards[id];
      if (!c || !fileList?.length) return;
      try {
        const [f] = await uploadFiles([fileList[0]]);
        setFiles((m) => ({ ...m, [f.id]: f }));
        const back = { id, data: { fileId: c.data.fileId, crop: c.data.crop ?? null, rotate: c.data.rotate ?? 0 } };
        patchCards([{ id, data: { fileId: f.id, crop: null, rotate: 0 } }], () => patchCards([back]));
      } catch (e) {
        notify(e);
      }
    },
    [patchCards, notify]
  );

  // Cover of the board a board card opens. Undo puts the old one back.
  const setCover = useCallback(
    async function setCover(cardId, cover, { record = true } = {}) {
      const childId = S.current.cards[cardId]?.child?.id;
      if (!childId) return;
      const before = S.current.cards[cardId].child.cover ?? null;
      const ids = Object.values(S.current.cards).filter((c) => c.child?.id === childId).map((c) => c.id);
      setCards((p) => {
        const n = { ...p };
        for (const id of ids) if (n[id]) n[id] = patched(n[id], { child: { cover } });
        return n;
      });
      // A picture cover needs room: a board card still at its small default size grows to a picture
      // card's width (undo puts it back).
      const card = S.current.cards[cardId];
      const w = widthOf(card);
      const grow = cover?.kind === 'image' && before?.kind !== 'image' && !card.column_id && w <= cardTypes.get('board').width;
      if (grow) patchCards([{ id: cardId, w: cardTypes.get('image').width }]);
      if (record)
        pushUndo(() => {
          setCover(cardId, before, { record: false });
          if (grow && S.current.cards[cardId]) patchCards([{ id: cardId, w }]);
        });
      try {
        await sync.save({ ids, patches: ids.map((id) => ({ id, child: { cover } })) }, () => save('PATCH', `/api/boards/${childId}`, { data: { cover } }));
      } catch (e) {
        saveFailed(e);
      }
    },
    [pushUndo, patchCards]
  );

  // An uploaded video full screen, from where it is if it is already playing in its card.
  const playFull = useCallback((id) => {
    const v = canvasRef.current?.querySelector(`[data-card-id="${id}"] .card-video video`);
    setPlayer({ cardId: id, fileId: S.current.cards[id].data.fileId, at: v?.currentTime || 0, paused: !!v?.paused });
    setClip(null);
  }, []);

  // A new card that was left empty goes away, and once it has, undo has nothing to do for it.
  const dropFresh = async (id) => {
    fresh.current.delete(id);
    if (await deleteCards([id], { record: false })) makings.current.get(id)?.();
  };
  const actions = useMemo(
    () => ({
      saveData: (id, data) => patchCards([{ id, data }]),
      stopEdit,
      finishNote: (id, html) => {
        stopEdit(id);
        const c = S.current.cards[id];
        if (!c) return;
        const empty = !htmlText(html).trim();
        if (empty && fresh.current.has(id)) return dropFresh(id);
        fresh.current.delete(id);
        if (html !== (c.data.html || '')) patchCards([{ id, data: { html } }]);
      },
      dropIfFresh: (id) => fresh.current.has(id) && dropFresh(id),
      setLink,
      renameBoard: async (cardId, title) => {
        setCards((p) => (p[cardId] ? { ...p, [cardId]: patched(p[cardId], { child: { title } }) } : p));
        const boardOf = () => S.current.cards[cardId]?.child?.id ?? madeBoards.get(cardId);
        // Under the board's own id too, as a new name from the top bar is (App.jsx): the last one counts.
        const known = boardOf();
        try {
          await sync.save({ ids: [cardId, known].filter(Boolean), patches: [{ id: cardId, child: { title } }, ...(known ? [{ id: known, title }] : [])] }, () => {
            const childId = boardOf();
            if (!childId) return null; // it is still being made
            setCards((p) => {
              const n = { ...p };
              for (const c of Object.values(p)) if (c.child?.id === childId) n[c.id] = patched(c, { child: { title } });
              return n;
            });
            return saveBoardName(childId, title);
          });
        } catch (e) {
          saveFailed(e);
        }
      },
      setCover,
      editCard: (id) => {
        if (!owns(S.current.cards[id])) return;
        setSel(new Set([id]));
        setEditing(id);
      },
      ensureFile: async (fileId) => {
        if (S.current.files[fileId]) return;
        const r = await api('GET', `/api/files/${fileId}/info`).catch(() => null);
        if (r) setFiles((f) => ({ ...f, [fileId]: r.file }));
      },
      playInCard: (id) => setClip({ cardId: id, at: 0, paused: false }),
      playFull,
      // A PDF or text file read inside its card, and from there full screen at the same page or place.
      readInCard: (id) => setClip({ cardId: id, read: true }),
      readFull: (id, where) => {
        setReader({ fileId: S.current.cards[id].data.fileId, cardId: id, ...where });
        setClip(null);
      },
      closeClip: () => setClip(null),
      // A PDF or video that has no picture yet (added another way): this browser draws it.
      ensurePreview: async (fileId, video) => {
        if (!canAdd()) return;
        const nf = await (video ? makeVideoPreview(fileId) : makePdfPreview(fileId));
        if (nf) setFiles((f) => ({ ...f, [fileId]: nf }));
      },
    }),
    [patchCards, deleteCards, setLink, stopEdit, notify, setCover]
  );

  // Drawing mode, empty or with a drawing card's strokes moved back to board units.
  const openDrawing = useCallback((c) => {
    setSel(EMPTY);
    setEditing(null);
    if (!c) return canAdd() && setDrawing({ cardId: null, strokes: [] });
    if (!owns(c)) return;
    const k = widthOf(c) / (c.data.vw || 1);
    setDrawing({ cardId: c.id, strokes: mapStrokes(c.data.strokes || [], k, c.x, c.y) });
  }, []);

  // Draw on an image: strokes are kept on the image card, in units of its whole picture (ink.js).
  const openInk = useCallback((c) => {
    if (!owns(c)) return;
    const cardEl = worldRef.current?.querySelector(`[data-card-id="${CSS.escape(c.id)}"]`);
    const wrap = cardEl?.querySelector('.img-wrap');
    const r = rects.current.get(c.id);
    if (!wrap || !r) return;
    setSel(EMPTY);
    setEditing(null);
    const frame = { x: r.x + cardEl.clientLeft + wrap.offsetLeft, y: r.y + cardEl.clientTop + wrap.offsetTop, w: wrap.offsetWidth, h: wrap.offsetHeight };
    const start = startInk(c.data, S.current.files[c.data.fileId], frame);
    setDrawing({ cardId: c.id, card: c, kind: 'ink', frame, start, strokes: start.strokes });
  }, []);

  // Anything that isn't read or played downloads. target=_blank: in the home-screen app on an iPhone the
  // file opens over the app (with Done) instead of replacing it with no way back; computers just download.
  const downloadFile = (f) => {
    const a = document.createElement('a');
    a.href = fileUrl(f.id);
    a.download = f.name || 'file';
    a.target = '_blank';
    a.rel = 'noopener';
    a.click();
  };

  const closeReader = useCallback(() => setReader(null), []);
  const openCard = useCallback((c) => {
    if (!c) return;
    cardTypes.get(c.type).open?.(c, {
      openDrawing,
      showPicture: setLightbox,
      openBoard({ data, child }) {
        // The top bar names the new board right away (from its card), not when its contents arrive.
        const board = { id: data.boardId, title: child?.title || 'Untitled' };
        if (info.current) onInfo({ board, breadcrumbs: [...info.current.breadcrumbs, board] });
        location.hash = `#/b/${data.boardId}`;
      },
      openFile({ id, data: { fileId } }) {
        const f = S.current.files[fileId];
        // A browser that can't run pdf.js gets the PDF in its own viewer, in a new window (over the app
        // with a Done button when ZBoard runs from the home screen). The reader is never mounted then,
        // so nothing flashes first.
        if (readable(f)) return setReader({ fileId, cardId: id });
        if (isPdf(f)) return void window.open(fileUrl(fileId), '_blank', 'noopener');
        if (isVideo(f)) return playFull(id);
        downloadFile(f || { id: fileId });
      },
    });
  }, [openDrawing, onInfo]);

  const startEdit = useCallback((id) => {
    setSel(new Set([id]));
    if (!owns(S.current.cards[id])) return;
    setEditing(id);
  }, []);

  // These act on the selection, or on the cards a context menu was opened for.
  const pick = (only) => (Array.isArray(only) ? only : [...S.current.sel]);

  const duplicate = useCallback((only) => {
    const cs = S.current.cards;
    const picked = pick(only).map((id) => cs[id]).filter(Boolean);
    if (!picked.length) return;
    const list = [];
    for (const c of picked) {
      const copy = { type: c.type, x: c.x + 24, y: c.y + 24, w: c.w, color: c.color, data: { ...c.data } };
      if (c.column_id) Object.assign(copy, { column_id: c.column_id, sort: (c.sort ?? 0) + 0.5 });
      if (c.type === 'board') copy.copyFrom = c.data.boardId;
      copy.id = uid();
      list.push(copy);
      if (c.type === 'column') {
        for (const k of Object.values(cs).filter((k) => k.column_id === c.id)) {
          const kc = { id: uid(), type: k.type, w: k.w, color: k.color, data: { ...k.data }, column_id: copy.id, sort: k.sort };
          if (k.type === 'board') kc.copyFrom = k.data.boardId;
          list.push(kc);
        }
      }
    }
    createCards(list).then((made) => setSel(new Set(made.filter((c) => !list.find((l) => l.id === c.id)?.column_id || picked.some((p) => p.column_id)).map((c) => c.id))));
  }, [createCards]);

  const setColor = useCallback(
    (color, only) => {
      const cs = S.current.cards;
      const ids = pick(only).filter((id) => cs[id]);
      const before = ids.map((id) => ({ id, color: cs[id].color ?? null }));
      patchCards(ids.map((id) => ({ id, color })), () => patchCards(before));
    },
    [patchCards]
  );

  // A coloured strip across the top of the selected cards (data.strip, a hex colour or null).
  const setStrip = useCallback(
    (strip, only) => {
      const cs = S.current.cards;
      const ids = pick(only).filter((id) => cs[id]);
      const before = ids.map((id) => ({ id, data: { strip: cs[id].data.strip ?? null } }));
      patchCards(ids.map((id) => ({ id, data: { strip } })), () => patchCards(before));
    },
    [patchCards]
  );

  const bringToFront = useCallback((only) => {
    const cs = S.current.cards;
    let z = topZ();
    const ids = pick(only).filter((id) => cs[id] && !cs[id].column_id).sort((a, b) => stackOrder(cs[a], cs[b]));
    const before = ids.map((id) => ({ id, z: cs[id].z }));
    const patches = ids.map((id) => ({ id, z: ++z }));
    zHigh.current = z;
    patchCards(patches, () => patchCards(before));
  }, [patchCards]);

  const sendToBack = useCallback((only) => {
    const cs = S.current.cards;
    let z = Math.min(0, ...Object.values(cs).map((c) => c.z || 0));
    const ids = pick(only).filter((id) => cs[id] && !cs[id].column_id).sort((a, b) => stackOrder(cs[b], cs[a]));
    const before = ids.map((id) => ({ id, z: cs[id].z }));
    patchCards(ids.map((id) => ({ id, z: --z })), () => patchCards(before));
  }, [patchCards]);

  // Tidy the selection into a grid from its top-left corner, in reading order (rows top to bottom,
  // left to right). Each column is as wide as its widest card, each row as tall as its tallest.
  // A selection that already sits in one row (or one column) stays that way.
  const arrangeGrid = useCallback(() => {
    const cs = S.current.cards;
    const items = [...S.current.sel]
      .filter((id) => cs[id] && !cs[id].column_id)
      .map((id) => ({ id, r: rects.current.get(id) || { x: cs[id].x, y: cs[id].y, w: widthOf(cs[id]), h: 200 } }));
    if (items.length < 2) return;
    const GAP = 24;
    items.sort((a, b) => a.r.y + a.r.h / 2 - (b.r.y + b.r.h / 2));
    const rows = [];
    for (const it of items) {
      const row = rows[rows.length - 1];
      const mid = it.r.y + it.r.h / 2;
      if (row && mid - row.mid < Math.min(row.h, it.r.h) / 2) row.items.push(it);
      else rows.push({ mid, h: it.r.h, items: [it] });
    }
    const ordered = rows.flatMap((row) => row.items.sort((a, b) => a.r.x - b.r.x));
    const cols = rows.length === 1 ? ordered.length : rows.every((row) => row.items.length === 1) ? 1 : Math.ceil(Math.sqrt(ordered.length));
    const colW = [];
    const rowH = [];
    ordered.forEach((it, i) => {
      colW[i % cols] = Math.max(colW[i % cols] || 0, it.r.w);
      rowH[Math.floor(i / cols)] = Math.max(rowH[Math.floor(i / cols)] || 0, it.r.h);
    });
    const x0 = Math.min(...items.map((it) => it.r.x));
    const y0 = Math.min(...items.map((it) => it.r.y));
    const colX = colW.map((_, c) => x0 + colW.slice(0, c).reduce((s, w) => s + w + GAP, 0));
    const rowY = rowH.map((_, r) => y0 + rowH.slice(0, r).reduce((s, h) => s + h + GAP, 0));
    const patches = ordered.map((it, i) => ({ id: it.id, x: Math.round(colX[i % cols]), y: Math.round(rowY[Math.floor(i / cols)]) }));
    const moved = patches.filter((p) => p.x !== cs[p.id].x || p.y !== cs[p.id].y);
    const before = moved.map((p) => ({ id: p.id, x: cs[p.id].x, y: cs[p.id].y }));
    patchCards(moved, () => patchCards(before));
  }, [patchCards]);

  // Group the selection by label: one block per label (a card with several goes under its first),
  // cards without a label last. Each block is a grid three cards wide, in reading order; blocks sit
  // side by side from the selection's top-left corner, alphabetically, with a wide gap between.
  const arrangeByLabel = useCallback(() => {
    const cs = S.current.cards;
    const items = [...S.current.sel].filter((id) => cs[id] && !cs[id].column_id).map((id) => ({ id, r: rectOf(cs[id]), label: cs[id].data.labels?.[0] || '' }));
    if (items.length < 2) return;
    const GAP = 24;
    const GROUP_GAP = 120;
    const COLS = 3;
    const groups = new Map();
    for (const it of items.sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x)) {
      if (!groups.has(it.label)) groups.set(it.label, []);
      groups.get(it.label).push(it);
    }
    const names = [...groups.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })));
    let x = Math.min(...items.map((it) => it.r.x));
    const y0 = Math.min(...items.map((it) => it.r.y));
    const patches = [];
    for (const name of names) {
      const g = groups.get(name);
      const cols = Math.min(COLS, g.length);
      const colW = [];
      const rowH = [];
      g.forEach((it, i) => {
        colW[i % cols] = Math.max(colW[i % cols] || 0, it.r.w);
        rowH[Math.floor(i / cols)] = Math.max(rowH[Math.floor(i / cols)] || 0, it.r.h);
      });
      const colX = colW.map((_, c) => x + colW.slice(0, c).reduce((s, w) => s + w + GAP, 0));
      const rowY = rowH.map((_, r) => y0 + rowH.slice(0, r).reduce((s, h) => s + h + GAP, 0));
      g.forEach((it, i) => patches.push({ id: it.id, x: Math.round(colX[i % cols]), y: Math.round(rowY[Math.floor(i / cols)]) }));
      x += colW.reduce((s, w) => s + w, 0) + GAP * (cols - 1) + GROUP_GAP;
    }
    const moved = patches.filter((p) => p.x !== cs[p.id].x || p.y !== cs[p.id].y);
    const before = moved.map((p) => ({ id: p.id, x: cs[p.id].x, y: cs[p.id].y }));
    patchCards(moved, () => patchCards(before));
    notify(`Grouped ${items.length} cards into ${names.length} label group${names.length > 1 ? 's' : ''}`);
  }, [patchCards, notify]);

  // Fit the selection together like a puzzle, from its top-left corner: own sizes, small gaps, as little
  // empty space as possible (packTight). Cards that overlap move as one. Selected cards are always drawn,
  // also off screen, so every one can be measured. A selected picture or file shows an "Add a caption" row
  // that goes away again: .resting hides it meanwhile, or it would leave uneven gaps and false overlaps.
  const arrangeTight = useCallback(() => {
    measure();
    const cs = S.current.cards;
    const world = worldRef.current;
    const ids = [...S.current.sel].filter((id) => cs[id] && !cs[id].column_id && rects.current.has(id)).sort((a, b) => stackOrder(cs[a], cs[b]));
    if (ids.length < 2) return;
    world.classList.add('resting');
    const items = ids.map((id) => {
      const r = rects.current.get(id);
      return { id, r: { ...r, h: world.querySelector(`[data-card-id="${CSS.escape(id)}"]`)?.offsetHeight ?? r.h } };
    });
    world.classList.remove('resting');
    const spots = packTight(items.map((it) => it.r), 24);
    // Moved by whole steps from where each card is, so cards that overlap keep their exact places.
    const patches = items.map((it, i) => ({ id: it.id, x: cs[it.id].x + spots[i].x - it.r.x, y: cs[it.id].y + spots[i].y - it.r.y }));
    const moved = patches.filter((p) => p.x !== cs[p.id].x || p.y !== cs[p.id].y);
    if (!moved.length) return notify('Nothing to move: these cards are already packed, or overlap and move as one');
    const before = moved.map((p) => ({ id: p.id, x: cs[p.id].x, y: cs[p.id].y }));
    patchCards(moved, () => patchCards(before));
    setSel(EMPTY); // or those caption rows would still lie over the next card
    notify(`Packed ${items.length} cards together`);
  }, [patchCards, notify, measure]);

  // Even out the selected images: each gets the same area on the board (the middle one of the
  // selection's current sizes), so wide and tall pictures look equally big. Width follows from the
  // picture's shape, kept between 120 and 720.
  const evenImages = useCallback(() => {
    const cs = S.current.cards;
    const fs = S.current.files || {};
    const imgs = [...S.current.sel]
      .map((id) => cs[id])
      .filter((c) => c && c.type === 'image' && !c.column_id)
      .map((c) => {
        const f = fs[c.data.fileId];
        const rot = c.data.rotate || 0;
        const crop = c.data.crop || { w: 1, h: 1 };
        const fw = f?.width ? (rot % 180 ? f.height : f.width) * crop.w : null;
        const fh = f?.height ? (rot % 180 ? f.width : f.height) * crop.h : null;
        const w = widthOf(c);
        const r = rects.current.get(c.id);
        const aspect = fw && fh ? fw / fh : r?.h ? w / r.h : 1;
        return { c, w, aspect };
      });
    if (imgs.length < 2) return;
    const areas = imgs.map((it) => (it.w * it.w) / it.aspect).sort((a, b) => a - b);
    const area = clamp(areas[Math.floor(areas.length / 2)], 160 * 160, 480 * 480);
    const patches = imgs.map((it) => ({ id: it.c.id, w: Math.round(clamp(Math.sqrt(area * it.aspect), 120, 720)) })).filter((p) => p.w !== widthOf(cs[p.id]));
    const before = patches.map((p) => ({ id: p.id, w: widthOf(cs[p.id]) }));
    patchCards(patches, () => patchCards(before));
    notify(`Resized ${patches.length} image${patches.length === 1 ? '' : 's'} to an even size`);
  }, [patchCards, notify]);

  const selectAll = useCallback(() => {
    const cs = S.current.cards;
    setSel(new Set(Object.values(cs).filter((c) => !c.column_id || !cs[c.column_id]).map((c) => c.id)));
  }, []);

  const fitAll = useCallback(() => {
    engine.setRects(rects.current, { replace: true }); // the sizes as they are drawn now
    engine.fit();
  }, [engine]);

  // Move cards to another board, below everything on it (land.js). back: their patches for undo, with the
  // place and column they come from. widths: their own widths (id -> { w }), when they are drawn at another one.
  const moving = useRef(null);
  const moveCards = useCallback(
    (back, target, widths) => {
      const cs = S.current.cards;
      const items = back
        .filter((b) => cs[b.id])
        .map((b) => {
          const c = cs[b.id];
          const r = rectOf(c);
          const out = !!(b.column_id && cs[b.column_id]);
          const at = c.column_id ? r : c; // a card in a column has no place of its own
          return { card: c, x: at.x, y: at.y, w: out ? (widths?.get(c.id)?.w ?? c.w) || cardTypes.get(c.type).width : r.w, h: r.h, out };
        });
      if (!items.length) return;
      const ids = new Set(items.map((it) => it.card.id));
      for (const c of Object.values(cs)) if (ids.has(c.column_id)) ids.add(c.id);
      // The server drops an arrow when only one of its cards moves away.
      const cut = Object.values(S.current.arrows).filter((a) => ids.has(a.from_card) !== ids.has(a.to_card));
      const files = S.current.files;
      const earlier = moving.current;
      let title = '';
      const saved = patchCards(
        items.map((it) => ({ id: it.card.id, board_id: target, column_id: null })),
        async () => {
          const moved = await saved;
          await patchCards(back);
          if (moved) await Promise.all(cut.map((a) => createArrow(a.from_card, a.to_card, { record: false, id: a.id, label: a.label, color: a.color, data: a.data })));
          load(); // arrows and stacked cards that came along
        },
        async (patches) => {
          await earlier; // so two quick moves don't take the same place
          const board = await save('GET', `/api/boards/${encodeURIComponent(target)}?files=1`);
          title = board.board.title || 'Untitled';
          const at = landing(items, files, board);
          return patches.map((p) => ({ ...p, ...at.get(p.id) }));
        }
      );
      moving.current = saved;
      saved.then((ok) => {
        if (!ok) return;
        const name = title.length > 60 ? title.slice(0, 60) + '…' : title;
        notify(`Moved ${items.length} card${items.length > 1 ? 's' : ''} to “${name}”`, { label: 'Open', run: () => (location.hash = `#/b/${target}?focus=${items[0].card.id}`) });
      });
    },
    [patchCards, createArrow, load, notify]
  );

  const moveToBoard = useCallback(
    (ids, target) => {
      const cs = S.current.cards;
      const top = ids.filter((id) => cs[id] && !(cs[id].column_id && ids.includes(cs[id].column_id)));
      moveCards(top.map((id) => ({ id, board_id: boardId, x: cs[id].x, y: cs[id].y, column_id: cs[id].column_id ?? null, sort: cs[id].sort })), target);
    },
    [boardId, moveCards]
  );
  const openMoveTo = (ids) => {
    setMoveIds(ids);
    loadBoards();
  };

  // ---------- context menu ----------
  const showMenu = (cx, cy, at, ids) => {
    setCtx({ x: cx, y: cy, ids, at: { x: Math.round(at.x), y: Math.round(at.y) } });
    loadBoards();
  };
  const closeMenu = useCallback(() => setCtx(null), []);

  // ---------- drop targets ----------
  const findHint = useCallback(
    (cx, cy, dragging, { columnsOk = true } = {}) => {
      for (const el of document.elementsFromPoint(cx, cy)) {
        const cardEl = el.closest('[data-card-id]');
        if (cardEl && dragging.has(cardEl.dataset.cardId)) continue;
        const col = el.closest('.card-column');
        if (col && columnsOk) {
          const colId = col.dataset.cardId;
          const w = toWorld(cx, cy);
          const kids = Object.values(S.current.cards)
            .filter((c) => c.column_id === colId && !dragging.has(c.id))
            .sort((a, b) => a.sort - b.sort);
          let index = kids.findIndex((k) => {
            const r = rects.current.get(k.id);
            return r && w.y < r.y + r.h / 2;
          });
          if (index < 0) index = kids.length;
          return { columnId: colId, index, before: kids[index - 1]?.sort, after: kids[index]?.sort };
        }
        const b = el.closest('[data-drop-board]');
        if (b && b.dataset.dropBoard !== boardId) return { boardId: b.dataset.dropBoard, el: b };
        if (cardEl) return null;
        if (el === canvasRef.current) return null;
      }
      return null;
    },
    [toWorld, boardId]
  );

  // Dropping into a board, macOS style. While a board is the target the dragged cards shrink to a
  // small thumbnail hanging just below-right of the pointer, so the board under it stays visible;
  // on drop a copy of each card is sucked into the board. Direct DOM work: it runs on every pointer
  // move and React never sets these properties on cards.
  const dragEls = (g) => g.ids.map((id) => worldRef.current?.querySelector(`[data-card-id="${CSS.escape(id)}"]`)).filter(Boolean);
  const shrinkDragged = (g, ev) => {
    const els = dragEls(g);
    if (!ev) {
      for (const el of els) {
        el.style.transform = '';
        el.style.transformOrigin = '';
        delete el.dataset.shrink;
      }
      return;
    }
    const s = viewNow().s;
    const p = toWorld(ev.clientX, ev.clientY);
    els.forEach((el, i) => {
      const id = el.dataset.cardId;
      const st = g.start.get(id);
      if (!st) return;
      // Pointer position inside the card, in card (world) units; constant for the rest of the drag.
      const ox = p.x - (st.x + (ev.clientX - g.sx) / s);
      const oy = p.y - (st.y + (ev.clientY - g.sy) / s);
      const k = Math.min(0.6, Math.max(0.04, 56 / (Math.max(el.offsetWidth, el.offsetHeight, 1) * s)));
      const gap = (16 + Math.min(i, 4) * 6) / s;
      el.style.transformOrigin = '0 0';
      el.style.transform = `translate(${ox + gap}px, ${oy + gap}px) scale(${k})`;
      el.dataset.shrink = '';
    });
  };
  const suckInto = (g, target) => {
    if (!target?.isConnected) return;
    const icon = target.querySelector('.board-icon') || target;
    const t = icon.getBoundingClientRect();
    const tx = t.left + t.width / 2;
    const ty = t.top + t.height / 2;
    dragEls(g).forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const w = el.offsetWidth || 1;
      const k = r.width / w;
      const ghost = el.cloneNode(true);
      for (const a of ['data-card-id', 'data-drop-board', 'data-lift', 'data-shrink']) ghost.removeAttribute(a);
      ghost.className = el.className.replace(/\b(dragging|selected)\b/g, '') + ' suck-ghost';
      Object.assign(ghost.style, { left: '0px', top: '0px', width: w + 'px', height: el.offsetHeight + 'px', transform: '', translate: '', transformOrigin: '0 0', zIndex: '' });
      document.body.appendChild(ghost);
      const anim = ghost.animate(
        [
          { transform: `translate(${r.left}px, ${r.top}px) scale(${k})`, opacity: 1 },
          { transform: `translate(${tx}px, ${ty}px) scale(0.01)`, opacity: 0.2 },
        ],
        { duration: 320, delay: i * 30, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'both' }
      );
      const done = () => ghost.remove();
      anim.onfinish = done;
      anim.oncancel = done;
    });
    icon.animate([{ scale: 1 }, { scale: 1 }, { scale: 1.14 }, { scale: 1 }], { duration: 520, easing: 'ease-out' });
  };

  // A key that may not arrange moves only its own cards, and a column only while nobody else's cards are in it.
  const canMove = (ids) =>
    isMaster() || ids.every((id) => mayArrange(S.current.cards[id]) && Object.values(S.current.cards).every((c) => c.column_id !== id || mayArrange(c)));

  const canMoveRef = useRef(null);
  canMoveRef.current = connecting ? () => false : canMove; // while an arrow waits, a finger that rests on a card is still a tap

  // A held card swells and shakes (styles.css, [data-lift]). Set on the card's element straight away and
  // in state for its selection frame, which sits outside the card and must swell with it.
  const liftCard = (el, v) => {
    if (v) el.dataset.lift = v;
    else delete el.dataset.lift;
    setLift(v ? { id: el.dataset.cardId, v } : null);
  };

  // Hold the action bar back for the double-tap window: a second tap that opens the card
  // then doesn't flip the bottom bar to the card's actions and straight back again.
  const holdPanel = () => {
    setPanelHold(true);
    clearTimeout(panelHoldTimer.current);
    panelHoldTimer.current = setTimeout(() => setPanelHold(false), 350);
  };

  const openOrEdit = (id, target) => {
    const c = S.current.cards[id];
    if (!c || S.current.editing === c.id) return;
    const { open, opens } = cardTypes.get(c.type);
    if (c.type === 'board' && owns(c) && target?.closest('.board-title')) startEdit(c.id); // double-click the name to rename
    else if (open && opens?.(c) !== false) openCard(c);
    else startEdit(c.id);
  };
  const labelArrow = (id) => {
    setSelArrow(id);
    setTimeout(() => document.querySelector('.item-actions [aria-label="Label"]')?.click(), 0);
  };

  // ---------- mouse, pen and touch: the engine's gestures ----------
  const stopTyping = () => S.current.editing && document.activeElement?.blur?.();
  // The tap chose the other end of the arrow, or, on empty board, none. The first card stays selected.
  const connectTo = (id) => {
    if (id === connecting) return;
    if (id) {
      createArrow(connecting, id);
      setConnected(true);
      setTimeout(() => setConnected(false), 350);
    }
    setConnecting(null);
    setSel(new Set([connecting]));
  };
  // A pen or mouse selects as it goes down, which would take the arrow back: here its press on a card is that tap.
  const pressed = useRef(null); // { id, pointerId }
  const pressConnects = (e) => {
    const id = connecting && e.pointerType !== 'touch' && !e.button && cardIdAt(e.target);
    if (id) pressed.current = { id, pointerId: e.pointerId };
    return !!id;
  };
  useEffect(() => {
    if (!connecting) return;
    const end = (e) => {
      const press = pressed.current;
      if (press?.pointerId !== e.pointerId) return;
      pressed.current = null;
      if (e.type === 'pointerup' && cardIdAt(e.target) === press.id) connectTo(press.id);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      pressed.current = null;
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [connecting]);
  const input = useBoardInput(engine, {
    ...{ S, boardId, cards, sel, selArrow, rects, pointer, space, isMac: IS_MAC, idAt: cardIdAt, canvas: () => canvasRef.current, cardNode },
    ...{ setCards, setSel, setSelArrow, setBox, setHint, setDragIds, setTempArrow, setGhost, setEditing, liftCard },
    ...{ load, patchCards, moveCards, createArrow, suckInto, shrinkDragged, stopTyping, openMenu: (...at) => (setConnecting(null), showMenu(...at)) },
    raise: (z) => (zHigh.current = Math.max(zHigh.current, z)), // new cards go above what was dragged
    searchTag: (tag) => window.dispatchEvent(new CustomEvent('zb:search', { detail: { tag } })),
    create(kind, how, at, column) {
      if (how === 'click') return addTool(kind, { x: Math.round(at.x - cardTypes.get(kind).width / 2), y: Math.round(at.y - 60) });
      const place = { x: Math.round(at.x - 20), y: Math.round(at.y - 20) };
      addTool(kind, column ? { ...place, column_id: column.columnId, sort: sortBetween(column.before, column.after) } : place);
    },
    onTap(id) {
      if (connecting) return connectTo(id);
      if (id) holdPanel();
      if (S.current.editing !== id) stopTyping();
    },
    onActivate(hit, how, target) {
      if (connecting || connected) return;
      if (hit.kind === 'link') labelArrow(hit.id);
      else if (hit.id) openOrEdit(hit.id, how === 'double-click' ? target : null); // a double tap on a board's name opens it
    },
  });
  // Anything else that is done with the selection meanwhile takes the arrow back.
  useEffect(() => {
    if (connecting && (!cards[connecting] || sel.size !== 1 || !sel.has(connecting))) setConnecting(null);
  }, [connecting, cards, sel]);
  useEffect(() => () => engine.destroy(), [engine]); // after the input has ended what it held

  // ---------- keyboard, paste, drop ----------
  // Where pasted things go: under the pointer if it is over the board, else the middle of the screen.
  const pointerWorld = useCallback(() => {
    const p = pointer.current;
    const r = canvasRef.current.getBoundingClientRect();
    const inside = p && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
    return inside ? toWorld(p.x, p.y) : centerWorld();
  }, [toWorld, centerWorld]);
  const { cutIds, copy, pasteAt, clipKey } = useClipboard({ S, boardId, notify, patchCards, createCards, createArrow, load, setSel, addImages, addLink, addText, pointerWorld });

  useEffect(() => {
    const down = (e) => {
      if (S.current.drawing) return; // the drawing layer has its own keys
      const typing = e.target.closest?.('input, textarea, [contenteditable="true"]');
      if ((lightbox || reader) && !typing && drawnInView.current && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        drawnInView.current--;
        return void undo();
      }
      if (reader || player) return; // the reader and the player have their own keys
      if (e.key === 'Escape') {
        if (connecting) return setConnecting(null);
        if (lightbox) return setLightbox(null);
        if (typing) {
          e.target.blur();
          setEditing(null);
        } else if (S.current.clip?.read) {
          setClip(null); // the reader inside a card
          if (e.target.closest?.('.card-reader')) e.target.blur();
        } else {
          setSel(EMPTY);
          setSelArrow(null);
        }
        return;
      }
      // Other keys inside a dialog (search, menus) belong to it: Space presses its buttons, not pans.
      if (typing || lightbox || e.target.closest?.('[role="dialog"]')) return;
      // A video in its card that was just clicked: Space plays and pauses it, the arrows seek.
      if (e.target.closest?.('video') && /^( |Arrow.*)$/.test(e.key)) return;
      // The reader inside a card that was just clicked: the keys scroll and copy its text.
      if (e.target.closest?.('.card-reader')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const { sel, selArrow } = S.current;
      if (e.key === ' ') {
        space.current = true;
        engine.setSpacePan(true);
        canvasRef.current?.classList.add('panning');
        e.preventDefault();
      } else if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && key === 'a') {
        e.preventDefault();
        selectAll();
      } else if (mod && (key === 'c' || key === 'x' || key === 'v')) {
        clipKey(key);
      } else if (mod && key === 'd') {
        e.preventDefault();
        duplicate();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (selArrow) deleteArrow(selArrow);
        else if (sel.size) deleteCards([...sel]);
      } else if (e.key === 'Enter' && sel.size === 1) {
        e.preventDefault();
        startEdit([...sel][0]);
      } else if (!mod && (e.key === '+' || e.key === '=')) engine.zoomBy(1.25);
      else if (!mod && (e.key === '-' || e.key === '_')) engine.zoomBy(0.8);
      else if (!mod && e.key === '0') engine.zoomBy(1 / viewNow().s);
      else if (!mod && e.shiftKey && e.code === 'Digit1') {
        e.preventDefault();
        fitAll();
      }
    };
    const upKey = (e) => {
      if (e.key === ' ') {
        space.current = false;
        engine.setSpacePan(false);
        canvasRef.current?.classList.remove('panning');
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', upKey);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', upKey);
    };
  }, [connecting, lightbox, reader, player, undo, duplicate, deleteArrow, deleteCards, startEdit, engine, fitAll, selectAll, clipKey]);

  const onDragOver = (e) => {
    const types = [...e.dataTransfer.types];
    if (types.includes(CLIP_DRAG_TYPE) || types.includes('Files') || types.includes('text/uri-list') || types.includes('text/html') || types.includes('text/plain')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };
  const onDrop = (e) => {
    e.preventDefault();
    const at = toWorld(e.clientX, e.clientY);
    const dt = e.dataTransfer;
    const clipId = dt.getData(CLIP_DRAG_TYPE);
    if (clipId) return placeClip(clipId, { x: at.x - 40, y: at.y - 30 });
    if (dt.files.length) return addImages(dt.files, at);
    const html = dt.getData('text/html');
    const imgEl = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img');
    const img = imgEl?.getAttribute('src');
    if (img && /^https?:/i.test(img)) {
      // Keep the alt text, and the page link when the image was inside one.
      const href = imgEl.closest('a')?.getAttribute('href');
      return addImageUrl(img, at, { alt: imgEl.getAttribute('alt') || null, source_url: href && /^https?:/i.test(href) ? href : null });
    }
    const uri = (dt.getData('text/uri-list') || '').split('\n').find((l) => l && !l.startsWith('#'));
    const text = uri || dt.getData('text/plain');
    if (!text) return;
    if (isUrl(text) && /\.(jpe?g|png|gif|webp|avif)(\?|$)/i.test(text)) addImageUrl(text.trim(), at);
    else if (isUrl(text)) addLink(text.trim(), at);
    else addText(text, at);
  };

  // ---------- rendering ----------
  const { topCards, kidsOf, allCount } = useMemo(() => {
    const all = Object.values(cards);
    const kidsOf = new Map();
    const topCards = [];
    for (const c of all) {
      if (c.column_id && cards[c.column_id]) {
        if (!kidsOf.has(c.column_id)) kidsOf.set(c.column_id, []);
        kidsOf.get(c.column_id).push(c);
      } else topCards.push(c);
    }
    for (const list of kidsOf.values()) list.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    topCards.sort(bornOrder);
    return { topCards, kidsOf, allCount: all.length };
  }, [cards]);

  const cullKey = cullKeyAt(view, canvasSize, topCards.length, allCount);
  const clipCard = clip?.cardId;
  const clipColumn = cards[clipCard]?.column_id;
  // Its card deleted, or another board opened: stopped, so it doesn't start by itself if the card returns.
  useEffect(() => {
    if (clipCard && !cards[clipCard]) setClip(null);
  }, [clipCard, cards]);
  const area = useMemo(() => {
    if (cullKey === 'all') return null;
    const [tile, i0, j0, i1, j1] = cullKey.split(':').map(Number);
    return { x: i0 * tile, y: j0 * tile, w: (i1 - i0) * tile, h: (j1 - j0) * tile };
  }, [cullKey]);
  const lastNear = useRef(null);
  const near = useMemo(() => {
    if (!area) return null;
    cardIndex.update(topCards, rects.current, kidsOf, files);
    // Its place from the card, only its size as measured: a card that just moved here must show.
    const ids = cardIndex.near(area).filter((id) => intersects(cardIndex.placeOf(cards[id]), area));
    // The same cards as before: the same list, so nothing is drawn again.
    const was = lastNear.current;
    return (lastNear.current = was?.length === ids.length && ids.every((id, i) => id === was[i]) ? was : ids);
  }, [topCards, kidsOf, files, area]);
  const nearNow = useSteppedCards(near, topCards, { scale: view.s, pinching: engine.getState().gesture === 'pinch' }, area, (id) => cardIndex.placeOf(cards[id]));
  // An arrow is drawn between two measured cards. For one that comes near the screen, a card at its end that was
  // never drawn is drawn wherever it is, until it is measured. Both ends can be off the screen.
  const arrowEnds = useMemo(() => {
    if (!near) return '';
    const nearby = new Set(near); // these come in their turn, and their arrows with them
    const topOf = (id) => (cards[cards[id].column_id] ? cards[id].column_id : id);
    const ends = new Set();
    for (const { from_card: a, to_card: b } of Object.values(arrows)) {
      if (!cards[a] || !cards[b] || (rects.current.has(a) && rects.current.has(b))) continue;
      const [ta, tb] = [topOf(a), topOf(b)];
      if (intersects(boundsOf([cardIndex.boxOf(ta), cardIndex.boxOf(tb)]), area)) for (const id of [ta, tb]) if (!nearby.has(id)) ends.add(id);
    }
    return [...ends].join();
  }, [near, area, arrows, cards, rectsVersion]);
  const shown = useMemo(() => {
    // A dragged card is drawn from where it was picked up, also when another device moved it meanwhile.
    const { dragging } = engine.getState();
    const pickedUp = (c) => {
      const from = dragging.get(c.id);
      return from && (from.x !== c.x || from.y !== c.y) ? { ...c, x: from.x, y: from.y } : c;
    };
    if (!nearNow) return dragging.size ? topCards.map(pickedUp) : topCards;
    // Drawn wherever they are. A playing video goes on off screen.
    const always = [...sel, editing, ...dragIds, clipCard, clipColumn].filter((id) => cards[id] && !(cards[id].column_id && cards[cards[id].column_id]));
    const ends = arrowEnds.split(',').filter((id) => cards[id]);
    return [...new Set([...nearNow, ...ends, ...always])].map((id) => pickedUp(cards[id])).sort(bornOrder); // as topCards
  }, [engine, topCards, nearNow, arrowEnds, sel, editing, dragIds, clipCard, clipColumn]);
  useLayoutEffect(() => dragDrawing.current?.paint(), [shown]); // a card that came out of a column has a new element
  // A plain box in its colour for each card that waits its turn, so a fast pan never shows an empty board.
  const waiting = useMemo(() => {
    if (nearNow === near) return null;
    const here = new Set(shown.map((c) => c.id));
    return near.filter((id) => !here.has(id)).map((id) => {
      const c = cards[id];
      const file = files[cardFileId(c)];
      const { tone, faint } = cardTypes.get(c.type);
      const named = c.color && !isHex(c.color) ? ` c-${c.color}` : '';
      return <div key={id} className={`card-wait${named}${faint(c, file) ? ' faint' : ''}`} style={{ ...cardIndex.shapeOf(c), background: tone(c, file) || (isHex(c.color) ? own(c.color) : undefined) }} />;
    });
  }, [nearNow, shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // Far out, images load the 256 px mini instead of the 800 px thumbnail.
  // Swapping every image between thumbnail and mini mid-zoom reloads hundreds at once (measured:
  // switching on the way out doubled the worst zoom frame), so the switch waits for the zoom to settle.
  // Image size by zoom: 800 px thumbnail, 256 px mini below 45%, 96 px micro below 20%.
  const sizeFor = (s) => (s < 0.2 ? 'micro' : s < 0.45 ? 'mini' : 'thumb');
  const lowRes = sizeFor(settledS);
  const lowResNow = sizeFor(view.s); // for cards that appear mid-zoom: right size straight away
  // Very far out on a big board, the board is shown as one picture (see FarSnapshot.jsx).
  const snap = settledS < 0.2 && topCards.length > CULL_AFTER && !drawing;
  const [snapReady, setSnapReady] = useState(false); // painted: the real cards can be hidden now
  // Cards shown live, not in the far-out picture: the ones being dragged, typed in or resized. Selected
  // cards are painted in the picture like the rest (their frame stays live above it), so a covered card
  // stays covered far out too.
  const liveIds = useMemo(() => new Set([...dragIds, editing, ...resizing].filter(Boolean)), [dragIds, editing, resizing]);

  // Watch card sizes. Keyed on which cards are rendered, not their positions, so a drag
  // does not re-subscribe every card on every mouse move.
  const shownKey = useMemo(() => shown.map((c) => c.id).join(',') + '|' + [...kidsOf.values()].flat().map((c) => c.id).join(','), [shown, kidsOf]);
  const watch = useRef(null); // { observer, nodes }
  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      // A card that grows in a column moves the ones below it, so the whole column is looked at. A card alone
      // is only itself: measuring every card each time a few come in was most of our work in a pan far out.
      const nodes = new Set();
      for (const { target } of entries) {
        const top = target.parentElement?.closest('[data-card-id]') || target;
        nodes.add(top);
        for (const el of top.querySelectorAll('[data-card-id]')) nodes.add(el);
      }
      measureSoon(nodes);
    });
    watch.current = { observer, nodes: new Set() };
    return () => observer.disconnect();
  }, [measureSoon]);
  useEffect(() => {
    const { observer, nodes } = watch.current;
    const now = new Set(worldRef.current.querySelectorAll('[data-card-id]'));
    for (const el of nodes) if (!now.has(el)) observer.unobserve(el);
    for (const el of now) if (!nodes.has(el)) observer.observe(el); // tells its size once at the start too
    watch.current.nodes = now;
  }, [shownKey, measureSoon]);

  const cardLayer = useMemo(
    () =>
      shown.map((c) =>
        c.type === 'column' ? (
          <CardView
            key={c.id}
            card={c}
            selected={sel.has(c.id)}
            editing={editing === c.id}
            dragging={dragIds.has(c.id)}
            live={liveIds.has(c.id)}
            actions={actions}
            kids={kidsOf.get(c.id) || []}
            sel={sel}
            editingId={editing}
            files={files}
            dragIds={dragIds}
            dropIndex={hint?.columnId === c.id ? hint.index : null}
            clip={clipColumn === c.id ? clip : null}
            cut={cutIds.has(c.id)}
            cutIds={cutIds}
            lowRes={lowRes}
            lowResNow={lowResNow}
            settledS={settledS}
          />
        ) : (
          <CardView
            key={c.id}
            card={c}
            selected={sel.has(c.id)}
            editing={editing === c.id}
            dragging={dragIds.has(c.id)}
            live={liveIds.has(c.id)}
            cut={cutIds.has(c.id)}
            actions={actions}
            file={files[cardFileId(c)]}
            playing={clipCard === c.id ? clip : null}
            lowRes={lowRes}
            lowResNow={lowResNow}
            settledS={settledS}
            hidden={drawing?.cardId === c.id}
          />
        )
      ),
    [shown, kidsOf, sel, editing, dragIds, cutIds, actions, files, hint, lowRes, lowResNow, settledS, drawing?.cardId, liveIds, clip, clipCard, clipColumn]
  );

  // Outline and handles of the selected cards, above every card (Cards.jsx, SelectionFrame).
  const framed = [...sel].flatMap((id) => {
    const card = cards[id];
    const rect = rects.current.get(id);
    if (!card || !rect || (card.column_id && cards[card.column_id]) || editing === id || dragIds.has(id) || drawing?.cardId === id) return [];
    return [{ id, card, rect }];
  });
  const selFrames = framed.map(({ id, card, rect }) => (
    <SelectionFrame key={id} card={card} file={files[card.data.fileId]} rect={rect} lift={lift?.id === id ? lift.v : undefined} />
  ));

  const arrowLayer = useMemo(() => {
    const items = [];
    for (const a of Object.values(arrows)) {
      const r1 = rects.current.get(a.from_card);
      const r2 = rects.current.get(a.to_card);
      if (!r1 || !r2) continue;
      const p1 = edgePoint(r1, { x: r2.x + r2.w / 2, y: r2.y + r2.h / 2 });
      const p2 = edgePoint(r2, { x: r1.x + r1.w / 2, y: r1.y + r1.h / 2 });
      items.push({ a, p1, p2, st: arrowStyle(a) });
    }
    let temp = null;
    if (tempArrow) {
      const r = rects.current.get(tempArrow.from);
      if (r) temp = { p1: edgePoint(r, tempArrow), p2: tempArrow };
    }
    return (
      <svg className="arrows" width="1" height="1">
        <defs>
          <marker id="zb-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="context-stroke" />
          </marker>
        </defs>
        {items.map(({ a, p1, p2, st }) => (
          <g key={a.id} data-arrow-id={a.id} className={selArrow === a.id ? 'arrow selected' : 'arrow'}>
            <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className="arrow-hit" />
            {selArrow === a.id && <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className="arrow-glow" style={{ strokeWidth: st.width + 8 }} />}
            <line
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              className="arrow-line"
              style={{ stroke: line(a.color) || undefined, strokeWidth: st.width }}
              strokeDasharray={st.dashed ? `${st.width * 4} ${st.width * 3}` : undefined}
              markerEnd={st.end ? 'url(#zb-head)' : undefined}
              markerStart={st.start ? 'url(#zb-head)' : undefined}
            />
            {a.label && (
              <text x={(p1.x + p2.x) / 2} y={(p1.y + p2.y) / 2 - 6} className="arrow-label" textAnchor="middle">
                {a.label}
              </text>
            )}
          </g>
        ))}
        {temp && <line x1={temp.p1.x} y1={temp.p1.y} x2={temp.p2.x} y2={temp.p2.y} className="arrow-line temp" markerEnd="url(#zb-head)" />}
      </svg>
    );
  }, [arrows, rectsVersion, tempArrow, selArrow]); // eslint-disable-line react-hooks/exhaustive-deps

  // Overlays below are placed on screen from `view`, outside the world layer. During a fast pan React
  // doesn't render, so each one that is drawn must also be listed in `followsView` further down, or it
  // stays put while the board moves and jumps when the pan ends.
  const selA = selArrow ? arrows[selArrow] : null;
  let selectedArrow = null;
  // Its actions live in the toolbar, so nothing here is placed from `view`.
  if (selA && rects.current.get(selA.from_card) && rects.current.get(selA.to_card)) selectedArrow = { a: selA, st: arrowStyle(selA) };

  // Cover picker sits under its board card, kept on screen.
  const coverCard = coverFor && cards[coverFor]?.child?.id ? cards[coverFor] : null;
  let coverAt = null;
  if (coverCard) {
    const r = rectOf(coverCard);
    coverAt = {
      x: clamp(r.x * view.s + view.x, 8, Math.max(8, canvasSize.w - 300)),
      y: clamp((r.y + r.h) * view.s + view.y + 8, 8, Math.max(8, canvasSize.h - 420)),
    };
  }

  // Screen box around the selection, for the floating toolbar and the format bar.
  let selBox = null;
  if (sel.size && !dragIds.size && !box) {
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    for (const id of sel) {
      const r = rects.current.get(id);
      if (!r) continue;
      x1 = Math.min(x1, r.x);
      y1 = Math.min(y1, r.y);
      x2 = Math.max(x2, r.x + r.w);
    }
    if (x1 !== Infinity) {
      // Keep the floating bars on screen (they are up to ~240 px wide).
      const cw = canvasRef.current?.clientWidth || 1000;
      selBox = { x: clamp(((x1 + x2) / 2) * view.s + view.x, 124, Math.max(124, cw - 124)), y: Math.max(56, y1 * view.s + view.y) };
    }
  }
  const editingNote = editing && cards[editing]?.type === 'note';
  // A pan step must render when other cards come near the screen, or while something outside the world layer
  // follows the view: the format bar, the cover picker, the drawing layer.
  const followsView = !!(editingNote || coverCard || drawing);
  needsRender.current = (v) => followsView || cullKeyAt(v, canvasSize, topCards.length, allCount) !== cullKey;

  // What the toolbar and the menu can do.
  const app = {
    ...{ notify, undo, selectAll, fitAll, canMove, openCard, startEdit, openDrawing, openInk, openMoveTo, downloadFile, pickColourFrom, deleteCards, duplicate },
    ...{ setColor, setStrip, toggleLabel, arrangeGrid, arrangeByLabel, arrangeTight, evenImages, bringToFront, sendToBack, patchArrow, deleteArrow, copy, pasteAt },
    ...{ editCard: actions.editCard, readInCard: actions.readInCard, editImage: setImgEdit, drawOnPdf: (c) => setReader({ fileId: c.data.fileId, cardId: c.id, draw: true }), openTool: input.onToolDown },
    addTool(kind, at) {
      const c = centerWorld();
      addTool(kind, at || { x: Math.round(c.x - cardTypes.get(kind).width / 2), y: Math.round(c.y - 60) });
    },
    toggleCover: (id, on) => setCoverFor((f) => (f && !on ? null : id)),
    takePhoto: () => cameraInput.current.click(),
    replaceImage(id) {
      replaceFor.current = id;
      replaceInput.current.click();
    },
    // Touch screens: the next tap on a card draws an arrow to it.
    startArrow: TOUCH && ((id) => setConnecting(id)),
    stopArrow: () => setConnecting(null),
    deselect() {
      setSel(EMPTY);
      setSelArrow(null);
    },
  };
  // The parts of the screen besides the board itself. layout.js says where each one goes.
  const parts = {
    toolbar: <Toolbar app={app} cards={cards} files={files} sel={sel} arrow={selectedArrow} hidden={!!drawing || panelHold} moving={moveIds} connecting={!!connecting} />,
    hint: loaded && !topCards.length && !uploads.length && !bigUploads.some((u) => u.board_id === boardId) && (
      <div className="empty-hint">
        {canAdd() ? 'Add a card from the left toolbar, drop images here, or paste a link.' : 'Nothing on this board yet.'}
      </div>
    ),
    selectBox: box && <div className="box-select" style={{ left: box.x1 - canvasRef.current.getBoundingClientRect().left, top: box.y1 - canvasRef.current.getBoundingClientRect().top, width: box.x2 - box.x1, height: box.y2 - box.y1 }} />,
    formatBar: editingNote && selBox && <FormatBar x={selBox.x} y={selBox.y} />,
    coverPicker: coverCard && (
      <div className="cover-anchor" style={{ left: coverAt.x, top: coverAt.y }}>
        <CoverPicker key={coverCard.id} boardId={coverCard.child.id} cover={coverCard.child?.cover} title={coverCard.child?.title} onChange={(cv) => setCover(coverCard.id, cv)} onClose={() => setCoverFor(null)} />
      </div>
    ),
    drawing: drawing && <DrawLayer key={drawing.cardId || 'new'} view={view} canvasRef={canvasRef} initial={drawing.strokes} frame={drawing.frame} onSave={saveDrawing} onCancel={() => setDrawing(null)} />,
    contextMenu: ctx && <ContextMenu x={ctx.x} y={ctx.y} items={menuItems(ctx, { ...app, cards, files, boards: boardList })} onClose={closeMenu} />,
    zoom: <ZoomBar onFit={fitAll} />,
    moveTo: moveIds && (
      <MoveTo
        boards={boardList}
        here={boardId}
        moving={new Set(moveIds.filter((id) => cards[id]?.type === 'board').map((id) => cards[id].data.boardId))}
        count={moveIds.filter((id) => !moveIds.includes(cards[id]?.column_id)).length}
        onMove={(target) => {
          setMoveIds(null);
          moveToBoard(moveIds, target);
        }}
        onClose={() => setMoveIds(null)}
      />
    ),
    imageEditor: imgEdit && cards[imgEdit] && (
      <ImageEditor
        fileId={cards[imgEdit].data.fileId}
        file={files[cards[imgEdit].data.fileId]}
        crop={cards[imgEdit].data.crop}
        rotate={cards[imgEdit].data.rotate}
        onClose={() => setImgEdit(null)}
        onSave={({ crop, rotate }) => {
          const c = cards[imgEdit];
          const back = { crop: c.data.crop ?? null, rotate: c.data.rotate ?? 0 };
          const data = { crop, rotate };
          // A drawing saved the older way is tied to the old crop: move it to the whole picture first.
          if (c.data.ink && c.data.ink.on !== 'picture') {
            back.ink = c.data.ink;
            data.ink = wholePictureInk(c.data, files[c.data.fileId]);
          }
          patchCards([{ id: c.id, data }], () => patchCards([{ id: c.id, data: back }]));
          setImgEdit(null);
        }}
      />
    ),
    ghost: ghost && (
      <div className="tool-ghost" style={{ left: ghost.x, top: ghost.y }}>
        <Icon name={TOOLS.find((t) => t.kind === ghost.kind)?.icon} size={22} />
      </div>
    ),
    saved: savedOpen && (
      <SavedPanel
        clips={clips}
        boardId={boardId}
        initialScope={savedScope}
        boardTitles={Object.fromEntries(boardList.map((b) => [b.id, b.title]))}
        onPlace={(id) => {
          const c = centerWorld();
          placeClip(id, { x: c.x - 120, y: c.y - 80 });
        }}
        onDropAt={(id, cx, cy) => {
          const el = document.elementFromPoint(cx, cy);
          if (!el || !canvasRef.current?.contains(el)) return false;
          const at = toWorld(cx, cy);
          placeClip(id, { x: at.x - 40, y: at.y - 30 });
          return true;
        }}
        onDelete={deleteClip}
        onClose={onCloseSaved}
      />
    ),
    reader: readFile && (
      <Suspense fallback={<div className={isPdf(readFile) ? 'pdf-reader pdf-loading' : 'text-reader text-loading'}>Opening…</div>}>
        {isPdf(readFile) ? (
          <PdfReader
            file={readFile}
            startPage={reader.page}
            card={readCard}
            draw={reader.draw}
            onSaveInk={saveOnCard}
            onClose={() => setReader(null)}
          />
        ) : (
          <TextReader file={readFile} at={reader.at} onClose={closeReader} />
        )}
      </Suspense>
    ),
    player: player && files[player.fileId] && (
      <VideoPlayer
        file={files[player.fileId]}
        start={player}
        onShrink={(at) => {
          setPlayer(null);
          setClip({ cardId: player.cardId, ...at });
        }}
        onClose={() => setPlayer(null)}
      />
    ),
    picture: lightbox && (
      <ImageViewer
        key={lightbox.fileId}
        fileId={lightbox.fileId}
        name={files[lightbox.fileId]?.name}
        card={cards[lightbox.cardId]?.data.fileId === lightbox.fileId ? cards[lightbox.cardId] : null}
        onSaveInk={saveInk}
        onClose={() => setLightbox(null)}
      />
    ),
    toast: toast && <Toast toast={toast} onClose={() => setToast(null)} />,
  };

  return (
    <BoardProvider board={engine}>
      <Host layout={layout} parts={parts}>
        <div className="board-wrap">
          <Slot name="sidebar" />
          <input
            ref={replaceInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              replaceImage(e.target.files);
              e.target.value = '';
            }}
          />
          <Canvas
            board={engine}
            grid={GRID}
            classNames={{ canvas: 'canvas' + (dragIds.size ? ' moving' : '') + (connecting || connected ? ' connecting' : ''), dots: 'dots', world: snap && snapReady ? 'world snap' : 'world' }}
            ref={canvasRef}
            worldRef={worldRef}
            onResize={setCanvasSize}
            onPointerDown={(e) => lightbox || pressConnects(e) || input.onPointerDown(e)}
            onDoubleClick={input.onDoubleClick}
            onContextMenu={(e) => e.preventDefault()}
            onDragOver={onDragOver}
            onDrop={onDrop}
            layers={
              <>
                <FarSnapshot active={snap} scale={settledS} worldRef={worldRef} rects={rects} cards={cards} files={files} skip={liveIds} version={rectsVersion} drawn={shownKey} onDrawn={setSnapReady} />
                {waiting}
                {arrowLayer}
                {cardLayer}
                {selFrames}
                {uploads.map((u) => (
                  <UploadCard
                    key={u.key}
                    u={{ ...u, id: u.key, status: u.error ? 'failed' : 'uploading', message: u.error }}
                    onCancel={() => uploadAborts.current.get(u.key)?.()}
                  />
                ))}
                {bigUploads
                  .filter((u) => u.board_id === boardId)
                  .map((u) => (
                    <UploadCard
                      key={u.id}
                      u={u}
                      onCancel={() => cancelUpload(u.id)}
                      onRemove={() => cancelUpload(u.id)}
                      onFailedTap={() => {
                        if (u.reason === 'space' && retryUpload(u.id)) return;
                        repickFor.current = u.id;
                        repickInput.current.click();
                      }}
                    />
                  ))}
              </>
            }
          >
            {TOUCH && <TouchHandles board={engine} cards={framed.map(({ id, card, rect }) => ({ id, rect, lift: lift?.id === id ? lift.v : undefined, resize: owns(card) && connecting !== id }))} />}
            <Slot name="board" />
            <Slot name="bottom" />
          </Canvas>
          <Slot name="overlays" />

          <input
            ref={cameraInput}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const c = centerWorld();
              addImages(e.target.files, { x: Math.round(c.x - 120), y: Math.round(c.y - 120) });
              e.target.value = '';
            }}
          />
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const at = JSON.parse(e.target.dataset.at || 'null') || centerWorld();
              addImages(e.target.files, at);
              e.target.value = '';
            }}
          />
          {/* A file chosen for a failed upload card: the same file finishes it, another starts over there. */}
          <input
            ref={repickInput}
            type="file"
            hidden
            onChange={(e) => {
              const f = e.target.files[0];
              if (f && repickFor.current) repickUpload(repickFor.current, f).catch(notify);
              e.target.value = '';
            }}
          />
        </div>
      </Host>
    </BoardProvider>
  );
}
