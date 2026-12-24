import { Icon } from '../icons.jsx';

const fmt = (cmd, arg) => (e) => {
  e.preventDefault();
  if (cmd === 'heading') {
    const cur = String(document.queryCommandValue('formatBlock') || '').toLowerCase();
    document.execCommand('formatBlock', false, cur === 'h3' ? 'div' : 'h3');
  } else document.execCommand(cmd, false, arg);
};

// Above the note that is being typed in. It never takes the cursor from it.
export default function FormatBar({ x, y }) {
  return (
    <div className="format-bar" style={{ left: x, top: y }} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
      <button onMouseDown={fmt('bold')} data-tip="Bold (Ctrl+B)" aria-label="Bold">
        <Icon name="bold" size={16} />
      </button>
      <button onMouseDown={fmt('italic')} data-tip="Italic (Ctrl+I)" aria-label="Italic">
        <Icon name="italic" size={16} />
      </button>
      <button onMouseDown={fmt('underline')} data-tip="Underline (Ctrl+U)" aria-label="Underline">
        <Icon name="underline" size={16} />
      </button>
      <button onMouseDown={fmt('strikeThrough')} data-tip="Strikethrough" aria-label="Strikethrough">
        <Icon name="strike" size={16} />
      </button>
      <button onMouseDown={fmt('heading')} data-tip="Heading" aria-label="Heading">
        <Icon name="heading" size={16} />
      </button>
      <button onMouseDown={fmt('insertUnorderedList')} data-tip="Bullets" aria-label="Bullets">
        <Icon name="list" size={16} />
      </button>
    </div>
  );
}
