import { useEffect, useLayoutEffect, useRef } from 'react';

const SMALLEST = 40; // px on the screen: on a narrower card the grip would leave no place to press the card itself

/**
 * Touch screens: a grip on the bottom-right corner of the selected cards, to resize by pulling it. Moving is
 * hold-and-drag on the card itself, and an arrow starts in the bar with the card's actions (parts/Toolbar.jsx).
 *
 * The grips lie over the board instead of in it, so a zoom moves them and never changes their size. In the board
 * they grew and shrank with it, and only got their own size back once the zoom was over.
 *
 * cards: [{ id, rect, resize, lift }], rect in board px, resize: whether this card can be resized, lift: set while
 * it is held to be moved. The grip fades then: the card swells and wobbles, it would stay behind.
 */
export function TouchHandles({ board, cards }) {
  const layer = useRef(null);
  const paint = useRef(null);
  paint.current = () => {
    const { x, y, s } = board.getTransient().view;
    cards.forEach(({ rect }, i) => {
      const { style } = layer.current.children[i];
      style.transform = `translate(${x + rect.x * s}px, ${y + rect.y * s}px)`;
      style.width = `${rect.w * s}px`;
      style.height = `${rect.h * s}px`;
      layer.current.children[i].hidden = rect.w * s < SMALLEST;
    });
  };
  // With the board, which moves the same way: after a render, and once per frame for a pan, which has none.
  useLayoutEffect(() => paint.current());
  useEffect(() => {
    let frame = 0;
    let painted = null;
    const off = board.subscribeFrame(({ view }) => {
      if (view === painted) return;
      painted = view;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        paint.current();
      });
    });
    return () => {
      off();
      cancelAnimationFrame(frame);
    };
  }, [board]);

  return (
    <div className="touch-handles" ref={layer}>
      {cards.map(({ id, resize, lift }) => (
        <div key={id} data-handle-for={id} data-lift={lift}>
          {resize && <div className="handle handle-resize-touch" data-handle="resize" aria-label="Resize" />}
        </div>
      ))}
    </div>
  );
}
