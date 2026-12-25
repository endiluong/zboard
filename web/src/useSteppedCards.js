import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { stepIn } from './culling.js';

// Two fingers that move the board never keep exactly the same distance: a zoom smaller than this is still a pan.
const SAME_ZOOM = 0.04;

/**
 * Which of the cards near the screen are drawn now. While the board is panned, the ones that come in take turns
 * (stepIn in culling.js). After a zoom, or when the cards themselves changed, all are drawn at once.
 * near: their ids, null for the whole board; cards: the list of all of them; scale: the zoom; pinching: two fingers
 * are on the board. Each finger's move comes on its own, and between the two the zoom is off by a lot: so it only
 * counts in the next frame, when both have moved.
 */
export function useSteppedCards(near, cards, { scale, pinching }, area, placeOf) {
  // What was on the page last, the zoom when all of it was last drawn at once, and the turn it was drawn in.
  const last = useRef({});
  const [turn, setTurn] = useState({ all: false });
  const fingers = pinching || last.current.pinching; // also in the render that sees them leave
  const zoomed = fingers ? !(Math.abs(Math.log(scale / last.current.scale)) < SAME_ZOOM) : scale !== last.current.scale;
  const all = zoomed && (!pinching || (turn.all && turn !== last.current.turn));
  const now = useMemo(() => {
    const was = last.current;
    const panned = near && was.now && was.cards === cards && !all;
    return panned ? stepIn(near, new Set(was.now), area, placeOf) : near;
  }, [near, cards, all, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    last.current = { now, cards, turn, pinching, scale: all || !pinching ? scale : last.current.scale };
  });
  const undecided = zoomed && !all;
  useEffect(() => {
    if (now === near && !undecided) return;
    const next = requestAnimationFrame(() => setTurn({ all: undecided }));
    return () => cancelAnimationFrame(next);
  }, [now, near, undecided, scale]);
  return now;
}
