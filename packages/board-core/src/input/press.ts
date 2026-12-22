// Reads a press: which button it counts as, what it selects and which elements it takes hold of.
import type { Press } from '../gestures/gesture.ts';
import { selected } from '../store/collections.ts';
import type { BoardOptions, BoardState, Hit, PointerInput } from '../types.ts';

const NOTHING: ReadonlySet<string> = new Set();

/** null: a button the board does nothing with. */
export function buttonOf(e: PointerInput, space: boolean, platform: BoardOptions['platform']): Press['button'] | null {
  if (e.button === 2 || (platform === 'mac' && e.button === 0 && e.ctrlKey)) return 'menu';
  if (e.button === 1 || (space && e.button === 0)) return 'pan';
  return e.button === 0 ? 'main' : null;
}

/** What is selected once the main button went down there. A handle and the host's own controls change nothing. */
export function selectionAt(e: PointerInput, hit: Hit, { selection, selectedLink, elements }: BoardState): Pick<BoardState, 'selection' | 'selectedLink'> {
  const none = selection.size ? NOTHING : selection;
  switch (hit.kind) {
    case 'link':
      return { selection: none, selectedLink: hit.id };
    case 'empty':
      return { selection: e.shiftKey ? selection : none, selectedLink: null };
    case 'element': {
      const toggles = e.shiftKey || e.ctrlKey || e.metaKey;
      // One of several selected stays with them: this press may be the start of dragging all of them.
      const next = toggles ? selected(selection, [hit.id], 'toggle', elements) : selection.has(hit.id) ? selection : selected(selection, [hit.id], 'replace', elements);
      return { selection: next, selectedLink: null };
    }
    default:
      return { selection, selectedLink };
  }
}

/** Asked after selecting: an element that this press took out of the selection isn't held. */
export function heldAt(hit: Hit, { selection, elements }: BoardState): readonly string[] {
  const holds = hit.kind === 'element' || (hit.kind === 'handle' && hit.handle === 'move');
  if (!holds || !elements.has(hit.id)) return [];
  if (selection.has(hit.id)) return [...selection];
  return hit.kind === 'handle' ? [hit.id] : [];
}
