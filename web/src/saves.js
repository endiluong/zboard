// What is being saved, for the whole visit: leaving a board doesn't end its saves, and a board that is opened
// again must know of them.
import { onLeave } from './api.js';
import { createSync } from './sync.js';

export const sync = createSync();
onLeave(sync.flush);

/** Card id -> id of the board made with it: known before the card is drawn again. */
export const madeBoards = new Map();
