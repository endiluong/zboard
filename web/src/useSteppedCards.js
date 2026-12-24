import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { stepIn } from './culling.js';

/**
 * Which of the cards near the screen are drawn now. While the board is panned, the ones that come in take turns
 * (stepIn in culling.js). After a zoom, or when the cards themselves changed, all are drawn at once.
 * near: their ids, null for the whole board; cards: the list of all of them; scale: the zoom.
 */
export function useSteppedCards(near, cards, scale, area, placeOf) {
  const last = useRef({}); // what was on the page last
  const [turn, setTurn] = useState(0);
  const now = useMemo(() => {
    const was = last.current;
    const panned = near && was.now && was.cards === cards && was.scale === scale;
    return panned ? stepIn(near, new Set(was.now), area, placeOf) : near;
  }, [near, cards, scale, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    last.current = { now, cards, scale };
  }, [now, cards, scale]);
  useEffect(() => {
    if (now === near) return;
    const next = requestAnimationFrame(() => setTurn((n) => n + 1));
    return () => cancelAnimationFrame(next);
  }, [now, near]);
  return now;
}
