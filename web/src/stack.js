// How top-level cards stack. They sit in the DOM oldest first and never move there when z changes:
// moving a node reloads any iframe in it (a playing video would restart on a click). CSS zIndex = z does
// the stacking, and equal z falls back to that DOM order, so the newer card is on top, always the same way.
export const bornOrder = (a, b) => (a.created_at ?? Infinity) - (b.created_at ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// The order the screen shows, bottom first. Everything that compares, hands out or paints by z uses it
// (Board.jsx, and FarSnapshot.jsx, which paints cards itself and can't rely on zIndex).
export const stackOrder = (a, b) => (a.z ?? 0) - (b.z ?? 0) || bornOrder(a, b);
