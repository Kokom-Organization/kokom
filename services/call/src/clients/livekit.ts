import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver } from 'livekit-server-sdk';
import type { Config } from '../config.ts';
export function createLiveKit(config: Config) {
  const client = new RoomServiceClient(
    config.LIVEKIT_URL,
    config.LIVEKIT_API_KEY,
    config.LIVEKIT_API_SECRET,
    { requestTimeout: 10 },
  );
  const receiver = new WebhookReceiver(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  return {
    async create(name: string, maxParticipants: number, seconds: number) {
      const room = await client.createRoom({
        name,
        maxParticipants,
        emptyTimeout: Math.min(seconds, 120),
        departureTimeout: 30,
      });
      return room.sid;
    },
    async token(room: string, identity: string, video: boolean, seconds: number) {
      const token = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
        identity,
        ttl: seconds,
      });
      token.addGrant({
        roomJoin: true,
        room,
        canSubscribe: true,
        canPublish: true,
        canPublishData: false,
        canPublishSources: video
          ? [TrackSource.MICROPHONE, TrackSource.CAMERA]
          : [TrackSource.MICROPHONE],
      });
      return token.toJwt();
    },
    remove: (room: string, identity: string) => client.removeParticipant(room, identity),
    delete: (room: string) => client.deleteRoom(room),
    participants: (room: string) => client.listParticipants(room),
    ready: () => client.listRooms(),
    receive: (body: string, authorization?: string) => receiver.receive(body, authorization),
  };
}
export type Media = ReturnType<typeof createLiveKit>;
export function isMissing(error: unknown) {
  return Boolean(
    error && typeof error === 'object' && 'code' in error && error.code === 'not_found',
  );
}
