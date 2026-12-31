// How to do things: what each short film shows, and which ones a screen shows the first time it is opened.
// The films are in howto/, one set for a mouse and one for a finger (e2e/howto/record.mjs makes them).
import { useEffect, useSyncExternalStore } from 'react';
import { TOUCH } from './Cards.jsx';
import { DEMO } from './demo.js';
import { canAdd, isMaster } from './role.js';

const everybody = () => true;
// [title, with a mouse, with a finger (if other words are needed)]. can: who can do it.
const ALL = {
  add: { can: canAdd, say: ['Add a card', 'Drag a tool from the left onto the board, or click it. Then type.', 'Tap a tool in the bar at the bottom. Then type.'] },
  move: { can: canAdd, say: ['Move a card', 'Drag it to where you want it.', 'Hold your finger on the card until it lifts, then drag.'] },
  resize: { can: canAdd, say: ['Make it bigger or smaller', 'Click the card, then drag the square at its corner.', 'Tap the card, then drag the grip at its corner.'] },
  arrow: { can: canAdd, say: ['Draw an arrow', 'Click a card, then drag the blue dot at its side onto another card.', 'Tap a card, tap Arrow, then tap the other card.'] },
  around: { can: everybody, say: ['Look around', 'Scroll to move the board. Hold Ctrl and scroll to zoom.', 'Swipe with one finger to move the board. Pinch to zoom.'] },
  arrange: { can: canAdd, say: ['Tidy up several cards', 'Drag a box around the cards, then choose Arrange.', 'Hold your finger on the empty board, choose Select all, then Arrange.'] },
  text: { can: canAdd, say: ['Write in a note', 'Double-click a note to write in it. The bar above it makes text bold, a heading or a list.', 'Double-tap a note to write in it. The bar above it makes text bold, a heading or a list.'] },
  todo: { can: canAdd, say: ['Tick off a to-do', 'Click a box when something is done. Add item makes a new line.', 'Tap a box when something is done. Add item makes a new line.'] },
  colour: { can: canAdd, say: ['Colour a card', 'Click a card, then choose Color.', 'Tap a card, then choose Color.'] },
  label: { can: canAdd, say: ['Label a card', 'Click a card, choose Labels, and type a name. Search finds it by that name.', 'Tap a card, choose Labels, and type a name. Search finds it by that name.'] },
  column: { can: canAdd, say: ['Stack cards in a column', 'Drag cards into a column to keep them in line.', 'Hold a card until it lifts, then drag it into the column.'] },
  line: { can: canAdd, say: ['Change an arrow', 'Click the arrow, then choose its colour, ends or label.', 'Tap the arrow, then choose its colour, ends or label.'] },
  layers: { can: canAdd, say: ['Bring a card to the front', 'Right-click a covered card and choose Bring to front.', 'Tap a covered card, then More, then Bring to front.'] },
  board: { can: canAdd, say: ['Put cards in another board', 'Drop a card on a board to put it inside. Double-click the board to open it.', 'Hold a card, then drop it on a board to put it inside. Double-tap the board to open it.'] },
  cover: { can: canAdd, say: ['Give a board a cover', 'Click a board, then choose Cover: an icon, letters or a picture.', 'Tap a board, then choose Cover: an icon, letters or a picture.'] },
  files: { can: canAdd, say: ['Add pictures and files', 'Drag them from a folder onto the board, or paste them.', 'Tap Image and choose from your photos. Camera takes a new one.'] },
  picture: { can: canAdd, say: ['Draw on a picture', 'Double-click a picture to open it, then press the pencil. The picture itself is not changed.', 'Double-tap a picture to open it, then press the pencil. The picture itself is not changed.'] },
  crop: { can: canAdd, say: ['Crop or turn a picture', 'Drag the corners, or use the arrows to turn it. Reset brings the whole picture back.'] },
  pdf: { can: () => canAdd() && !DEMO, say: ['Draw on a PDF', 'Press the pencil and draw on any page. The PDF itself is not changed.'] },
  draw: { can: canAdd, say: ['Draw on the board', 'Pick a colour and draw. Save turns the drawing into a card.'] },
  search: { can: everybody, say: ['Find anything', 'Press Ctrl+K and type. Click a result to go to it.', 'Tap the magnifying glass and type. Tap a result to go to it.'] },
  saved: { can: isMaster, say: ['Use what you saved', 'Drag something you saved from the web onto the board.', 'Tap + on something you saved to put it on the board.'] },
  undo: { can: canAdd, say: ['Undo a mistake', 'Press Ctrl+Z or Undo. It also brings back what you deleted.', 'Tap Undo in the bar. It also brings back what you deleted.'] },
  history: { can: isMaster, say: ['See what changed', 'History lists every change. Click one for the details.', 'History lists every change. Tap one for the details.'] },
};

