// Which boards the Clipper lists when you save a picture: Home and the boards directly on it, unless a
// board says otherwise (its data.clipper, worked out by listBoards in server/src/db.js). The Clipper's
// search finds every board either way.
import { api } from './api.js';

const byDefault = (b) => b.id === 'root' || b.parent_id === 'root';

// `b` is a board from /api/boards. A choice that matches the default is stored as no choice at all.
export const setInClipper = (b, on) => api('PATCH', `/api/boards/${b.id}`, { data: { clipper: on === byDefault(b) ? null : on } });
export const changedInClipper = (boards) => boards.filter((b) => b.clipper !== byDefault(b));
export const resetInClipper = (b) => setInClipper(b, byDefault(b));
export const defaultInClipper = byDefault;
