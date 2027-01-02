import { useSyncExternalStore } from 'react';
import { Icon } from '../ui/Icon.tsx';

type Appearance = 'light' | 'dark';
function applyAppearance(value: Appearance) {
  document.documentElement.dataset.appearance = value;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', value === 'dark' ? '#16181c' : '#f0eff6');
  try {
    localStorage.setItem('kokom.appearance', value);
  } catch {
    /* Still applies to this tab. */
  }
  window.dispatchEvent(new Event('kokom-appearance'));
}
function subscribe(callback: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === 'kokom.appearance')
      applyAppearance(event.newValue === 'dark' ? 'dark' : 'light');
  };
  window.addEventListener('kokom-appearance', callback);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener('kokom-appearance', callback);
    window.removeEventListener('storage', storage);
  };
}
const snapshot = (): Appearance =>
  document.documentElement.dataset.appearance === 'light' ? 'light' : 'dark';
export function ThemeButton() {
  const theme = useSyncExternalStore(subscribe, snapshot);
  const label = `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`;
  return (
    <button
      type="button"
      className="ws-theme"
      title={label}
      aria-label={label}
      onClick={() => applyAppearance(theme === 'dark' ? 'light' : 'dark')}
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      <span>{theme === 'dark' ? 'Light' : 'Dark'} mode</span>
    </button>
  );
}
export function useAppearance() {
  return useSyncExternalStore(subscribe, snapshot);
}
export function AppearanceSelect() {
  const theme = useSyncExternalStore(subscribe, snapshot);
  return (
    <label className="ki-field">
      <span>Colour theme</span>
      <select
        value={theme}
        onChange={(event) => applyAppearance(event.target.value === 'light' ? 'light' : 'dark')}
      >
        <option value="dark">Dark</option>
        <option value="light">Light</option>
      </select>
    </label>
  );
}
