import { given } from './given.ts';

// When things happen: every tuned number of the input code, with its reason. The values are
// zboard's own (web/src/Board.jsx). The touch ones (hold, holdEmpty, doubleTap, swipe) and `settle` are not
// read yet: they come with the touch gestures and the redraw.
export interface Timings {
  hold: number;
  holdEmpty: number;
  doubleTap: number;
  dragStart: number;
  toolStart: number;
  swipe: number;
  menuSlop: number;
  settle: number;
  panStill: number;
}

export const DEFAULT_TIMINGS: Readonly<Timings> = Object.freeze({
  /** ms. Touch: hold a card this long to pick it up. The pick-up animation lasts as long. */
  hold: 280,
  /** ms. Touch: hold empty space for the add menu. Longer than `hold`, since resting a finger is common. */
  holdEmpty: 550,
  /** ms. Touch: two taps on the same card within this are a double tap. */
  doubleTap: 350,
  /** Screen px. Mouse: a press that moves less than this is a click, not a drag. */
  dragStart: 4,
  /** Screen px. The same for a toolbar button: a click there makes a card at once, so it takes a little more. */
  toolStart: 5,
  /** Screen px. Touch: a held finger that moves more than this pans. Fingers shake more than a mouse. */
  swipe: 8,
  /** Screen px. A right press that moves less than this opens the menu instead of panning. */
  menuSlop: 4,
  /** ms without a gesture before the heavy redraw at the new zoom. */
  settle: 350,
  /** ms. A pan that stands still this long counts as over: a wheel never says it is done. */
  panStill: 120,
});

/** The app's timings over the defaults. */
export function timingsFrom(own: Partial<Timings> = {}): Timings {
  const timings: Timings = { ...DEFAULT_TIMINGS, ...given(own) };
  for (const [name, value] of Object.entries(timings)) if (!(value >= 0)) throw new RangeError(`timings: ${name} ${value} must be 0 or more`);
  return timings;
}
