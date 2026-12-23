import type { Board, PointerInput } from '@scope/board-core';

const TYPES = ['mouse', 'pen', 'touch'] as const;

export const pointerInput = (e: PointerEvent): PointerInput => ({
  pointerId: e.pointerId,
  pointerType: TYPES.find((t) => t === e.pointerType) ?? 'mouse', // '' when the browser can't tell
  clientX: e.clientX,
  clientY: e.clientY,
  button: e.button,
  shiftKey: e.shiftKey,
  ctrlKey: e.ctrlKey,
  metaKey: e.metaKey,
  altKey: e.altKey,
  time: e.timeStamp,
  target: e.target,
});

/**
 * Tells the board what every pointer does anywhere on the page. The presses are the host's to give, with
 * pointerDown or startTool: it knows which ones are the board's. seen: called first, for every event.
 */
export function followPointers(board: Board, seen?: (e: PointerEvent) => void): () => void {
  const to = (fn: (e: PointerInput) => void) => (e: PointerEvent) => {
    seen?.(e);
    fn(pointerInput(e));
  };
  const listeners = { pointermove: to(board.pointerMove), pointerup: to(board.pointerUp), pointercancel: to(board.pointerCancel) };
  const types = Object.keys(listeners) as (keyof typeof listeners)[];
  for (const type of types) window.addEventListener(type, listeners[type]);
  return () => types.forEach((type) => window.removeEventListener(type, listeners[type]));
}

/** Lets the wheel pan and zoom the board over `el`. Answers the function that stops it. */
export function listenWheel(board: Board, el: HTMLElement): () => void {
  const wheel = (e: WheelEvent) => {
    if (board.wheel(e)) e.preventDefault();
  };
  el.addEventListener('wheel', wheel, { passive: false }); // passive listeners can't keep the page from zooming
  return () => el.removeEventListener('wheel', wheel);
}
