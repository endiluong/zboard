// Who may do what. Master signs in with the password from .env; the other passwords ("keys", made on the
// /keys page) carry a role. Anything not listed here is refused for them, so a new route starts out
// master-only. What a key may change on a board (only what it made, and with `arrange` also the place and
// labels of other cards) is checked in db.js.
import crypto from 'node:crypto';
import { HttpError, newId } from './db.js';
import { hashPassword, MAX_PASSWORD, MIN_PASSWORD, same, verifyPassword } from './password.js';

const MAX_KEYS = 10; // a sign-in may have to try every one of them
const MAX_WAITING = 20;
export const KEY_ROLES = ['assistant', 'visitor'];

const VISITOR = [
  ['GET', /^\/(me|token|boards|search|tags|labels|events)$/],
  ['GET', /^\/boards\/[^/]+$/],
  ['GET', /^\/files\/[^/]+\/(info|render)$/],
  ['GET', /^\/cards\/[^/]+\/render$/],
  ['POST', /^\/logout$/],
];
const ASSISTANT = [
  ...VISITOR,
  ['POST', /^\/boards\/[^/]+\/(cards|arrows)$/],
  ['PATCH', /^\/cards$/], // only its own, or arranging (db.js); the next two only its own
  ['PATCH', /^\/boards\/[^/]+$/],
  ['PATCH', /^\/arrows\/[^/]+$/],
  ['POST', /^\/upload$/],
  ['GET', /^\/uploads(\/[^/]+)?$/], // only its own (uploads.js), like the next three
  ['POST', /^\/uploads(\/[^/]+\/finish)?$/],
  ['PUT', /^\/uploads\/[^/]+\/pieces\/[^/]+$/],
  ['DELETE', /^\/uploads\/[^/]+$/],
  ['POST', /^\/files\/[^/]+\/preview$/], // only a file's first preview (index.js)
];
const RULES = new Map([
  ['visitor', VISITOR],
  ['assistant', ASSISTANT],
]);

// path: without the /api in front.
export function allows(role, method, path) {
  if (role === 'master') return true;
  const m = method === 'HEAD' ? 'GET' : method; // Express answers HEAD with the GET handler
  return (RULES.get(role) ?? []).some(([rm, re]) => rm === m && re.test(path));
}

