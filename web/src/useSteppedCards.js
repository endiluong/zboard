import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FEWEST, jumped, stepIn } from './culling.js';

// Two fingers that move the board never keep exactly the same distance: a zoom smaller than this is still a pan.
const SAME_ZOOM = 0.04;

/**
 * Which of the cards near the screen are drawn now. While the board is panned, the ones that come in take turns
 * (stepIn in culling.js). After a zoom or a jump, or when the cards themselves changed, all are drawn at once.
 * near: their ids, null for the whole board; cards: the list of all of them; scale: the zoom; pinching: two fingers
 * are on the board. Each finger's move comes on its own, and between the two the zoom is off by a lot: so it only
 * counts when it is still so two frames later.
 */
export function useSteppedCards(near, cards, { scale, pinching }, area, placeOf) {
  // What was on the page last, the zoom when all of it was last drawn at once, and the turn it was drawn in.
  const last = useRef({});
  const [turn, setTurn] = useState({ zoomed: 0 }); // zoomed: for how many frames in a row, with two fingers
  const fingers = pinching || last.current.pinching; // also in the render that sees them leave
  const zoomed = fingers ? !(Math.abs(Math.log(scale / last.current.scale)) < SAME_ZOOM) : scale !== last.current.scale;
  const all = zoomed && (!pinching || (turn.zoomed > 1 && turn !== last.current.turn));
  const now = useMemo(() => {
    const was = last.current;
    const panned = near && was.now && was.cards === cards && !all;
    // Not by what was drawn: in a hard swipe the few that were drawn can all be gone while many still wait.
    if (!panned || (near !== was.near && jumped(near, was.near))) return near;
    // Cards come in once a frame, in its turn. A render in between (there can be more in one frame: each wheel step
    // and each finger's move) adds none, or a few when none are waiting.
    const may = turn !== was.turn ? undefined : was.waiting ? 0 : FEWEST;
    return stepIn(near, new Set(was.now), area, placeOf, may);
  }, [near, cards, all, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    last.current = { near, now, waiting: now !== near, cards, turn, pinching, scale: all || !pinching ? scale : last.current.scale };
  });
  const undecided = zoomed && !all;
  useEffect(() => {
    if (now === near && !undecided && !turn.zoomed) return;
    const next = requestAnimationFrame(() => setTurn((t) => ({ zoomed: undecided ? t.zoomed + 1 : 0 })));
    return () => cancelAnimationFrame(next);
  }, [now, near, undecided, scale, turn]);
  return now;
}
