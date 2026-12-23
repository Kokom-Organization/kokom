import { DUMMY_GROUP_IDS, DUMMY_USER_IDS } from '../groups/dummy-data.ts';
import type { Pin } from './types.ts';

export interface SeededShare {
  groupId: string;
  userId: string;
  startedAt: string;
  expiresAt: string;
  stoppedAt: string | null;
  lastLat: number | null;
  lastLng: number | null;
  lastAt: string | null;
}

export const DEFAULT_MAP_CENTER: Record<string, [number, number]> = {
  [DUMMY_GROUP_IDS.goaTrip]: [15.5494, 73.7535], // Calangute / Baga, Goa
  [DUMMY_GROUP_IDS.roommates]: [12.9716, 77.5946], // Bengaluru
};

export function createInitialShares(now: number = Date.now()): SeededShare[] {
  const started = new Date(now - 10 * 60_000).toISOString();
  const expires = new Date(now + 50 * 60_000).toISOString();
  return [
    {
      groupId: DUMMY_GROUP_IDS.goaTrip,
      userId: DUMMY_USER_IDS.bob,
      startedAt: started,
      expiresAt: expires,
      stoppedAt: null,
      lastLat: 15.5553,
      lastLng: 73.7517,
      lastAt: new Date(now - 20_000).toISOString(),
    },
    {
      groupId: DUMMY_GROUP_IDS.goaTrip,
      userId: DUMMY_USER_IDS.charlie,
      startedAt: started,
      expiresAt: expires,
      stoppedAt: null,
      lastLat: 15.5438,
      lastLng: 73.7604,
      lastAt: new Date(now - 45_000).toISOString(),
    },
    {
      groupId: DUMMY_GROUP_IDS.roommates,
      userId: DUMMY_USER_IDS.bob,
      startedAt: started,
      expiresAt: expires,
      stoppedAt: null,
      lastLat: 12.9752,
      lastLng: 77.6063,
      lastAt: new Date(now - 30_000).toISOString(),
    },
  ];
}

export function createInitialPins(now: number = Date.now()): Pin[] {
  const created = new Date(now - 15 * 60_000).toISOString();
  return [
    {
      id: '60000000-0000-4000-8000-000000000001',
      groupId: DUMMY_GROUP_IDS.goaTrip,
      createdBy: DUMMY_USER_IDS.alice,
      lat: 15.5522,
      lng: 73.7558,
      note: 'Meet near the shack entrance at 6:30 PM',
      expiresAt: new Date(now + 2 * 3_600_000).toISOString(),
      createdAt: created,
      updatedAt: created,
    },
    {
      id: '60000000-0000-4000-8000-000000000002',
      groupId: DUMMY_GROUP_IDS.goaTrip,
      createdBy: DUMMY_USER_IDS.bob,
      lat: 15.5471,
      lng: 73.7632,
      note: 'Scooter parking here',
      expiresAt: new Date(now + 90 * 60_000).toISOString(),
      createdAt: created,
      updatedAt: created,
    },
    {
      id: '60000000-0000-4000-8000-000000000003',
      groupId: DUMMY_GROUP_IDS.roommates,
      createdBy: DUMMY_USER_IDS.charlie,
      lat: 12.9689,
      lng: 77.5992,
      note: 'Grocery pickup point',
      expiresAt: new Date(now + 3 * 3_600_000).toISOString(),
      createdAt: created,
      updatedAt: created,
    },
  ];
}
