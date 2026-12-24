import type { Board } from '@scope/board-core';

/**
 * Moves the dragged elements on the page, at most once per frame, without a framework's render. It writes
 * `style.translate` and nothing else does. After the drop the app's render puts them at their new x and y,
 * which must happen before the browser draws again; React and Vue do. Answers the function that stops it.
 */
export function drawDrag(board: Board, nodeOf: (id: string) => HTMLElement | null): () => void {
  let frame = 0;
  const moved = new Set<HTMLElement>();
  function clear() {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const node of moved) node.style.translate = '';
    moved.clear();
  }
  function draw() {
    frame = 0;
    const { drag } = board.getTransient();
    for (const id of drag?.ids ?? []) {
      const node = nodeOf(id);
      if (!node) continue;
      node.style.translate = `${drag!.dx}px ${drag!.dy}px`;
      moved.add(node);
    }
  }
  const off = board.subscribeFrame(({ drag }) => {
    if (drag) frame ||= requestAnimationFrame(draw);
    else clear();
  });
  return () => {
    off();
    clear();
  };
}
