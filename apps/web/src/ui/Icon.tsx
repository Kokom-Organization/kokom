export type IconName =
  | 'palette'
  | 'shield'
  | 'lock'
  | 'reset'
  | 'pin'
  | 'sun'
  | 'moon'
  | 'star'
  | 'archive'
  | 'settings'
  | 'close'
  | 'smile'
  | 'check'
  | 'attach'
  | 'camera'
  | 'back'
  | 'chat'
  | 'calendar'
  | 'home'
  | 'groups'
  | 'call'
  | 'wallet'
  | 'map'
  | 'bell'
  | 'plus'
  | 'arrow'
  | 'search'
  | 'user'
  | 'invite'
  | 'more'
  | 'spark'
  | 'photo'
  | 'mic'
  | 'micOff'
  | 'video'
  | 'videoOff'
  | 'speaker';
const paths: Record<IconName, string> = {
  palette:
    'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-3.7 1.5 1.5 0 0 1 1-2.8h2a4 4 0 0 0 4-4C21 6.4 17 3 12 3zM7.5 9h.01M11 6.5h.01M15.5 7.5h.01M6.5 13h.01',
  shield: 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM8 12l3 3 5-6',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  pin: 'm16 3 5 5-3 1-4 4v4l-2 2-3-5-5-3 2-2h4l4-4zM9 15l-6 6',
  sun: 'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  moon: 'M20.5 13A8.5 8.5 0 0 1 11 3.5 8.5 8.5 0 1 0 20.5 13',
  star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z',
  archive: 'M3 3h18v5H3zm2 5v13h14V8m-10 4h6',
  settings:
    'm9 3-.5 3-2.5 1-2.5-1.5-2 3.5L4 11v2l-2.5 2 2 3.5L6 17l2.5 1L9 21h6l.5-3 2.5-1 2.5 1.5 2-3.5-2.5-2v-2l2.5-2-2-3.5L18 7l-2.5-1L15 3zm7 9a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  close: 'm6 6 12 12M6 18 18 6',
  smile: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 9h.01M16 9h.01M8 14a4 4 0 0 0 8 0',
  check: 'm5 12 4 4L19 6',
  attach: 'm21 11-8.5 8.5a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8L15 6',
  camera: 'M3 6h4l2-3h6l2 3h4v15H3zm13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  back: 'M19 12H5m6-6-6 6 6 6',
  chat: 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0M7 9h9m-9 5h6',
  calendar: 'M4 5h16v16H4zm0 5h16M8 2v6m8-6v6M8 14h2m4 0h2m-8 4h2',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zm-7 8v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8',
  micOff:
    'm3 3 18 18M9 9v3a3 3 0 0 0 5.1 2.1M9 5a3 3 0 0 1 6 0v4m-10 1v2a7 7 0 0 0 11.8 5M19 10v2M12 19v3m-4 0h8',
  video: 'M3 5h12v14H3zm12 5 6-4v12l-6-4',
  videoOff: 'm3 3 18 18M3 8v11h12v-4M8 5h7v5m0 0 6-4v12l-3-2',
  speaker: 'M11 4 6 8H2v8h4l5 4zm4 4a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  home: 'm3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm5 11v-8h8v8',
  groups:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m8-7.87a4 4 0 0 1 0 7.75',
  call: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.2 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.37 1.9.7 2.8a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.33 1.84.57 2.8.7A2 2 0 0 1 22 16.92',
  wallet: 'M20 8V5a2 2 0 0 0-2-2H5a3 3 0 0 0 0 6h15v12H5a3 3 0 0 1-3-3V6m18 7h-5v4h5',
  map: 'm3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zm6-3v15m6-12v15',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  search: 'M21 21l-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  user: 'M20 21v-2a7 7 0 0 0-14 0v2M13 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  invite: 'M4 5h16v14H4zm0 0 8 7 8-7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  spark: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  photo: 'M3 3h18v18H3zm0 14 6-6 4 4 3-3 5 5M8 7h.01',
};
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
