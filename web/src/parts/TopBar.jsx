// The bar at the top. What stands where is in layout.js.
import { useEffect, useState } from 'react';
import { Host, Slot } from 'zboard-core-react';
import { Icon } from '../icons.jsx';
import { topLayout } from '../layout.js';
import { isMaster } from '../role.js';
import { ThemeSwitch } from '../theme.jsx';

// crumbs: the boards from Home to this one. here: this board's id.
export default function TopBar({ crumbs, here, onRename, savedOpen, clipCount, onSaved, historyOpen, onHistory, onSearch, onMenu }) {
  const [renaming, setRenaming] = useState(false);
  useEffect(() => setRenaming(false), [here]);
  function rename(id, title) {
    setRenaming(false);
    onRename(id, title);
  }
  const up = crumbs[crumbs.length - 2];
  const parts = {
    // Phones and the installed app have no browser Back button: this goes up one board.
    back: up && (
      <a className="icon-btn back-btn" href={`#/b/${up.id}`} aria-label={`Back to ${up.title || 'Untitled'}`}>
        <Icon name="chevronLeft" size={22} />
      </a>
    ),
    logo: (
      <a className="logo" href="#/b/root" data-tip="Home" data-drop-board={here !== 'root' ? 'root' : undefined}>
        ZBoard
      </a>
    ),
    crumbs: (
      <nav className="crumbs">
        {crumbs.map((b, i) => (
          <span key={b.id} className="crumb-wrap">
            {i > 0 && <span className="crumb-sep">/</span>}
            {i === crumbs.length - 1 && renaming ? (
              <input
                className="crumb-input"
                autoFocus
                defaultValue={b.title}
                aria-label="Board name"
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.target.blur();
                  if (e.key === 'Escape') {
                    e.target.value = b.title;
                    e.target.blur();
                  }
                }}
                onBlur={(e) => rename(b.id, e.target.value.trim())}
              />
            ) : (
              <a
                href={`#/b/${b.id}`}
                className={i === crumbs.length - 1 ? 'crumb current' : 'crumb'}
                data-drop-board={i < crumbs.length - 1 ? b.id : undefined}
                data-tip={i === crumbs.length - 1 && isMaster() ? 'Double-click to rename' : undefined}
                onDoubleClick={i === crumbs.length - 1 && isMaster() ? () => setRenaming(true) : undefined}
              >
                {b.title || 'Untitled'}
              </a>
            )}
          </span>
        ))}
      </nav>
    ),
    search: (
      <button className="search-btn" onClick={onSearch} data-tip="Search (Ctrl+K)" aria-label="Search">
        <Icon name="search" size={18} />
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>
    ),
    saved: isMaster() && (
      <button className={savedOpen ? 'icon-btn on' : 'icon-btn'} onClick={onSaved} data-tip="Saved items" aria-label="Saved items">
        <Icon name="inbox" />
        {clipCount > 0 && <span className="badge">{clipCount}</span>}
      </button>
    ),
    history: isMaster() && (
      <button className={historyOpen ? 'icon-btn history-btn on' : 'icon-btn history-btn'} onClick={onHistory} data-tip="History" aria-label="History">
        <Icon name="history" />
      </button>
    ),
    theme: <ThemeSwitch />,
    menu: (
      <button className="icon-btn" onClick={onMenu} data-tip="Menu" aria-label="Menu">
        <Icon name="menu" />
      </button>
    ),
  };
  return (
    <Host layout={topLayout} parts={parts}>
      <header className="topbar">
        <Slot name="top" />
        <div className="topbar-right">
          <Slot name="topRight" />
        </div>
      </header>
    </Host>
  );
}
