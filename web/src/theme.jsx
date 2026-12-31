// Light or dark. The script in index.html keeps the choice and says when it changes; the colours are in theme.css.
import { useSyncExternalStore } from 'react';

const onTheme = (tell) => (addEventListener('zb:theme', tell), () => removeEventListener('zb:theme', tell));
export const useTheme = () => useSyncExternalStore(onTheme, () => document.documentElement.dataset.theme);

// In the Menu.
export function ThemeChoice() {
  const choice = useSyncExternalStore(onTheme, () => window.zbTheme.choice);
  return (
    <div className="choice" role="group" aria-label="Colours">
      {[['auto', 'Same as device'], ['light', 'Light'], ['dark', 'Dark']].map(([c, name]) => (
        <button key={c} aria-pressed={c === choice} onClick={() => window.zbTheme.choose(c)}>
          {name}
        </button>
      ))}
    </div>
  );
}

// The small one in the top bar: a sun and a moon. Phones have no room for it there (styles.css) and use the Menu.
export function ThemeSwitch() {
  const dark = useTheme() === 'dark';
  return (
    <button className="theme-switch" role="switch" aria-checked={dark} aria-label="Dark theme" data-tip={dark ? 'Light theme' : 'Dark theme'} onClick={() => window.zbTheme.choose(dark ? 'light' : 'dark')}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></svg>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg>
    </button>
  );
}
