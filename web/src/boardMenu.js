import { setInClipper } from './clipper.js';
import { DEMO } from './demo.js';
import { pageInks } from './ink.js';
import { isPdf } from './pdf.js';
import { canAdd, isMaster, owns } from './role.js';
import { readable } from './text.js';
import { TOOLS } from './tools.js';
import { COLORS } from './util.js';

// What the board's right-click menu (a long press on a touch screen) offers: for the cards `ids`, or for the
// empty board at `at`. app: what Board.jsx can do.
export function menuItems({ ids, at }, { cards: cs, files, boards, ...app }) {
  if (!ids) {
    return [
      ...(canAdd()
        ? [
            { label: 'Paste', icon: 'paste', shortcut: 'Ctrl+V', onClick: () => app.pasteAt(at) },
            { separator: true },
            ...TOOLS.map((t) => ({ label: t.label, icon: t.icon, onClick: () => app.addTool(t.kind, at) })),
            { separator: true },
          ]
        : []),
      { label: 'Select all', icon: 'select', shortcut: 'Ctrl+A', onClick: app.selectAll },
      { label: 'Fit to screen', icon: 'fit', onClick: app.fitAll },
    ];
  }
  const single = ids.length === 1 ? cs[ids[0]] : null;
  const own = ids.every((id) => owns(cs[id]));
  const movable = app.canMove(ids);
  const many = ids.length > 1 ? ` ${ids.length} cards` : '';
  const child = single?.type === 'board' && !DEMO ? boards.find((b) => b.id === single.data.boardId) : null;
  const opens = single && ['board', 'link', 'image', 'file'].includes(single.type);
  const readFile = single?.type === 'file' && readable(files[single.data.fileId]) && files[single.data.fileId];
  return [
    single && (opens || own) && { label: readFile ? 'Read' : opens ? 'Open' : 'Edit', icon: opens ? 'open' : 'edit', shortcut: opens ? 'Dbl-click' : 'Enter', onClick: () => (opens ? app.openCard(single) : app.startEdit(single.id)) },
    readFile && { label: 'Read here', icon: 'book', onClick: () => app.readInCard(single.id) },
    readFile && { label: 'Download', icon: 'download', onClick: () => app.downloadFile(readFile) },
    own && readFile && isPdf(readFile) && { label: pageInks(single.data).length ? 'Edit drawings on PDF' : 'Draw on PDF', icon: 'draw', onClick: () => app.drawOnPdf(single) },
    single && own && opens && single.type !== 'image' && single.type !== 'file' && { label: single.type === 'board' ? 'Rename' : 'Edit link', icon: 'edit', shortcut: 'Enter', onClick: () => app.startEdit(single.id) },
    own && single?.type === 'board' && { label: 'Change cover', icon: 'palette', onClick: () => app.toggleCover(single.id, true) },
    isMaster() && child && { label: child.clipper ? 'Hide from Clipper list' : 'Show in Clipper list', icon: 'inbox', onClick: () => setInClipper(child, !child.clipper).catch(app.notify) },
    own && single?.type === 'drawing' && { label: 'Edit drawing', icon: 'draw', shortcut: 'Dbl-click', onClick: () => app.openDrawing(single) },
    own && single?.type === 'image' && !single.column_id && { label: single.data.ink ? 'Edit drawing on image' : 'Draw on image', icon: 'draw', onClick: () => app.openInk(single) },
    single && (opens || own) && { separator: true },
    { label: 'Copy' + many, icon: 'copy', shortcut: 'Ctrl+C', onClick: () => app.copy(ids) },
    own && { label: 'Cut' + many, icon: 'cut', shortcut: 'Ctrl+X', onClick: () => app.copy(ids, true) },
    canAdd() && { label: 'Paste', icon: 'paste', shortcut: 'Ctrl+V', onClick: () => app.pasteAt(at) },
    canAdd() && { label: 'Duplicate', icon: 'duplicate', shortcut: 'Ctrl+D', onClick: () => app.duplicate(ids) },
    own && { separator: true },
    movable && { label: 'Move to board', icon: 'moveTo', onClick: () => app.openMoveTo(ids) },
    own && { label: 'Colour', icon: 'palette', submenu: COLORS.map((c) => ({ label: c.label, swatch: c.id, onClick: () => app.setColor(c.id, ids) })) },
    own && { label: 'Bring to front', icon: 'front', onClick: () => app.bringToFront(ids) },
    own && { label: 'Send to back', icon: 'back', onClick: () => app.sendToBack(ids) },
    isMaster() && { separator: true },
    isMaster() && { label: 'Delete' + many, icon: 'trash', shortcut: 'Del', danger: true, onClick: () => app.deleteCards(ids) },
  ].filter(Boolean);
}
