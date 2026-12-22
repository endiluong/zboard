// Everything apps and adapters may use. Nothing else in this package is public.
export { createBoard } from './board.ts';
export { DEFAULT_LIMITS, DEFAULT_TIMINGS } from './config/index.ts';
export { bornOrder, boundsOf, edgePoint, intersects, packTight, stackOrder, unitsOf } from './math/index.ts';
export { fit, pinch, toWorld, zoomAt } from './viewport/index.ts';
export type { Limits, Timings } from './config/index.ts';
export type { Stackable } from './math/index.ts';
export type { Fingers, FitOptions } from './viewport/index.ts';
export { createSpatialIndex, type SpatialIndex } from './store/spatial.ts';
export type { Undo, UndoStep } from './store/undo.ts';
export type { Board, BoardElement, BoardEvents, BoardOptions, BoardState, Patch, Point, Rect, SelectMode, View } from './types.ts';
