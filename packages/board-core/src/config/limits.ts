export interface Limits {
  minScale: number;
  maxScale: number;
  minWidth: number;
}

export const DEFAULT_LIMITS: Readonly<Limits> = Object.freeze({
  /** 10%: a big board fits on the screen. */
  minScale: 0.1,
  /** 400%: pictures show their pixels; more only blurs. */
  maxScale: 4,
  /** World px. A narrower card has no room for its text and handles. */
  minWidth: 120,
});

/** "Fit all". */
export const FIT = Object.freeze({
  /** Screen px kept free on every side: the toolbar and the zoom buttons don't cover a card. */
  pad: 60,
  /** Never closer than 100%: a board with one small card isn't blown up. */
  maxScale: 1,
});

/** The app's limits over the defaults. Throws on numbers that can't work, where they are set. */
export function limitsFrom(own: Partial<Limits> = {}): Limits {
  const given = Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined));
  const limits: Limits = { ...DEFAULT_LIMITS, ...given };
  if (!(limits.minScale > 0 && limits.maxScale >= limits.minScale)) throw new RangeError(`limits: minScale ${limits.minScale} must be above 0 and not above maxScale ${limits.maxScale}`);
  if (!(limits.minWidth > 0)) throw new RangeError(`limits: minWidth ${limits.minWidth} must be above 0`);
  return limits;
}
