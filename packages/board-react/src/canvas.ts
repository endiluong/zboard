import { createElement as h, forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import type { Board } from '@scope/board-core';
import { connectPage, dotsLayer, drawView, elementNodes, listenWheel, redrawSharp } from '@scope/board-dom';
import { useBoardApi } from './context.ts';
import { Elements, type RenderElement } from './elements.ts';
import { useBoard } from './hooks.ts';

type Size = { w: number; h: number };

export interface CanvasProps extends Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'onResize'> {
  /** For the component that made the board, which is outside its provider. */
  board?: Board;
  /** The looks are the app's. The canvas must be positioned and clip; the dots and the world must be positioned
   *  at its top left with `transform-origin: 0 0`. */
  classNames?: { canvas?: string; dots?: string; world?: string; element?: string };
  /** World px between two dots. 0: no dots. The dots' CSS draws one per tile, `--dot-r` big. */
  grid?: number;
  /**
   * Draws what is in one element; Canvas then puts every element in its place, hears the pointers and moves what
   * they drag. Not the ones inside another element: those are drawn by it. Keep the function the same between
   * renders (outside the component, or useCallback), or every element renders each time. Without it the app
   * draws its elements in `layers` and connects the pointers itself.
   */
  renderElement?: RenderElement;
  /** What moves and zooms with the board, above the elements. */
  layers?: ReactNode;
  /** What stays where it is on the screen, above the board. */
  children?: ReactNode;
  worldRef?: Ref<HTMLDivElement>;
  onResize?(size: Size): void;
}

const DOT_PX = 1.2;
/** How big the canvas counts as until it is measured. */
export const FIRST_SIZE: Size = { w: 1200, h: 800 };

/** The board on the page: it shows the view, listens to the wheel, and keeps the world sharp after a zoom. */
export const Canvas = forwardRef<HTMLDivElement, CanvasProps>(function Canvas({ board: own, classNames = {}, grid = 24, renderElement, layers, children, worldRef, onResize, ...rest }, ref) {
  const board = useBoardApi(own);
  const canvas = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const dots = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => canvas.current!, []);
  useImperativeHandle(worldRef, () => world.current!, []);
  const [size, setSize] = useState(FIRST_SIZE);
  const newest = useRef(onResize);
  useLayoutEffect(() => void (newest.current = onResize));

  useBoard((s) => s.view, { board });
  const { view } = board.getTransient(); // not the state's: a render in the middle of a pan must see where the board is now
  const painter = useRef<ReturnType<typeof drawView> | null>(null);
  useLayoutEffect(() => {
    painter.current = drawView(board, { world: () => world.current, dots: () => dots.current, grid: grid || undefined });
    return painter.current.stop;
  }, [board, grid]);
  useLayoutEffect(() => painter.current?.paint()); // after every render, before the browser draws it

  const nodes = useMemo(() => elementNodes(board, () => world.current), [board]);
  const draws = !!renderElement;
  useEffect(() => (draws ? connectPage(board, canvas.current!, nodes) : undefined), [board, nodes, draws]);
  useEffect(() => listenWheel(board, canvas.current!), [board]);
  useEffect(() => redrawSharp(board, () => world.current), [board]);
  useEffect(() => {
    const el = canvas.current!;
    const seen = new ResizeObserver(() => {
      const now = { w: el.clientWidth, h: el.clientHeight };
      setSize(now);
      newest.current?.(now);
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const layer = grid ? dotsLayer(view, size, grid) : null;
  return h(
    'div',
    { ...rest, className: classNames.canvas, ref: canvas },
    layer && h('div', { className: classNames.dots, ref: dots, style: { width: layer.width, height: layer.height, backgroundSize: `${grid}px ${grid}px`, ['--dot-r' as string]: `${DOT_PX * layer.dot}px` } }),
    h('div', { className: classNames.world, ref: world }, renderElement && h(Elements, { board, nodes, renderElement, className: classNames.element }), layers),
    children
  );
});
