// Who is signed in (from /api/me), so the app can leave out what their password may not do.
// This only keeps the screen tidy: the server refuses it anyway (server/src/access.js and db.js).
let me = { role: 'master', key_id: null, name: 'Master', arrange: true };
export const setMe = (m) => {
  me = { role: m.role || 'master', key_id: m.key_id ?? null, name: m.name || 'Master', arrange: !!m.arrange };
};
export const whoAmI = () => me;
export const isMaster = () => me.role === 'master';
export const canAdd = () => me.role !== 'visitor';
// A card or arrow may be changed by master and by the password that made it.
export const owns = (row) => isMaster() || (me.role === 'assistant' && !!row && row.owner_id === me.key_id);
// Master may let an assistant arrange: change the place and labels of every card, and nothing else of them.
export const mayArrange = (row) => owns(row) || (me.role === 'assistant' && me.arrange && !!row);
const ARRANGE = ['id', 'x', 'y', 'z', 'sort', 'column_id', 'board_id', 'data'];
export const mayPatch = (row, p) => owns(row) || (mayArrange(row) && Object.keys(p).every((k) => ARRANGE.includes(k)) && Object.keys(p.data || {}).every((k) => k === 'labels'));

// What to say when a password may not do something. The server refuses it as well.
export const VIEW_ONLY = 'This password can only look';
export const NOT_YOURS = 'This password can only change what it made';
export const MASTER_ONLY = 'Only the master password can delete';
