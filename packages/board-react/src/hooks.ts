import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { Board, BoardEvents, BoardState } from '@scope/board-core';
import { useBoardApi } from './context.ts';

/**
 * A part of the board's state. The component renders again only when that part changes. A selector that makes
 * a new object every time needs isEqual, or it renders on every change of the board.
 */
export function useBoard<T>(selector: (s: BoardState) => T, { isEqual = Object.is, board: own }: { isEqual?: (a: T, b: T) => boolean; board?: Board } = {}): T {
  const board = useBoardApi(own);
  const last = useRef<{ value: T } | null>(null);
  const read = () => {
    const value = selector(board.getState());
    if (!last.current || !isEqual(last.current.value, value)) last.current = { value };
    return last.current.value;
  };
  return useSyncExternalStore(board.subscribe, read, read);
}

/** Calls fn when it happens. It is always the newest fn, so it needs no useCallback. */
export function useBoardEvent<K extends keyof BoardEvents>(type: K, fn: (e: BoardEvents[K]) => void, { board: own }: { board?: Board } = {}): void {
  const board = useBoardApi(own);
  const newest = useRef(fn);
  useLayoutEffect(() => void (newest.current = fn));
  useEffect(() => board.on(type, (e) => newest.current(e)), [board, type]);
}
