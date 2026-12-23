// Everything apps and adapters may use. Nothing else in this package is public.
export { createBoard } from './board.ts';
export { DEFAULT_LIMITS, DEFAULT_TIMINGS } from './config/index.ts';
export { checkLayout, type Layout } from './layout.ts';
export { bornOrder, boundsOf, dragSet, edgePoint, intersects, packTight, resizeRects, stackOrder, unitsOf } from './math/index.ts';
export { fit, pinch, toWorld, zoomAt } from './viewport/index.ts';
export type { Limits, Timings } from './config/index.ts';
export type { Stackable } from './math/index.ts';
export type { Fingers, FitOptions } from './viewport/index.ts';
export { createSpatialIndex, type SpatialIndex } from './store/spatial.ts';
export type { Undo, UndoStep } from './store/undo.ts';
export type {
  Board,
  BoardElement,
  BoardEvents,
  BoardHost,
  BoardOptions,
  BoardPolicy,
  BoardState,
  Carried,
  DropTarget,
  Hit,
  Patch,
  Point,
  PointerInput,
  Rect,
  SelectMode,
  Transient,
  View,
  WheelInput,
} from './types.ts';
