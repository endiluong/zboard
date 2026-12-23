import { DEMO } from './demo.js';

// What the toolbar and the board's menu can add.
// extra: on a phone-width bar these sit under "More" so the rest fit without scrolling.
export const TOOLS = [
  { kind: 'note', label: 'Note', icon: 'note' },
  { kind: 'todo', label: 'To-do', icon: 'todo', extra: true },
  { kind: 'link', label: 'Link', icon: 'link', extra: true },
  { kind: 'image', label: 'Image', icon: 'image' },
  ...(DEMO ? [] : [{ kind: 'file', label: 'File', icon: 'file', extra: true }]), // no PDFs or files in the demo
  { kind: 'color', label: 'Color', icon: 'swatch', extra: true },
  { kind: 'board', label: 'Board', icon: 'board' },
  { kind: 'column', label: 'Column', icon: 'column', extra: true },
];
