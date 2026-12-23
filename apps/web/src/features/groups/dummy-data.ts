import type {
  DummyUser,
  Group,
  GroupRules,
  Invite,
  Membership,
  Notification,
  Photo,
} from './types.ts';

// Fixed dummy identities aligned with Kokom v0.3 section 16 (alice, bob, charlie, admin).
export const DUMMY_USER_IDS = {
  alice: '00000000-0000-4000-8000-000000000001',
  bob: '00000000-0000-4000-8000-000000000002',
  charlie: '00000000-0000-4000-8000-000000000003',
  young: '00000000-0000-4000-8000-000000000004',
  admin: '00000000-0000-4000-8000-000000000099',
} as const;

export const DUMMY_GROUP_IDS = {
  goaTrip: '10000000-0000-4000-8000-000000000001',
  roommates: '10000000-0000-4000-8000-000000000002',
  oldHackathon: '10000000-0000-4000-8000-000000000003',
} as const;

export const DUMMY_USERS: DummyUser[] = [
  {
    id: DUMMY_USER_IDS.alice,
    name: 'Alice',
    email: 'alice@kokom.local',
    dateOfBirth: '1998-05-10',
    role: 'USER',
    region: 'IN',
    organization: 'kokom',
  },
  {
    id: DUMMY_USER_IDS.bob,
    name: 'Bob',
    email: 'bob@kokom.local',
    dateOfBirth: '1999-07-11',
    role: 'USER',
    region: 'IN',
    organization: 'kokom',
  },
  {
    id: DUMMY_USER_IDS.charlie,
    name: 'Charlie',
    email: 'charlie@kokom.local',
    dateOfBirth: '2000-01-15',
    role: 'USER',
    region: 'IN',
    organization: 'kokom',
  },
  {
    id: DUMMY_USER_IDS.young,
    name: 'Sam (Under 13)',
    email: 'sam@kokom.local',
    dateOfBirth: '2018-04-02',
    role: 'USER',
    region: 'IN',
    organization: 'kokom',
  },
  {
    id: DUMMY_USER_IDS.admin,
    name: 'Admin',
    email: 'admin@kokom.local',
    dateOfBirth: '1990-02-20',
    role: 'ADMIN',
    region: 'IN',
    organization: 'kokom',
  },
];

