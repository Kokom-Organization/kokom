import type { IconName } from '../ui/Icon.tsx';

export const sections = {
  chats: {
    title: 'Chats',
    href: '/groups',
    suffix: '',
    icon: 'chat',
    description: 'Your conversations, in one place.',
  },
  calls: {
    title: 'Calls',
    href: '/calls',
    suffix: '/calls',
    icon: 'call',
    description: 'Recent calls and the people you call together.',
  },
  groups: {
    title: 'Groups',
    href: '/people',
    suffix: '/members',
    icon: 'groups',
    description: 'Manage your circles and the people in them.',
  },
  media: {
    title: 'Media',
    href: '/media',
    suffix: '/photos',
    icon: 'photo',
    description: 'Photos, voice notes, and shared memories.',
  },
  expenses: {
    title: 'Expenses',
    href: '/expenses',
    suffix: '/expenses',
    icon: 'wallet',
    description: 'Track shared costs, balances, and settlements.',
  },
  events: {
    title: 'Events',
    href: '/events',
    suffix: '/events',
    icon: 'calendar',
    description: 'Upcoming plans and responses from your groups.',
  },
  locations: {
    title: 'Location',
    href: '/locations',
    suffix: '/location',
    icon: 'map',
    description: 'Live sharing and saved meeting points.',
  },
  settings: {
    title: 'Settings',
    href: '/settings',
    suffix: '',
    icon: 'settings',
    description: 'Your account and preferences.',
  },
  profile: {
    title: 'Profile',
    href: '/profile',
    suffix: '',
    icon: 'user',
    description: 'Your personal profile and account information.',
  },
} satisfies Record<
  string,
  { title: string; href: string; suffix: string; icon: IconName; description: string }
>;
export type Section = keyof typeof sections;

export function sectionFor(path: string): Section {
  if (path === '/profile') return 'profile';
  if (path === '/settings' || path.startsWith('/admin/')) return 'settings';
  if (path === '/people' || /\/groups\/[^/]+\/(members|settings|overview)$/.test(path))
    return 'groups';
  if (/^\/calls(?:\/|$)/.test(path) || /\/calls(?:\/|$)/.test(path)) return 'calls';
  if (/^\/media(?:\/|$)/.test(path) || /\/groups\/[^/]+\/(photos|album)$/.test(path))
    return 'media';
  if (/^\/expenses(?:\/|$)/.test(path) || /\/groups\/[^/]+\/expenses$/.test(path))
    return 'expenses';
  if (/^\/events(?:\/|$)/.test(path) || /\/groups\/[^/]+\/events(?:\/|$)/.test(path))
    return 'events';
  if (path === '/locations' || /\/groups\/[^/]+\/location$/.test(path)) return 'locations';
  return 'chats';
}
