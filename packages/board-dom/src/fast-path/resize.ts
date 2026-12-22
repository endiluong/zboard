import type { Board } from '@scope/board-core';

export interface DrawResizeOptions {
  /** The node of an element, or null when it isn't drawn: then it gets its width when it is. */
  nodeOf(id: string): HTMLElement | null;
  /** The width to show, for an app that shows some elements wider than they are. */
  shownWidth?(id: string, w: number): number;
  /** After the widths were written: the time to measure those elements, once. */
  onDraw?(ids: ReadonlySet<string>): void;
}

/**
 * Draws the widths being pulled straight into the page, once per frame however many moves come in, without
 * a framework's render. The app's own render must set the same `style.width` once it has the commit.
 * Answers the function that stops it.
 */
export function drawResize(board: Board, { nodeOf, shownWidth = (_, w) => w, onDraw }: DrawResizeOptions): () => void {
  let frame = 0;
  const pulled = new Set<string>();

  function write(widths: Iterable<[string, number]>) {
    for (const [id, w] of widths) {
      const node = nodeOf(id);
      if (node) node.style.width = `${shownWidth(id, w)}px`;
    }
    onDraw?.(new Set(pulled));
  }
  function draw() {
    frame = 0;
    const sizes = board.getTransient().resize?.sizes;
    if (sizes) write([...sizes].map(([id, { w }]) => [id, w]));
  }

  const off = board.subscribeFrame(({ resize }) => {
    if (resize) {
      for (const id of resize.sizes.keys()) pulled.add(id);
      frame ||= requestAnimationFrame(draw);
      return;
    }
    cancelAnimationFrame(frame);
    frame = 0;
    if (!pulled.size) return;
    // Over: the width they have now, which is the new one, or the old one after a cancel.
    const { elements } = board.getState();
    write([...pulled].flatMap((id): [string, number][] => (elements.has(id) ? [[id, elements.get(id)!.w]] : [])));
    pulled.clear();
  });
  return () => {
    off();
    cancelAnimationFrame(frame);
  };
}
