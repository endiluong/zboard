import { createContext, createElement, useContext, type ReactNode } from 'react';
import type { Board } from '@scope/board-core';

const BoardContext = createContext<Board | null>(null);

/** Gives the components inside it their board. */
export const BoardProvider = ({ board, children }: { board: Board; children?: ReactNode }) => createElement(BoardContext.Provider, { value: board }, children);

/** The board itself, for its commands. `own`: for the component that made the board, which is outside its provider. */
export function useBoardApi(own?: Board): Board {
  const board = useContext(BoardContext);
  if (own) return own;
  if (!board) throw new Error('No board here: put the component inside a <BoardProvider>, or pass the board');
  return board;
}
