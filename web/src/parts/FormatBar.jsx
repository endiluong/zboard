import { Icon } from '../icons.jsx';

const isHeading = () => String(document.queryCommandValue('formatBlock') || '').toLowerCase() === 'h3';
const isList = () => document.queryCommandState('insertUnorderedList');

// A place in the note as a count of characters, because the text's own nodes are often made anew.
// start: at the start of a piece of text, not at the end of the one before (they are the same count).
const textNodes = (root) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (walker.currentNode.length) nodes.push(walker.currentNode);
  return nodes;
};
function placeOf(root, node, offset) {
  let count = 0;
  for (const n of textNodes(root)) {
    if (n === node) return { count: count + offset, start: offset === 0 };
    count += n.length;
  }
  return null; // on an empty line: there is no text to count to
}
function findPlace(root, { count, start }) {
  for (const n of textNodes(root)) {
    if (start ? count < n.length : count <= n.length) return [n, count];
    count -= n.length;
  }
  return null;
}

// Chrome moves the cursor to the start of the line, or drops the selection, when it changes a line's kind.
function keepSelection(change) {
  const s = window.getSelection();
  const root = s.anchorNode?.parentElement?.closest('[contenteditable="true"]');
  const from = root && placeOf(root, s.anchorNode, s.anchorOffset);
  const to = root && placeOf(root, s.focusNode, s.focusOffset);
  change();
  const a = from && findPlace(root, from);
  const b = to && findPlace(root, to);
  if (a && b) s.setBaseAndExtent(...a, ...b);
}

const fmt = (cmd) => () => document.execCommand(cmd);
// A line is a heading or a bullet, never one inside the other: neither button could take that back.
const heading = () =>
  keepSelection(() => {
    if (isList()) document.execCommand('insertUnorderedList');
    document.execCommand('formatBlock', false, isHeading() ? 'div' : 'h3');
  });
const bullets = () =>
  keepSelection(() => {
    if (isHeading()) document.execCommand('formatBlock', false, 'div');
    document.execCommand('insertUnorderedList');
  });

// Above the note that is being typed in. It never takes the cursor from it: that is what stopping mousedown does.
// Don't stop pointerdown as well: the browser then sends no mousedown at all, and a press would take the cursor.
export default function FormatBar({ x, y }) {
  return (
    <div className="format-bar" style={{ left: x, top: y }} onMouseDown={(e) => e.preventDefault()}>
      <button onClick={fmt('bold')} data-tip="Bold (Ctrl+B)" aria-label="Bold">
        <Icon name="bold" size={16} />
      </button>
      <button onClick={fmt('italic')} data-tip="Italic (Ctrl+I)" aria-label="Italic">
        <Icon name="italic" size={16} />
      </button>
      <button onClick={fmt('underline')} data-tip="Underline (Ctrl+U)" aria-label="Underline">
        <Icon name="underline" size={16} />
      </button>
      <button onClick={fmt('strikeThrough')} data-tip="Strikethrough" aria-label="Strikethrough">
        <Icon name="strike" size={16} />
      </button>
      <button onClick={heading} data-tip="Heading" aria-label="Heading">
        <Icon name="heading" size={16} />
      </button>
      <button onClick={bullets} data-tip="Bullets" aria-label="Bullets">
        <Icon name="list" size={16} />
      </button>
    </div>
  );
}
