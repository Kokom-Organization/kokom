import type { PageResult } from '../groups/types.ts';
export type Call = {
  id: string;
  groupId: string;
  roomName: string;
  videoEnabled: boolean;
  status: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  expiresAt: string;
  eventId?: string | null;
  participants: { id: string; userId: string; joinedAt: string; leftAt: string | null }[];
};
export type StartedCall = {
  callId: string;
  roomName: string;
  status: string;
  videoEnabled: boolean;
};
export interface CallApi {
  preview: boolean;
  start(groupId: string, video: boolean, eventId?: string): Promise<StartedCall>;
  token(id: string): Promise<{
    token: string;
    serverUrl: string;
    roomName: string;
    callId: string;
    expiresAt: string;
  }>;
  leave(id: string): Promise<void>;
  end(id: string): Promise<void>;
  history(groupId: string, cursor?: string): Promise<PageResult<Call>>;
}
