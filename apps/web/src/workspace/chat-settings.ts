import { useCallback, useSyncExternalStore, type CSSProperties } from 'react';

export const bubbleColors = [
  { id: 'slate', name: 'Slate', color: '#536795' },
  { id: 'indigo', name: 'Indigo', color: '#625cf6' },
  { id: 'purple', name: 'Purple', color: '#7850c6' },
  { id: 'pink', name: 'Pink', color: '#eb3e9b' },
  { id: 'green', name: 'Green', color: '#10b981' },
  { id: 'amber', name: 'Amber', color: '#f59e0b' },
  { id: 'blue', name: 'Blue', color: '#0ea5d6' },
] as const;
export const wallpapers = [
  { id: 'clean', name: 'Default Clean' },
  { id: 'lavender', name: 'Soft Lavender' },
  { id: 'dusk', name: 'Pastel Dusk' },
  { id: 'grid', name: 'Subtle Grid' },
  { id: 'midnight', name: 'Midnight Flow' },
] as const;
export type ChatSettings = {
  color: (typeof bubbleColors)[number]['id'];
  wallpaper: (typeof wallpapers)[number]['id'];
  customUrl: string;
  themeApplied: boolean;
  hidePreviews: boolean;
  callAlerts: boolean;
};
export const defaultChatSettings: ChatSettings = {
  color: 'slate',
  wallpaper: 'clean',
  customUrl: '',
  themeApplied: false,
  hidePreviews: false,
  callAlerts: true,
};
export function wallpaperUrl(value: string): string | null {
  if (!value.trim()) return '';
  if (value.length > 2048 || /[\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
export function parseChatSettings(raw: string | null): ChatSettings {
  try {
    const value = JSON.parse(raw ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return defaultChatSettings;
    return {
      color: bubbleColors.some((color) => color.id === value.color)
        ? value.color
        : defaultChatSettings.color,
      wallpaper: wallpapers.some((paper) => paper.id === value.wallpaper)
        ? value.wallpaper
        : 'clean',
      customUrl: typeof value.customUrl === 'string' ? (wallpaperUrl(value.customUrl) ?? '') : '',
      themeApplied: value.themeApplied === true,
      hidePreviews: value.hidePreviews === true,
      callAlerts: value.callAlerts !== false,
    };
  } catch {
    return defaultChatSettings;
  }
}
export function bubbleText(color: string) {
  const luminance = [1, 3, 5]
    .map((offset) => parseInt(color.slice(offset, offset + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  return 1.05 / (luminance + 0.05) >= 4.5 ? '#ffffff' : '#15131b';
}
export function wallpaperBackground(id: ChatSettings['wallpaper'], dark: boolean, customUrl = '') {
  if (customUrl)
    return `linear-gradient(#00000012, #00000012), url(${JSON.stringify(customUrl)}) center / cover`;
  switch (id) {
    case 'lavender':
      return dark ? '#272238' : '#e8e5fa';
    case 'dusk':
      return dark
        ? 'linear-gradient(125deg, #372534, #242d42)'
        : 'linear-gradient(125deg, #f8e6eb, #e5edf9)';
    case 'grid':
      return `radial-gradient(${dark ? '#6a6278' : '#94a0b6'} 1px, transparent 1px) 0 0 / 14px 14px, ${dark ? '#20232b' : '#f2f3f8'}`;
    case 'midnight':
      return 'linear-gradient(125deg, #242b48, #121727)';
    default:
      return dark ? '#202228' : '#f0eff6';
  }
}
export function chatThemeStyle(settings: ChatSettings): CSSProperties {
  if (!settings.themeApplied) return {};
  const color = bubbleColors.find((entry) => entry.id === settings.color)!.color;
  const text = bubbleText(color);
  return {
    '--ws-sent': color,
    '--ws-sent-text': text,
    '--chat-read-color': text === '#ffffff' ? '#a4edff' : '#00518b',
    '--chat-wallpaper-dark': wallpaperBackground(settings.wallpaper, true, settings.customUrl),
    '--chat-wallpaper-light': wallpaperBackground(settings.wallpaper, false, settings.customUrl),
  } as CSSProperties;
}
const cache = new Map<string, { raw: string | null; value: ChatSettings }>();
function snapshot(key: string) {
  let raw: string | null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return defaultChatSettings;
  }
  const previous = cache.get(key);
  if (previous?.raw === raw) return previous.value;
  const value = parseChatSettings(raw);
  cache.set(key, { raw, value });
  return value;
}
export function useChatSettings(userId: string) {
  const key = `kokom.chat-settings.${userId}`;
  const subscribe = useCallback(
    (callback: () => void) => {
      const changed = (event: Event) => {
        if (event instanceof StorageEvent && event.key !== key && event.key !== null) return;
        if (event instanceof CustomEvent && event.detail !== key) return;
        callback();
      };
      window.addEventListener('storage', changed);
      window.addEventListener('kokom-chat-settings', changed);
      return () => {
        window.removeEventListener('storage', changed);
        window.removeEventListener('kokom-chat-settings', changed);
      };
    },
    [key],
  );
  const get = useCallback(() => snapshot(key), [key]);
  const settings = useSyncExternalStore(subscribe, get, () => defaultChatSettings);
  const save = useCallback(
    (patch: Partial<ChatSettings>) => {
      try {
        localStorage.setItem(
          key,
          JSON.stringify(parseChatSettings(JSON.stringify({ ...snapshot(key), ...patch }))),
        );
        window.dispatchEvent(new CustomEvent('kokom-chat-settings', { detail: key }));
        return true;
      } catch {
        return false;
      }
    },
    [key],
  );
  return { settings, save };
}
