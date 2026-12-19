import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { bootDone } from './boot.js';
import { Icon } from './icons.jsx';
import { copyText } from './Menu.jsx';

const ROLES = {
  assistant: 'Can see everything and add cards, arrows and files. Can change only what it made itself. Can never delete.',
  visitor: 'Can see everything. Can change nothing.',
};
const when = (t) => new Date(t).toLocaleString();

// 24 random characters (120 bits) without look-alikes, in groups that are easy to copy by hand.
const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
export function strongPassword() {
  const c = [...crypto.getRandomValues(new Uint8Array(24))].map((n) => LETTERS[n % 32]).join('');
  return c.match(/.{6}/g).join('-');
}

function PasswordInput({ value, onChange, label }) {
  return (
    <div className="keys-password">
      <input type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Password (12 or more characters)" aria-label={label} autoComplete="new-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      <button type="button" onClick={() => onChange(strongPassword())}>
        Generate
      </button>
    </div>
  );
}

// Shown once: the server keeps only a hash of it.
function Made({ name, password, onClose }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="keys-made" role="status">
      <div>
        Password for <b>{name}</b>. Copy it now: <b>you won't see it again.</b>
      </div>
      <code>{password}</code>
      <div className="menu-buttons">
        <button onClick={() => copyText(password).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button>
        <button onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

function KeyRow({ k, onChange, onMade, onError }) {
  const [renaming, setRenaming] = useState(false);
  const [password, setPassword] = useState(null); // text while giving it a new password
  const [busy, setBusy] = useState(false);
  async function run(fn) {
    setBusy(true);
    onError(null);
    try {
      await fn();
      onChange();
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="keys-row">
      <div className="keys-main">
        {renaming ? (
          <input
            className="keys-name-input"
            autoFocus
            defaultValue={k.name}
            maxLength={60}
            aria-label="Name"
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.target.value = k.name;
              if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
            }}
            onBlur={(e) => {
              const name = e.target.value.trim();
              setRenaming(false);
              if (name && name !== k.name) run(() => api('PATCH', `/api/keys/${k.id}`, { name }));
            }}
          />
        ) : (
          <button className="keys-name" onClick={() => setRenaming(true)} title="Rename">
            {k.name}
          </button>
        )}
        <span className={`keys-role is-${k.role}`}>{k.role}</span>
      </div>
      <div className="muted">
        Made {when(k.created_at)} · {k.last_used_at ? `last used ${when(k.last_used_at)}` : 'not used since ZBoard last started'}
      </div>
      {k.role === 'assistant' && (
        <label className="keys-arrange">
          <input type="checkbox" checked={k.arrange} disabled={busy} onChange={(e) => run(() => api('PATCH', `/api/keys/${k.id}`, { arrange: e.target.checked }))} />
          <span>
            May arrange my cards
            <span className="muted">It can move and label every card, also to other boards. It can't change what is on them or delete them.</span>
          </span>
        </label>
      )}
      {password === null ? (
        <div className="menu-buttons">
          <button disabled={busy} onClick={() => setPassword('')}>
            New password
          </button>
          <button className="danger-button" disabled={busy} onClick={() => window.confirm(`Remove ${k.name}? Every device and bot using it is signed out now. The cards it made stay.`) && run(() => api('DELETE', `/api/keys/${k.id}`))}>
            Remove
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api('PATCH', `/api/keys/${k.id}`, { password });
              onMade({ name: k.name, password });
              setPassword(null);
            });
          }}
        >
          <PasswordInput value={password} onChange={setPassword} label={`New password for ${k.name}`} />
          <div className="muted">Devices and bots using the old one are signed out. It keeps its cards.</div>
          <div className="menu-buttons">
            <button disabled={busy || !password}>Save</button>
            <button type="button" onClick={() => setPassword(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

// /keys, for master only: the passwords for bots and other people, each with a role.
export default function Keys() {
  const [keys, setKeys] = useState(null);
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('assistant');
  const [made, setMade] = useState(null); // { name, password }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api('GET', '/api/keys')
        .then((r) => setKeys(r.keys))
        .catch((e) => setError(e.message)),
    []
  );
  useEffect(() => {
    bootDone();
    document.title = 'Passwords and roles · ZBoard';
    load();
  }, [load]);

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { key } = await api('POST', '/api/keys', { password, role });
      setMade({ name: key.name, password });
      setPassword('');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="keys-page">
      <main className="keys-box">
        <a className="keys-back" href="/">
          <Icon name="chevronLeft" size={18} /> Back to the board
        </a>
        <h1>Passwords and roles</h1>
        <p className="muted">Give a bot or another person their own password. Your own, the master password, is not in this list: it is set in .env.</p>

        <form className="keys-form" onSubmit={create}>
          <PasswordInput value={password} onChange={setPassword} label="New password" />
          <div className="keys-create">
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
              <option value="assistant">Assistant</option>
              <option value="visitor">Visitor</option>
            </select>
            <button type="submit" className="keys-primary" disabled={busy || !password}>
              {busy ? 'Creating…' : 'Create'}
            </button>
          </div>
          <div className="muted">{ROLES[role]}</div>
        </form>
        {error && (
          <div className="error-text" role="alert">
            {error}
          </div>
        )}
        {made && <Made key={made.password} {...made} onClose={() => setMade(null)} />}

        {keys?.length === 0 && <p className="muted">No other passwords yet.</p>}
        <ul className="keys-list">
          {(keys || []).map((k) => (
            <KeyRow key={k.id} k={k} onChange={load} onMade={setMade} onError={setError} />
          ))}
        </ul>
      </main>
    </div>
  );
}

export function NotFound() {
  useEffect(bootDone, []);
  return (
    <div className="keys-page">
      <main className="keys-box">
        <h1>Page not found</h1>
        <a className="keys-back" href="/">
          <Icon name="chevronLeft" size={18} /> Back to the board
        </a>
      </main>
    </div>
  );
}