// The screens that show something when they are opened for the first time. The rest is only in Help.
const SCREENS = {
  board: ['add', 'move', 'resize', 'arrow', 'around', 'arrange'],
  draw: ['draw'],
  picture: ['picture'],
  pdf: ['pdf'],
  crop: ['crop'],
  saved: ['saved'],
  history: ['history'],
};
export const HELP = [
  ['Start here', SCREENS.board],
  ['Cards', ['text', 'todo', 'colour', 'label', 'column', 'line', 'layers']],
  ['Boards', ['board', 'cover']],
  ['Pictures and drawings', ['files', 'picture', 'crop', 'pdf', 'draw']],
  ['Find and undo', ['search', 'saved', 'undo', 'history']],
];

const films = import.meta.glob('./howto/*/*.webp', { eager: true, query: '?url', import: 'default' });
const film = (id, end) => films[`./howto/${TOUCH ? 'touch' : 'mouse'}/${id}${end}.webp`];
/** What this person can do, of these. */
export const topics = (ids) =>
  ids.filter((id) => ALL[id].can()).map((id) => {
    const [title, mouse, finger = mouse] = ALL[id].say;
    return { id, title, text: TOUCH ? finger : mouse, moving: film(id, ''), still: film(id, '.still') };
  });

// Which screens were shown already, in this browser: a phone and a PC each show their own films once.
const KEY = 'zb:howto';
function seen() {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'all' ? Object.keys(SCREENS) : JSON.parse(v || '[]');
  } catch {
    return Object.keys(SCREENS); // nothing can be kept here: it would come back every time
  }
}
let waiting = []; // open screens that were not shown yet; the first one is on
const listeners = new Set();
function wait(next) {
  waiting = next;
  for (const tell of listeners) tell();
}
const subscribe = (tell) => (listeners.add(tell), () => listeners.delete(tell));
export const useWaiting = () => useSyncExternalStore(subscribe, () => waiting[0]);
export const screenTopics = (screen) => topics(SCREENS[screen]);

export function closed(screen) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...seen(), screen])]));
  } catch {}
  wait(waiting.filter((s) => s !== screen));
}

/** In a screen: shows how it works the first time it is open. on: it is ready, and this person can do something there. */
export function useHowTo(screen, on = true) {
  useEffect(() => {
    if (!on || !window.HTMLDialogElement || seen().includes(screen) || !screenTopics(screen).length) return;
    // A moment later, so that people see first what it is about.
    const timer = setTimeout(() => wait([...waiting.filter((s) => s !== screen), screen]), 500);
    return () => {
      clearTimeout(timer);
      if (waiting.includes(screen)) wait(waiting.filter((s) => s !== screen));
    };
  }, [screen, on]);
}

// A window in front of everything (<dialog>) keeps the keys: the first listener of all, so none of the others hears them.
for (const kind of ['keydown', 'copy', 'cut', 'paste']) {
  window.addEventListener(kind, (e) => document.querySelector('dialog.howto[open]') && e.stopImmediatePropagation(), true);
}
