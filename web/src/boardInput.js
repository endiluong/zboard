// The engine reads mouse, pen and touch (zboard-core), and this file connects that to Board.jsx: what
// is under the pointer, what takes a drop, and what the app does about it.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { followPointers, pointerInput } from 'zboard-core-dom';
import { sortBetween } from './util.js';

// Controls that take their own presses.
const CONTROLS = 'input, textarea, select, button, a, video, .card-reader, [contenteditable="true"], .float-bar, .format-bar, .ctx-menu';
const HANDLES = { resize: 'resize', move: 'move', arrow: 'connect' };

/** What a press is on. idAt: the card an element belongs to. editing: the card that is being typed in. */
export function hitAt(e, { idAt, isMac, editing }) {
  let t = e.target;
  // With Shift or Ctrl a press on a selected card's handle over another card is a press on that card,
  // so it can be added to the selection. Over its own card or empty board the handle keeps the press.
  if (e.button === 0 && (e.shiftKey || e.metaKey || (e.ctrlKey && !isMac)) && t.closest('[data-handle-for]')) {
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => !el.closest('[data-handle-for]'));
    const id = under?.closest('[data-card-id]')?.dataset.cardId;
    if (id && id !== idAt(t)) t = under;
  }
  const id = idAt(t);
  const handle = t.closest('[data-handle]');
  if (handle && id) return { kind: 'handle', id, handle: HANDLES[handle.dataset.handle] };
  if (t.closest(CONTROLS) || t.closest('.tag-chip')) return { kind: 'ui', id };
  const arrow = t.closest('[data-arrow-id]');
  if (arrow) return { kind: 'link', id: arrow.dataset.arrowId };
  if (id) return id === editing ? { kind: 'ui', id } : { kind: 'element', id };
  return { kind: 'empty' };
}

/** What takes the thing that is being dragged. find: Board.jsx's findHint; its answer rides along as `data`. */
export function dropTargetAt(e, carried, { idAt, find, typeOf }) {
  if (carried.kind === 'link') {
    // A handle counts as its own card (it sits in an element with data-handle-for, outside the card), so a click on it is no arrow.
    const id = document.elementsFromPoint(e.clientX, e.clientY).map(idAt).find(Boolean);
    return id ? { kind: 'card', id } : null;
  }
  const tool = carried.kind === 'tool';
  const ids = tool ? new Set() : carried.ids;
  const columnsOk = tool ? carried.type !== 'column' : ![...ids].some((id) => typeOf(id) === 'column'); // no column in a column
  const data = find(e.clientX, e.clientY, ids, { columnsOk });
  if (data?.columnId) return { kind: 'column', id: data.columnId, index: data.index, data };
  return data?.boardId && !tool ? { kind: 'board', id: data.boardId, data } : null;
}

/** An engine patch as the server and Board.jsx call its fields. */
const cardPatch = ({ parent, order, ...rest }) => ({ ...rest, ...(parent !== undefined && { column_id: parent }), ...(order !== undefined && { sort: order }) });
const sameIds = (a, b) => a.size === b.size && [...a].every((id) => b.has(id));

/**
 * Moves the dragged cards on the page, once per frame, without touching `cards`: on a big board that list takes
 * longer to copy and sort than the move itself. It writes the same `left` and `top` as Cards.jsx does, and `cards`
 * gets them on the drop. onDraw(ids): after each time, to measure them, so the arrows follow.
 */
function createDragDrawing({ nodeOf, onDraw }) {
  const nodes = new Map();
  let places = new Map(); // id -> { x, y }
  let frame = 0;
  const find = (id) => {
    if (!nodes.get(id)?.isConnected) nodes.set(id, nodeOf(id));
    return nodes.get(id);
  };
  function write() {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const [id, { x, y }] of places) {
      const node = find(id);
      if (!node || node.classList.contains('in-column')) continue; // not out of its column on the page yet
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
    }
  }
  function draw() {
    if (!places.size) return;
    write();
    onDraw(places.keys());
  }
  return {
    to(next) {
      places = next;
      frame ||= requestAnimationFrame(draw);
    },
    /** At once: after a render, which can put in new elements, and before the browser shows it. */
    draw,
    /** Where they stay. What React has as their place may be the same as before the drag, and then it writes nothing. */
    end(last) {
      places = last;
      write();
      places = new Map();
      nodes.clear();
    },
    stop: () => cancelAnimationFrame(frame),
  };
}

/**
 * Shows in Board.jsx what the engine's gestures do, through its own setters, and answers the handlers
 * for the canvas and the toolbar. `app` is Board.jsx's side of it, new on every render.
 */
