import { useBoard, useBoardApi } from '@scope/board-react';
import { Icon } from '../icons.jsx';

export default function ZoomBar({ onFit }) {
  const board = useBoardApi();
  const zoom = useBoard((s) => s.view.s);
  return (
    <div className="zoom-ctl">
      <button className="icon-btn" onClick={() => board.zoomBy(0.8)} data-tip="Zoom out (−)" aria-label="Zoom out">
        <Icon name="minus" size={16} />
      </button>
      <button className="zoom-pct" onClick={() => board.zoomBy(1 / zoom)} data-tip="Reset to 100% (0)">
        {Math.round(zoom * 100)}%
      </button>
      <button className="icon-btn" onClick={() => board.zoomBy(1.25)} data-tip="Zoom in (+)" aria-label="Zoom in">
        <Icon name="plus" size={16} />
      </button>
      <span className="zoom-sep" />
      <button className="icon-btn" onClick={onFit} data-tip="Fit to screen (Shift+1)" aria-label="Fit to screen">
        <Icon name="fit" size={16} />
      </button>
    </div>
  );
}
