import { inject, provide, type InjectionKey } from 'vue';
import type { Board } from '@scope/board-core';

const KEY: InjectionKey<Board> = Symbol('board');

/** Gives the components inside this one their board. */
export const provideBoard = (board: Board): void => provide(KEY, board);

/** The board itself, for its commands. `own`: for the component that made the board, which can't inject it. */
export function useBoardApi(own?: Board): Board {
  const board = own ?? inject(KEY, null);
  if (!board) throw new Error('No board here: call provideBoard in a component around this one, or pass the board');
  return board;
}
