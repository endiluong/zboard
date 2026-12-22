// Everything apps and adapters may use. Nothing else in this package is public.
export { createBoard } from './board.ts';
export { DEFAULT_LIMITS, DEFAULT_TIMINGS } from './config/index.ts';
export type { Limits, Timings } from './config/index.ts';
export type { Undo, UndoStep } from './store/undo.ts';
export type { Board, BoardElement, BoardEvents, BoardOptions, BoardState, Patch, Rect, SelectMode, View } from './types.ts';