export function useBoardInput(engine, app) {
  const latest = useRef(app);
  latest.current = app;
  const drawing = useRef(null);
  drawing.current ??= createDragDrawing({ nodeOf: (id) => latest.current.cardNode(id), onDraw: (ids) => latest.current.measure(ids) });
  const telling = useRef(false); // the engine is being told, so what it answers is no news

  // The selection lives in both. What the app selects goes to the engine once the engine has the cards.
  useLayoutEffect(() => {
    telling.current = true;
    engine.select(app.sel);
    engine.selectLink(app.selArrow);
    telling.current = false;
  }, [engine, app.sel, app.selArrow, app.cards]);

  useEffect(() => {
    const now = () => latest.current;
    let shown = engine.getState();
    let drag = null; // { ids, start, old, at, over, done }: the cards as picked up, for drawing and for putting back; where they are now, and where they were dropped

    const pickUp = (dragging) => {
      const { S } = now();
      drag = { ids: [...dragging.keys()], start: new Map(), old: new Map(), at: new Map(), over: null, done: null };
      const lifted = {};
      for (const [id, { x, y, w, z, parent }] of dragging) {
        const c = S.current.cards[id];
        if (!c) continue;
        drag.old.set(id, c);
        drag.start.set(id, { x, y, w: c.w });
        if (z !== (c.z ?? 0) || parent !== (c.column_id ?? null)) lifted[id] = { ...c, x, y, z, column_id: parent, ...(c.column_id && { w }) };
      }
      now().raise(Math.max(...[...dragging.values()].map((el) => el.z)));
      if (Object.keys(lifted).length) now().setCards((p) => ({ ...p, ...lifted }));
      now().setEditing(null);
    };

    const stopState = engine.subscribe(() => {
      const s = engine.getState();
      const was = shown;
      shown = s;
      const a = now();
      if (s.gesture !== was.gesture) {
        // Lets drags pass over playing videos. Not needed for fingers, which stay with what they came down on.
        a.canvas()?.classList.toggle('gesturing', !!s.gesture && !['hold', 'pinch'].includes(s.gesture) && !(s.gesture === 'pan' && a.pointer.current?.touch));
      }
      if (s.selectedLink !== was.selectedLink && !telling.current) a.setSelArrow(s.selectedLink);
      if (s.marquee !== was.marquee) a.setBox(s.marquee && { x1: s.marquee.x, y1: s.marquee.y, x2: s.marquee.x + s.marquee.w, y2: s.marquee.y + s.marquee.h });
      if (s.linkPreview !== was.linkPreview) a.setTempArrow(s.linkPreview);
      if (s.tool !== was.tool) a.setGhost(s.tool && { kind: s.tool.type, x: s.tool.clientX, y: s.tool.clientY });
      if (s.dropTarget !== was.dropTarget) a.setHint(s.dropTarget?.data ?? null);
      if (s.hold !== was.hold) {
        const el = a.cardNode(s.hold?.id ?? was.hold.id);
        if (el) a.liftCard(el, s.hold && (s.hold.picked ? 'pop' : 'hold'));
        if (s.hold?.picked) {
          navigator.vibrate?.(15);
          a.stopTyping();
        }
      }
      if (s.dragging.size && !drag) pickUp(s.dragging);
      if (s.dragging !== was.dragging) a.setDragIds(new Set(s.dragging.keys()));
    });

    const stopFrames = engine.subscribeFrame(({ drag: moved }) => {
      if (!drag) return;
      const a = now();
      const { ids, start, old } = drag;
      if (moved) {
        const { dx, dy } = moved;
        drag.at = new Map([...start].map(([id, { x, y }]) => [id, { x: Math.round(x + dx), y: Math.round(y + dy) }]));
        drawing.current.to(drag.at);
        const target = engine.getState().dropTarget;
        const over = target?.kind === 'board' ? target.data.el : null;
        if (over === drag.over) return;
        if (drag.over) delete drag.over.dataset.dropInto;
        if (over) over.dataset.dropInto = '';
        drag.over = over;
        const { x, y } = a.pointer.current;
        const { s } = engine.getTransient().view;
        a.shrinkDragged({ ids, start, sx: x - dx * s, sy: y - dy * s }, over && { clientX: x, clientY: y });
        return;
      }
      // Over. The state and the drop have been told already.
      if (drag.over) delete drag.over.dataset.dropInto;
      a.shrinkDragged({ ids, start }, null);
      drawing.current.end(drag.done || old);
      if (!drag.done) {
        // Cancelled: back to where they were. Another device may have moved one meanwhile, and the drag drew over
        // that, so the board is read again.
        a.setCards((p) => {
          const n = { ...p };
          for (const [id, { x, y, z, w, column_id, sort }] of old) if (n[id]) n[id] = { ...n[id], x, y, z, w, column_id, sort };
          return n;
        });
        a.load();
      }
      drag = null;
    });

    const last = new Map(); // where each pointer was last
    const stops = [
      followPointers(engine, (e) => {
        now().pointer.current = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
        if (e.type === 'pointermove') last.set(e.pointerId, pointerInput(e));
        else last.delete(e.pointerId);
      }),
      engine.on('selectionChange', ({ ids }) => telling.current || now().setSel((s) => (sameIds(s, ids) ? s : ids))),
      engine.on('commit', (commit) => {
        if (commit.kind !== 'move' || !drag) return;
        const a = now();
        const { cards, sel } = a.S.current;
        const { start } = drag;
        // A card that goes into a column or a board gets its place from there: until then it stays where it was let go.
        drag.done = new Map(drag.at);
        if (!commit.dropTarget) for (const { id, x, y } of commit.patches) if (drag.done.has(id)) drag.done.set(id, { x, y });
        const has = (p) => cards[p.id]; // deleted by another device meanwhile
        const back = commit.before.filter(has).map(cardPatch);
        const target = commit.dropTarget;
        if (target?.kind === 'board') {
          a.suckInto({ ids: drag.ids }, target.data.el);
          a.moveCards(back.map((p) => ({ board_id: a.boardId, ...p })), target.id, start);
        } else if (target) {
          // In the column they follow each other as they were selected.
          const order = [...sel];
          const ids = back.map((p) => p.id).sort((x, y) => order.indexOf(x) - order.indexOf(y));
          let last = target.data.before;
          const patches = ids.map((id) => ({ id, column_id: target.id, sort: (last = sortBetween(last, target.data.after)) }));
          a.patchCards(patches, () => now().patchCards(back.map((p) => ({ board_id: a.boardId, ...p }))));
        } else a.patchCards(commit.patches.filter(has).map(cardPatch), () => now().patchCards(back));
      }),
      engine.on('connect', ({ from, to }) => now().createArrow(from, to)),
      engine.on('create', ({ type, how, at, dropTarget }) => now().create(type, how, at, dropTarget?.data)),
      engine.on('menu', ({ clientX, clientY, at, ids, how }) => {
        if (how === 'hold') navigator.vibrate?.(15);
        now().openMenu(clientX, clientY, at, ids);
      }),
      engine.on('tap', ({ id }) => now().onTap(id)),
      engine.on('activate', ({ hit, how, target }) => now().onActivate(hit, how, target)),
    ];
    return () => {
      // The board goes in the middle of a gesture (the browser's Back): a dragged card is dropped where it is,
      // and anything else ends without a result. Nothing is drawn any more: the page's elements are gone.
      stopState();
      stopFrames();
      drawing.current.stop();
      const end = engine.getState().gesture === 'drag' ? engine.pointerUp : engine.pointerCancel;
      for (const e of last.values()) end(e);
      stops.forEach((stop) => stop());
    };
  }, [engine]);

  return {
    /** Puts the dragged cards where the pointer has them, after a render. */
    drawDrag: () => drawing.current.draw(),
    onPointerDown(e) {
      const { S, rects, idAt, isMac, space, stopTyping, searchTag } = latest.current;
      if (e.target.closest('.ctx-menu')) return;
      latest.current.pointer.current = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' }; // a tap has no move
      const busy = engine.getState().gesture;
      const hit = hitAt(e, { idAt, isMac, editing: S.current.editing });
      engine.setRects(rects.current, { replace: true }); // for the selection box, and a card that comes out of a column
      engine.pointerDown(pointerInput(e));
      const touch = e.pointerType === 'touch';
      const main = e.button === 0 && !(isMac && e.ctrlKey) && !space.current;
      if (!main || hit.kind === 'handle') {
        if (e.button <= 2) e.preventDefault();
        return;
      }
      if (busy) return; // another finger: whatever is going on, this isn't a press on the board
      const tag = e.target.closest('.tag-chip');
      if (hit.kind === 'ui' && tag && !e.target.closest(CONTROLS)) {
        if (!touch) e.preventDefault(); // keep focus in the search box that is about to open
        searchTag(tag.dataset.tag);
      }
      if (touch || (hit.kind !== 'element' && hit.kind !== 'empty')) return; // a finger does this when it is lifted
      stopTyping();
    },
    onDoubleClick: (e) => engine.doubleClick(pointerInput(e)),
    onToolDown(type, e) {
      if (e.button !== 0) return;
      e.preventDefault();
      engine.startTool(type, pointerInput(e));
    },
  };
}
