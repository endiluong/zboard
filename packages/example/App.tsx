import { useRef, useState } from 'react';
import { createBoard } from '@scope/board-core';
import { pageHost } from '@scope/board-dom';
import { BoardProvider, Canvas, useBoard, useBoardApi, useBoardEvent, type RenderElement } from '@scope/board-react';
import './board.css';

// The board knows where things are. What is in them stays yours, by id.
const texts: Record<string, string> = { a: 'Drag me', b: 'Pull my right side', c: 'Drag over the empty board to select' };
const notes = Object.keys(texts).map((id, i) => ({ id, type: 'note', x: 40 + 280 * i, y: 60, w: 240, h: null, z: i, parent: null, order: null }));

const renderNote: RenderElement = ({ id }, { selected }) => (
  <>
    {texts[id]}
    {selected && <i data-handle="resize" />}
  </>
);

function Bar() {
  const board = useBoardApi();
  const zoom = useBoard((s) => s.view.s);
  const marquee = useBoard((s) => s.marquee);
  // A finished drag or resize. Save `patches` to your server here.
  useBoardEvent('commit', ({ before }) => board.undo.push(() => board.applyPatches(before)));
  return (
    <>
      {marquee && <div className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
      <div className="bar">
        <button onClick={() => board.zoomBy(1 / zoom)}>{Math.round(zoom * 100)}%</button>
        <button onClick={() => board.fit()}>Fit</button>
        <button onClick={() => board.undo.undo()}>Undo</button>
      </div>
    </>
  );
}

export default function App() {
  const canvas = useRef<HTMLDivElement>(null);
  const [board] = useState(() => createBoard({ host: pageHost(() => canvas.current), elements: notes }));
  return (
    <BoardProvider board={board}>
      <Canvas ref={canvas} classNames={{ canvas: 'canvas', dots: 'dots', world: 'world', element: 'note' }} renderElement={renderNote}>
        <Bar />
      </Canvas>
    </BoardProvider>
  );
}