// master: { password } or { hash } (from .env).
export function createAccess({ getStore, sessionSecret, master, masterToken }) {
  const mac = (...parts) => crypto.createHmac('sha256', sessionSecret).update(JSON.stringify(parts)).digest('base64url');
  const MASTER = { role: 'master', id: null, name: 'Master', arrange: true };
  const isMaster = (password) => (master.hash ? verifyPassword(password, master.hash) : same(password, master.password));

  // Kept in meta as JSON. A restore can leave '' there.
  const load = () => JSON.parse(getStore().getMeta('access_keys') || '[]');
  const save = (keys) => getStore().setMeta('access_keys', JSON.stringify(keys));
  // Master's option for an assistant: it may move and label cards it didn't make.
  const mayArrange = (k) => k.role === 'assistant' && k.arrange === true;
  const person = (k) => ({ role: k.role, id: k.id, name: k.name, arrange: mayArrange(k) });
  const lastUsed = new Map(); // since the server started
  const view = (k) => ({ id: k.id, name: k.name, role: k.role, arrange: mayArrange(k), created_at: k.created_at, last_used_at: lastUsed.get(k.id) ?? null });
  const note = (action, before, after) => getStore().record(null, action, 'key', before, after, (after ?? before).name);
  const forHistory = (k) => ({ id: k.id, name: k.name, role: k.role, ...(k.role === 'assistant' ? { arrange: mayArrange(k) } : {}) }); // never the hash

  async function findKey(password) {
    for (const k of load()) if (await verifyPassword(password, k.hash)) return k;
    return null;
  }

  // Checking a password is slow on purpose, so it is done one at a time and the line has a limit.
  let line = Promise.resolve();
  let waiting = 0;
  async function login(password) {
    if (typeof password !== 'string' || !password || password.length > MAX_PASSWORD) return null;
    if (waiting >= MAX_WAITING) throw new HttpError(429, 'Too many sign-ins at once. Try again in a moment.');
    waiting++;
    const job = line.then(async () => ((await isMaster(password)) ? MASTER : await findKey(password)));
    line = job.catch(() => {});
    try {
      const k = await job;
      if (!k || k === MASTER) return k;
      // It may have been removed or given another password meanwhile.
      const now = load().find((x) => x.id === k.id);
      return now?.hash === k.hash ? person(now) : null;
    } finally {
      waiting--;
    }
  }

  // Cookies and tokens are made from the password's hash, so they stop working when it changes.
  const keyValue = (kind, k) => `${k.id}.${mac(kind, k.id, k.hash)}`;
  const masterSession = () => `master.${mac('session', 'master', master.hash || master.password)}`;
  function fromValue(kind, value) {
    const id = String(value).split('.')[0];
    const k = load().find((x) => x.id === id);
    if (!k || !same(value, keyValue(kind, k))) return null;
    lastUsed.set(k.id, Date.now());
    return person(k);
  }
  const keyOf = (who) => load().find((k) => k.id === who.id);
  const sessionFor = (who) => (who.role === 'master' ? masterSession() : keyValue('session', keyOf(who)));
  const tokenFor = (who) => (who.role === 'master' ? masterToken() : 'zbk.' + keyValue('token', keyOf(who)));

  // -> { role, id, name, via: 'cookie' | 'token' } or null
  function identify({ bearer, cookie }) {
    if (bearer != null) {
      const who = same(bearer, masterToken()) ? MASTER : bearer.startsWith('zbk.') ? fromValue('token', bearer.slice(4)) : null;
      return who && { ...who, via: 'token' };
    }
    if (typeof cookie !== 'string') return null;
    const who = same(cookie, masterSession()) ? MASTER : fromValue('session', cookie);
    return who && { ...who, via: 'cookie' };
  }

  async function checkNew(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw new HttpError(400, `Use at least ${MIN_PASSWORD} characters`);
    if (password.length > MAX_PASSWORD) throw new HttpError(400, 'That password is too long');
    if ((await isMaster(password)) || (await findKey(password))) throw new HttpError(409, 'That password is already in use');
    return hashPassword(password);
  }

  async function add({ password, role }) {
    if (!KEY_ROLES.includes(role)) throw new HttpError(400, 'Choose a role: assistant or visitor');
    if (load().length >= MAX_KEYS) throw new HttpError(400, `At most ${MAX_KEYS} passwords`);
    const hash = await checkNew(password);
    const keys = load(); // read again: hashing took a moment
    if (keys.length >= MAX_KEYS) throw new HttpError(400, `At most ${MAX_KEYS} passwords`);
    const label = role[0].toUpperCase() + role.slice(1);
    let n = 1;
    while (keys.some((k) => k.name === `${label} ${n}`)) n++;
    const key = { id: newId(), name: `${label} ${n}`, role, hash, created_at: Date.now() };
    save([...keys, key]);
    note('create', null, forHistory(key));
    return view(key);
  }

  // name, password and/or arrange. A new password keeps the key's id, so it still owns what it made.
  async function change(id, { name, password, arrange }) {
    const old = load().find((k) => k.id === id);
    if (!old) throw new HttpError(404, 'Password not found');
    if (arrange !== undefined && typeof arrange !== 'boolean') throw new HttpError(400, 'arrange must be true or false');
    if (arrange && old.role !== 'assistant') throw new HttpError(400, 'Only an assistant may arrange cards');
    const hash = password === undefined ? null : await checkNew(password);
    const keys = load();
    const key = keys.find((k) => k.id === id);
    if (!key) throw new HttpError(404, 'Password not found');
    const before = forHistory(key);
    if (name !== undefined) key.name = String(name ?? '').trim().slice(0, 60) || key.name;
    if (hash) key.hash = hash;
    if (arrange !== undefined) key.arrange = arrange;
    save(keys);
    note('edit', before, { ...forHistory(key), ...(hash ? { password: 'changed' } : {}) });
    return view(key);
  }

  function remove(id) {
    const keys = load();
    const key = keys.find((k) => k.id === id);
    if (!key) throw new HttpError(404, 'Password not found');
    save(keys.filter((k) => k.id !== id));
    lastUsed.delete(id);
    note('delete', forHistory(key), null);
  }

  return { login, identify, sessionFor, tokenFor, list: () => load().map(view), add, change, remove };
}
