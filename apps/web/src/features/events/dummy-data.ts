import { DUMMY_GROUP_IDS, DUMMY_USER_IDS } from '../groups/dummy-data.ts';
import type { EventItem, EventRules, Rsvp } from './types.ts';

export const DUMMY_EVENT_IDS = {
  goaDinner: '60000000-0000-4000-8000-000000000001',
  beachRun: '60000000-0000-4000-8000-000000000002',
  rainyTrek: '60000000-0000-4000-8000-000000000003',
  flatMeeting: '60000000-0000-4000-8000-000000000004',
} as const;

export interface EventSeedState {
  events: EventItem[];
  rsvps: Rsvp[];
  rules: EventRules;
}

export function createEventSeedState(now = new Date()): EventSeedState {
  const iso = (offsetHours: number) =>
    new Date(now.getTime() + offsetHours * 3_600_000).toISOString();

  return {
    events: [
      {
        id: DUMMY_EVENT_IDS.goaDinner,
        groupId: DUMMY_GROUP_IDS.goaTrip,
        createdBy: DUMMY_USER_IDS.alice,
        title: 'Sunset Seafood Dinner',
        description: 'Meet at the beach shack 20 minutes early so we get a sea-facing table.',
        place: 'Curlies Beach Shack, Anjuna',
        startsAt: iso(30),
        canceledAt: null,
        createdAt: iso(-24),
        updatedAt: iso(-12),
      },
      {
        id: DUMMY_EVENT_IDS.beachRun,
        groupId: DUMMY_GROUP_IDS.goaTrip,
        createdBy: DUMMY_USER_IDS.bob,
        title: 'Morning Beach Walk & Coffee',
        description: 'Easy 4 km walk followed by cold brew.',
        place: 'Chapora Jetty',
        startsAt: iso(54),
        canceledAt: null,
        createdAt: iso(-18),
        updatedAt: iso(-18),
      },
      {
        id: DUMMY_EVENT_IDS.rainyTrek,
        groupId: DUMMY_GROUP_IDS.goaTrip,
        createdBy: DUMMY_USER_IDS.alice,
        title: 'Dudhsagar Falls Trek',
        description: 'Canceled due to heavy rain advisory.',
        place: 'Kulem Trailhead',
        startsAt: iso(-6),
        canceledAt: iso(-10),
        createdAt: iso(-96),
        updatedAt: iso(-10),
      },
      {
        id: DUMMY_EVENT_IDS.flatMeeting,
        groupId: DUMMY_GROUP_IDS.roommates,
        createdBy: DUMMY_USER_IDS.bob,
        title: 'Monthly Rent & Chores Sync',
        description: 'Quick 15-minute catch-up on bills and cleaning schedule.',
        place: 'Living Room',
        startsAt: iso(72),
        canceledAt: null,
        createdAt: iso(-40),
        updatedAt: iso(-40),
      },
    ],
    rsvps: [
      {
        id: '70000000-0000-4000-8000-000000000001',
        eventId: DUMMY_EVENT_IDS.goaDinner,
        userId: DUMMY_USER_IDS.alice,
        status: 'YES',
        createdAt: iso(-20),
        updatedAt: iso(-20),
      },
      {
        id: '70000000-0000-4000-8000-000000000002',
        eventId: DUMMY_EVENT_IDS.goaDinner,
        userId: DUMMY_USER_IDS.bob,
        status: 'MAYBE',
        createdAt: iso(-16),
        updatedAt: iso(-14),
      },
      {
        id: '70000000-0000-4000-8000-000000000003',
        eventId: DUMMY_EVENT_IDS.beachRun,
        userId: DUMMY_USER_IDS.bob,
        status: 'YES',
        createdAt: iso(-12),
        updatedAt: iso(-12),
      },
      {
        id: '70000000-0000-4000-8000-000000000004',
        eventId: DUMMY_EVENT_IDS.beachRun,
        userId: DUMMY_USER_IDS.alice,
        status: 'NO',
        createdAt: iso(-8),
        updatedAt: iso(-8),
      },
      {
        id: '70000000-0000-4000-8000-000000000005',
        eventId: DUMMY_EVENT_IDS.flatMeeting,
        userId: DUMMY_USER_IDS.bob,
        status: 'YES',
        createdAt: iso(-30),
        updatedAt: iso(-30),
      },
    ],
    rules: {
      'feature.events': true,
      'feature.calls': true,
    },
  };
}
