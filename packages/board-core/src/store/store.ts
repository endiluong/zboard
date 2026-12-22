import type { BoardEvents, BoardState } from '../types.ts';

export type EventOf<K extends keyof BoardEvents = keyof BoardEvents> = { [T in K]: { type: T; data: BoardEvents[T] } }[K];

/** Holds the state and tells the listeners. Every change to a board goes through update(). */
export function createStore(initial: BoardState) {
  let state = initial;
  let dirty = false;
  let telling = false;
  const events: EventOf[] = [];
  const listeners = new Set<() => void>();
  const handlers = new Map<keyof BoardEvents, Set<(data: never) => void>>();

  // A listener may change the board again. That change waits until everyone heard of this one, so events
  // arrive in the order things happened. A listener that throws doesn't keep the others from hearing.
  function tell() {
    if (telling) return;
    telling = true;
    const errors: unknown[] = [];
    const call = (fn: () => void) => {
      try {
        fn();
      } catch (e) {
        errors.push(e);
      }
    };
    while (dirty || events.length) {
      if (dirty) {
        dirty = false;
        for (const fn of [...listeners]) call(fn);
      } else {
        const event = events.shift()!;
        for (const fn of [...(handlers.get(event.type) ?? [])]) call(() => fn(event.data as never));
      }
    }
    telling = false;
    if (errors.length) throw errors[0];
  }

  return {
    get: () => state,
    /** event: told after the listeners heard of the change. */
    update(change: Partial<BoardState>, event?: EventOf) {
      const next = { ...state, ...change };
      if ((Object.keys(next) as (keyof BoardState)[]).some((k) => next[k] !== state[k])) {
        const before = state;
        state = next;
        dirty = true;
        if (state.selection !== before.selection) events.push({ type: 'selectionChange', data: { ids: state.selection } });
      }
      if (event) events.push(event);
      tell();
    },
    subscribe(fn: () => void) {
      // Wrapped, so the same function given twice is two subscriptions and each stops its own.
      const own = () => fn();
      listeners.add(own);
      return () => void listeners.delete(own);
    },
    on<K extends keyof BoardEvents>(type: K, fn: (data: BoardEvents[K]) => void) {
      const own = (data: BoardEvents[K]) => fn(data);
      const set = handlers.get(type) ?? new Set();
      handlers.set(type, set);
      set.add(own);
      return () => void set.delete(own);
    },
    clear() {
      listeners.clear();
      handlers.clear();
    },
  };
}
