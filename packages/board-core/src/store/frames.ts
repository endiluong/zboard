import type { Transient } from '../types.ts';

/** What changes on every pointer move. It stays out of the state, so nothing renders for it. */
export function createFrames(initial: Transient) {
  let transient = initial;
  const listeners = new Set<(t: Transient) => void>();
  return {
    get: () => transient,
    set(next: Transient) {
      if (next === transient) return;
      transient = next;
      for (const fn of [...listeners]) fn(next);
    },
    subscribe(fn: (t: Transient) => void) {
      const own = (t: Transient) => fn(t);
      listeners.add(own);
      return () => void listeners.delete(own);
    },
    clear: () => listeners.clear(),
  };
}
