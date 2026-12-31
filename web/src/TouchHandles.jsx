import { useEffect, useLayoutEffect, useRef } from 'react';
import { Icon } from './icons.jsx';

/**
 * Touch screens: the buttons of the selected cards, an Arrow button above the card (finger-sized, keeps the
 * corners clear) and a circle on the bottom-right corner to resize by pulling it. Moving is hold-and-drag on
 * the card itself.
 *
 * They lie over the board instead of in it, so a zoom moves them and never changes their size. In the board
 * they grew and shrank with it, and only got their own size back once the zoom was over.
 *
 * cards: [{ id, rect, arrow, resize, lift }], rect in board px, arrow and resize: whether this card has that button,
 * lift: set while it is held to be moved. The buttons fade then: the card swells and wobbles, they would stay behind.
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
      {cards.map(({ id, arrow, resize, lift }) => (
        <div key={id} data-handle-for={id} data-lift={lift}>
          {arrow && (
            <div className="handle-pill">
              <div className="handle pill-btn pill-arrow" data-handle="arrow" aria-label="Connect with an arrow">
                <Icon name="arrowEnd" size={20} />
              </div>
            </div>
          )}
          {resize && (
            <div className="handle handle-resize-touch" data-handle="resize" aria-label="Resize">
              <Icon name="resize" size={18} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
