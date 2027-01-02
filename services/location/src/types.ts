export interface LocationShareEntity {
  id: string;
  groupId: string;
  userId: string;
  startedAt: Date;
  expiresAt: Date;
  stoppedAt: Date | null;
  lastLat: number | null;
  lastLng: number | null;
  lastAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PinEntity {
  id: string;
  groupId: string;
  createdBy: string;
  lat: number;
  lng: number;
  note: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShareWindowDto {
  startedAt: string;
  expiresAt: string;
}

export interface MemberPositionDto {
  userId: string;
  lat: number;
  lng: number;
  lastUpdated: string;
  startedAt: string;
  expiresAt: string;
}

export interface PinDto {
  id: string;
  groupId: string;
  createdBy: string;
  lat: number;
  lng: number;
  note: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export interface LocationUpdateEvent {
  type: 'POSITION' | 'STOPPED';
  groupId: string;
  userId: string;
  lat?: number;
  lng?: number;
  lastUpdated: string;
}

export function toPinDto(pin: PinEntity): PinDto {
  return {
    id: pin.id,
    groupId: pin.groupId,
    createdBy: pin.createdBy,
    lat: pin.lat,
    lng: pin.lng,
    note: pin.note,
    expiresAt: pin.expiresAt.toISOString(),
    createdAt: pin.createdAt.toISOString(),
    updatedAt: pin.updatedAt.toISOString(),
  };
}
