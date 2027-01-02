export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RULE_VIOLATION'
  | 'FEATURE_DISABLED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export class LocationApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, status: number, message: string) {
    super(message);
    this.name = 'LocationApiError';
    this.code = code;
    this.status = status;
  }
}

export interface ShareWindow {
  startedAt: string;
  expiresAt: string;
}

export interface MemberPosition {
  userId: string;
  lat: number;
  lng: number;
  lastUpdated: string;
  startedAt?: string;
  expiresAt?: string;
}

export interface Pin {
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

export interface CreatePinInput {
  lat: number;
  lng: number;
  note?: string;
  expiresAt: string;
}

export interface LocationApi {
  getFeatureLocation(): boolean;
  setFeatureLocation(enabled: boolean): void;
  getMyShare(groupId: string): Promise<ShareWindow | null>;
  startSharing(groupId: string, durationMinutes: number): Promise<ShareWindow>;
  stopSharing(groupId: string): Promise<void>;
  updatePosition(groupId: string, coords: { lat: number; lng: number }): Promise<void>;
  listPositions(groupId: string): Promise<PageResult<MemberPosition>>;
  createPin(groupId: string, input: CreatePinInput): Promise<Pin>;
  listPins(groupId: string): Promise<PageResult<Pin>>;
  deletePin(pinId: string): Promise<void>;
}
