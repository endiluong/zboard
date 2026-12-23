import type { Board } from '@scope/board-core';
import { followPointers, pointerInput } from './events.ts';
import { drawDrag } from './fast-path/drag.ts';
import { drawResize } from './fast-path/resize.ts';
import { CONTROLS } from './host.ts';
import type { ElementNodes } from './measure/nodes.ts';

/**
 * Everything a pointer does on a canvas goes to the board, and what is dragged or resized moves on the page.
 * The wheel and the view are apart (listenWheel, drawView). The board needs a host, such as pageHost.
 * Answers the function that stops it.
 */
export function connectPage(board: Board, canvas: HTMLElement, nodes: ElementNodes): () => void {
  const down = (e: PointerEvent) => {
    if (e.button > 0) e.preventDefault(); // the middle button would start the browser's own scrolling
    board.pointerDown(pointerInput(e));
  };
  // The browser makes these from the mouse, so they say nothing of a pointer.
  const doubleClick = (e: MouseEvent) => board.doubleClick({ ...pointerInput(e as PointerEvent), pointerType: 'mouse', pointerId: -1 });
  // The right button moves the board, and `menu` says when it is a click. A text field or a link keeps the browser's.
  const noMenu = (e: Event) => {
    if (!(e.target instanceof Element && e.target.closest(CONTROLS))) e.preventDefault();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('dblclick', doubleClick);
  canvas.addEventListener('contextmenu', noMenu);
  const stops = [followPointers(board), drawDrag(board, nodes.get), drawResize(board, { nodeOf: nodes.get })];
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('dblclick', doubleClick);
    canvas.removeEventListener('contextmenu', noMenu);
    stops.forEach((stop) => stop());
  };
}
