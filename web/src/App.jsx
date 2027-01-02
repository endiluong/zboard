import { useCallback, useEffect, useRef, useState } from 'react';
import { api, setUnauthorizedHandler } from './api.js';
import { DEMO, REPO_URL } from './demo.js';
import Board from './Board.jsx';
import { saveBoardName } from './boardCache.js';
import { bootDone } from './boot.js';
import History from './History.jsx';
import { useHowTo } from './howto.js';
import HowTo, { Help } from './HowTo.jsx';
import Keys, { NotFound } from './Keys.jsx';
import Menu from './Menu.jsx';
import { isMaster, setMe } from './role.js';
import TopBar from './parts/TopBar.jsx';
import { saveFailed, sync } from './saves.js';
import Search from './Search.jsx';

// #/b/<board id>?focus=<card id>
function parseHash() {
  const m = location.hash.match(/^#\/b\/([^?]+)(?:\?(.*))?$/);
  const params = new URLSearchParams(m?.[2] || '');
  return { board: m ? decodeURIComponent(m[1]) : 'root', focus: params.get('focus') };
}

function Login({ onDone }) {
  useEffect(bootDone, []);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/api/login', { password });
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <form onSubmit={submit} className="login-box">
        <div className="login-logo">ZBoard</div>
        <input type="password" autoFocus placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Password" />
        <button type="submit" disabled={busy || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {error && <div className="login-error">{error}</div>}
      </form>
    </div>
  );
}

const KEYS_PAGE = !DEMO && /^\/keys\/?$/.test(location.pathname);

export default function App() {
  const [auth, setAuth] = useState('checking');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [route, setRoute] = useState(parseHash);
  const [info, setInfo] = useState({ board: null, breadcrumbs: [] });
  const [search, setSearch] = useState(null);
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false); // false, true (opened by hand) or 'auto'
  const [clipCount, setClipCount] = useState(0);
  // Saved items open by themselves on a board that has some, once per visit: closing the panel
  // keeps it closed there, and one that opened by itself closes again on the next board.
  const autoShown = useRef(null);
  useEffect(() => {
    autoShown.current = null;
    setSavedOpen((o) => (o === 'auto' ? false : o));
  }, [route.board]);
  const onClipCount = useCallback(
    // n: the badge number; own: this board's own items, which decide whether the panel opens by itself.
    (n, own) => {
      setClipCount(n);
      if (own > 0 && autoShown.current !== route.board) {
        autoShown.current = route.board;
        setSavedOpen((o) => o || 'auto');
      }
    },
    [route.board]
  );
  useHowTo('saved', savedOpen === true && isMaster()); // opened by hand
  const closeHistory = useCallback(() => setHistoryOpen(false), []);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearch((s) => (s ? null : {}));
      }
    };
    const onTag = (e) => setSearch({ tag: e.detail.tag });
    window.addEventListener('keydown', onKey);
    window.addEventListener('zb:search', onTag);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('zb:search', onTag);
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setAuth('out'));
    api('GET', '/api/me')
      .then((m) => {
        setMe(m);
        setAuth('in');
      })
      .catch(() => setAuth('out'));
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.title = info.board && info.board.id !== 'root' ? `${info.board.title} · ZBoard` : 'ZBoard';
  }, [info.board]);

  // Opened straight on a board (a reload, a link, Safari restoring the tab): the browser has nothing
  // above it in its history, so Back would leave ZBoard or land on an old page. Fill in
  // Home → … → this board once per page load, so Back walks up the tree.
  const seeded = useRef(false);
  useEffect(() => {
    const bc = info.breadcrumbs;
    if (seeded.current || !bc?.length) return;
    seeded.current = true;
    if (bc.length < 2 || history.state?.zbPath) return; // at Home, or this history was filled in before a reload
    const here = location.hash;
    history.replaceState({ zbPath: true }, '', `#/b/${bc[0].id}`);
    for (const b of bc.slice(1, -1)) history.pushState({ zbPath: true }, '', `#/b/${b.id}`);
    history.pushState({ zbPath: true }, '', here);
  }, [info.breadcrumbs]);

  if (auth === 'checking') return <div className="splash">ZBoard</div>;
  if (auth === 'out') return <Login onDone={() => location.reload()} />; // a fresh start: nothing of who was here before
  if (KEYS_PAGE) return isMaster() ? <Keys /> : <NotFound />;

  const crumbs = info.breadcrumbs;
  async function renameBoard(id, title) {
    const old = crumbs.find((b) => b.id === id)?.title;
    if (!title || title === old) return;
    setInfo((inf) => ({ board: inf.board?.id === id ? { ...inf.board, title } : inf.board, breadcrumbs: inf.breadcrumbs.map((b) => (b.id === id ? { ...b, title } : b)) }));
    await sync.save({ ids: [id], patches: [{ id, title }] }, () => saveBoardName(id, title)).catch((e) => {
      setInfo((inf) => ({ ...inf, breadcrumbs: inf.breadcrumbs.map((b) => (b.id === id ? { ...b, title: old } : b)) }));
      saveFailed(e);
    });
  }
  async function logout() {
    await api('POST', '/api/logout').catch(() => {});
    location.reload();
  }

  return (
    <div className="app">
      <TopBar crumbs={crumbs} here={route.board} onRename={renameBoard} savedOpen={savedOpen} clipCount={clipCount} onSaved={() => setSavedOpen((o) => !o)} historyOpen={historyOpen} onHistory={() => setHistoryOpen(true)} onSearch={() => setSearch({})} onMenu={() => setMenu(true)} />
      {DEMO && (
        <div className="demo-banner">
          <span>
            <b>Demo</b> · everything you make stays in this browser
          </span>
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            Host your own ↗
          </a>
        </div>
      )}
      <Board
        key={route.board}
        boardId={route.board}
        focus={route.focus}
        onInfo={setInfo}
        savedOpen={!!savedOpen && isMaster()}
        onCloseSaved={() => setSavedOpen(false)}
        onClipCount={onClipCount}
      />
      {search && <Search initial={search} boardId={route.board} boardTitle={info.board?.title} onClose={() => setSearch(null)} />}
      {menu && <Menu boardId={route.board} boardTitle={info.board?.title} onClose={() => setMenu(false)} onHistory={() => (setMenu(false), setHistoryOpen(true))} onHelp={() => (setMenu(false), setHelp(true))} onLogout={logout} />}
      {historyOpen && <History onClose={closeHistory} />}
      {help ? <Help onClose={() => setHelp(false)} /> : <HowTo />}
    </div>
  );
}
