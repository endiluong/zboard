// Who is signed in (from /api/me), so the app can leave out what their password may not do.
// This only keeps the screen tidy: the server refuses it anyway (server/src/access.js and db.js).
let me = { role: 'master', key_id: null, name: 'Master' };
export const setMe = (m) => {
  me = { role: m.role || 'master', key_id: m.key_id ?? null, name: m.name || 'Master' };
};
export const whoAmI = () => me;
export const isMaster = () => me.role === 'master';
export const canAdd = () => me.role !== 'visitor';
// A card or arrow may be changed by master and by the password that made it.
export const owns = (row) => isMaster() || (me.role === 'assistant' && !!row && row.owner_id === me.key_id);
