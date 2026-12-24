import { onScopeDispose, shallowRef, type ShallowRef } from 'vue';
import type { Board, BoardEvents, BoardState } from '@scope/board-core';
import { useBoardApi } from './context.ts';

/**
 * A part of the board's state, as a ref that follows it. Whoever reads it updates only when that part changes.
 * A selector that makes a new object every time needs isEqual, or it updates on every change of the board.
 */
export function useBoard<T>(selector: (s: BoardState) => T, { isEqual = Object.is, board: own }: { isEqual?: (a: T, b: T) => boolean; board?: Board } = {}): Readonly<ShallowRef<T>> {
  const board = useBoardApi(own);
  const part = shallowRef(selector(board.getState()));
  const stop = board.subscribe(() => {
    const now = selector(board.getState());
    if (!isEqual(part.value, now)) part.value = now;
  });
  onScopeDispose(stop);
  return part;
}

/** Calls fn when it happens, as long as the component is there. */
export function useBoardEvent<K extends keyof BoardEvents>(type: K, fn: (e: BoardEvents[K]) => void, { board: own }: { board?: Board } = {}): void {
  onScopeDispose(useBoardApi(own).on(type, fn));
}