// Inline SVG thumbnails keep dummy mode 100% offline with zero broken external images.
export function makeSvgPhoto(label: string, colorA: string, colorB: string): string {
  const safeLabel = label.replace(/[<>&'"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${colorA}"/>
        <stop offset="100%" stop-color="${colorB}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="400" fill="url(#g)"/>
    <circle cx="510" cy="95" r="46" fill="rgba(255,255,255,0.22)"/>
    <path d="M0 310 L170 190 L310 290 L445 170 L640 310 L640 400 L0 400 Z" fill="rgba(0,0,0,0.18)"/>
    <text x="32" y="360" fill="#ffffff" font-family="system-ui,sans-serif" font-size="28" font-weight="600">${safeLabel}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Placeholder defaults matching Kokom v0.3 section 9 rules catalog.
export const INITIAL_RULES: GroupRules = {
  'group.join.minAge': 13,
  'group.join.maxAge': 100,
  'group.minSize': 2,
  'group.maxSize': 20,
  'feature.images': true,
  'media.maxImageBytes': 10_485_760, // 10 MB
  'media.maxGroupStorageBytes': 1_073_741_824, // 1 GB
};

export interface SeedState {
  groups: Group[];
  memberships: Membership[];
  invites: Invite[];
  notifications: Notification[];
  photos: Photo[];
  rules: GroupRules;
}

export function createSeedState(now = new Date()): SeedState {
  const iso = (offsetHours: number) =>
    new Date(now.getTime() + offsetHours * 3_600_000).toISOString();

  return {
    groups: [
      {
        id: DUMMY_GROUP_IDS.goaTrip,
        name: 'Goa Weekend Trip',
        ownerId: DUMMY_USER_IDS.alice,
        disbandedAt: null,
        createdAt: iso(-240),
        updatedAt: iso(-12),
      },
      {
        id: DUMMY_GROUP_IDS.roommates,
        name: 'Flat 4B Roommates',
        ownerId: DUMMY_USER_IDS.bob,
        disbandedAt: null,
        createdAt: iso(-720),
        updatedAt: iso(-48),
      },
      {
        id: DUMMY_GROUP_IDS.oldHackathon,
        name: '2025 Hackathon Squad',
        ownerId: DUMMY_USER_IDS.alice,
        disbandedAt: iso(-24),
        createdAt: iso(-1440),
        updatedAt: iso(-24),
      },
    ],
    memberships: [
      {
        id: '20000000-0000-4000-8000-000000000001',
        groupId: DUMMY_GROUP_IDS.goaTrip,
        userId: DUMMY_USER_IDS.alice,
        role: 'OWNER',
        joinedAt: iso(-240),
      },
      {
        id: '20000000-0000-4000-8000-000000000002',
        groupId: DUMMY_GROUP_IDS.goaTrip,
        userId: DUMMY_USER_IDS.bob,
        role: 'MEMBER',
        joinedAt: iso(-200),
      },
      {
        id: '20000000-0000-4000-8000-000000000003',
        groupId: DUMMY_GROUP_IDS.roommates,
        userId: DUMMY_USER_IDS.bob,
        role: 'OWNER',
        joinedAt: iso(-720),
      },
      {
        id: '20000000-0000-4000-8000-000000000004',
        groupId: DUMMY_GROUP_IDS.roommates,
        userId: DUMMY_USER_IDS.alice,
        role: 'MEMBER',
        joinedAt: iso(-680),
      },
      {
        id: '20000000-0000-4000-8000-000000000005',
        groupId: DUMMY_GROUP_IDS.oldHackathon,
        userId: DUMMY_USER_IDS.alice,
        role: 'OWNER',
        joinedAt: iso(-1440),
      },
    ],
    invites: [
      {
        id: '30000000-0000-4000-8000-000000000001',
        groupId: DUMMY_GROUP_IDS.goaTrip,
        token: 'goa-join-2026',
        createdBy: DUMMY_USER_IDS.alice,
        email: 'charlie@kokom.local',
        phone: null,
        expiresAt: iso(72),
        maxUses: 5,
        useCount: 1,
        revokedAt: null,
        createdAt: iso(-6),
      },
      {
        id: '30000000-0000-4000-8000-000000000002',
        groupId: DUMMY_GROUP_IDS.roommates,
        token: 'expired-room-link',
        createdBy: DUMMY_USER_IDS.bob,
        email: null,
        phone: '+91-9800000001',
        expiresAt: iso(-12),
        maxUses: 2,
        useCount: 0,
        revokedAt: null,
        createdAt: iso(-100),
      },
      {
        id: '30000000-0000-4000-8000-000000000003',
        groupId: DUMMY_GROUP_IDS.goaTrip,
        token: 'revoked-demo-link',
        createdBy: DUMMY_USER_IDS.alice,
        email: null,
        phone: null,
        expiresAt: iso(48),
        maxUses: 3,
        useCount: 0,
        revokedAt: iso(-2),
        createdAt: iso(-10),
      },
    ],
    notifications: [
      {
        id: '40000000-0000-4000-8000-000000000001',
        userId: DUMMY_USER_IDS.alice,
        groupId: DUMMY_GROUP_IDS.goaTrip,
        title: 'New member joined',
        body: 'Bob joined Goa Weekend Trip.',
        readAt: null,
        createdAt: iso(-20),
      },
      {
        id: '40000000-0000-4000-8000-000000000002',
        userId: DUMMY_USER_IDS.alice,
        groupId: DUMMY_GROUP_IDS.roommates,
        title: 'Expense update',
        body: 'Bob added Internet Bill (dummy notification).',
        readAt: iso(-8),
        createdAt: iso(-16),
      },
      {
        id: '40000000-0000-4000-8000-000000000003',
        userId: DUMMY_USER_IDS.bob,
        groupId: DUMMY_GROUP_IDS.goaTrip,
        title: 'Photo uploaded',
        body: 'Alice added Sunset at Baga Beach to Goa Weekend Trip.',
        readAt: null,
        createdAt: iso(-4),
      },
      {
        id: '40000000-0000-4000-8000-000000000004',
        userId: DUMMY_USER_IDS.charlie,
        groupId: DUMMY_GROUP_IDS.goaTrip,
        title: 'You are invited',
        body: 'Alice invited you to Goa Weekend Trip. Use token: goa-join-2026.',
        readAt: null,
        createdAt: iso(-6),
      },
    ],
    photos: [
      {
        id: '50000000-0000-4000-8000-000000000001',
        groupId: DUMMY_GROUP_IDS.goaTrip,
        uploaderId: DUMMY_USER_IDS.alice,
        objectKey: `groups/${DUMMY_GROUP_IDS.goaTrip}/photos/baga-sunset.jpg`,
        thumbnailKey: `groups/${DUMMY_GROUP_IDS.goaTrip}/thumbs/baga-sunset.webp`,
        mimeType: 'image/jpeg',
        sizeBytes: 2_450_000,
        deletedAt: null,
        createdAt: iso(-18),
        previewUrl: makeSvgPhoto('Baga Sunset', '#0ea5e9', '#f97316'),
      },
      {
        id: '50000000-0000-4000-8000-000000000002',
        groupId: DUMMY_GROUP_IDS.goaTrip,
        uploaderId: DUMMY_USER_IDS.bob,
        objectKey: `groups/${DUMMY_GROUP_IDS.goaTrip}/photos/chapora-fort.png`,
        thumbnailKey: `groups/${DUMMY_GROUP_IDS.goaTrip}/thumbs/chapora-fort.webp`,
        mimeType: 'image/png',
        sizeBytes: 4_120_000,
        deletedAt: null,
        createdAt: iso(-9),
        previewUrl: makeSvgPhoto('Chapora Fort', '#10b981', '#0f766e'),
      },
      {
        id: '50000000-0000-4000-8000-000000000003',
        groupId: DUMMY_GROUP_IDS.roommates,
        uploaderId: DUMMY_USER_IDS.bob,
        objectKey: `groups/${DUMMY_GROUP_IDS.roommates}/photos/balcony.webp`,
        thumbnailKey: `groups/${DUMMY_GROUP_IDS.roommates}/thumbs/balcony.webp`,
        mimeType: 'image/webp',
        sizeBytes: 1_840_000,
        deletedAt: null,
        createdAt: iso(-30),
        previewUrl: makeSvgPhoto('Balcony View', '#6366f1', '#1e293b'),
      },
    ],
    rules: { ...INITIAL_RULES },
  };
}
