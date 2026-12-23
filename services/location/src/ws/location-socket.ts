import type { AuthVerifier } from '@kokom/auth-verify';
import type { Server as HttpServer } from 'node:http';
import { createClient } from 'redis';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { LOCATION_CHANNEL_PATTERN } from '../cache/valkey.ts';
import type { GroupClient } from '../clients/group.client.ts';
import type { LocationService } from '../services/location.service.ts';
import type { LocationUpdateEvent } from '../types.ts';

const uuidSchema = z.string().uuid();
const groupRoom = (groupId: string) => `group:${groupId}`;

function extractBearer(authorization?: string): string | undefined {
  if (!authorization) return undefined;
  const parts = authorization.split(' ');
  return parts.length === 2 && parts[0] === 'Bearer' && parts[1] ? parts[1] : undefined;
}

export interface LocationSocketOptions {
  httpServer: HttpServer;
  location: LocationService;
  auth: AuthVerifier;
  groupClient: GroupClient;
  valkeyUrl?: string;
}

export interface LocationSocketHandle {
  io: SocketIOServer;
  close(): Promise<void>;
}

/**
 * Attaches the /ws/location Socket.IO server (Kokom spec v0.3 Section 8 & 12.2).
 * Clients connect with `?groupId=<uuid>` and `auth.accessToken` (or Authorization header).
 * Updates fan out across replicas through Valkey pub/sub channel `location:{groupId}`.
 */
export function attachLocationSocket(options: LocationSocketOptions): LocationSocketHandle {
  const io = new SocketIOServer(options.httpServer, {
    path: '/ws/location',
    cors: { origin: true, credentials: true },
  });

  io.use((socket, next) => {
    void (async () => {
      try {
        const rawGroupId = socket.handshake.query.groupId;
        const parsedGroup = uuidSchema.safeParse(rawGroupId);
        if (!parsedGroup.success) {
          next(new Error('VALIDATION_FAILED'));
          return;
        }
        const token =
          typeof socket.handshake.auth?.accessToken === 'string'
            ? socket.handshake.auth.accessToken
            : extractBearer(socket.handshake.headers.authorization);
        if (!token) {
          next(new Error('UNAUTHORIZED'));
          return;
        }
        const authHeader = `Bearer ${token}`;
        const user = await options.auth.verifyToken(authHeader);
        const membership = await options.groupClient.isMember(
          parsedGroup.data,
          user.id,
          authHeader,
        );
        if (!membership.isMember) {
          next(new Error('FORBIDDEN'));
          return;
        }
        socket.data.user = user;
        socket.data.groupId = parsedGroup.data;
        next();
      } catch {
        next(new Error('UNAUTHORIZED'));
      }
    })();
  });

  io.on('connection', (socket) => {
    const groupId = socket.data.groupId as string;
    void socket.join(groupRoom(groupId));
  });

  let valkeySubscribed = false;
  const emitToGroup = (event: LocationUpdateEvent) => {
    io.to(groupRoom(event.groupId)).emit('location.update', event);
  };

  // Emit locally when Valkey pub/sub isn't active (single-instance dev/test fallback).
  const unsubscribeLocal = options.location.onLocationEvent((event) => {
    if (!valkeySubscribed) emitToGroup(event);
  });

  let subscriber: ReturnType<typeof createClient> | null = null;
  if (options.valkeyUrl) {
    subscriber = createClient({
      url: options.valkeyUrl,
      socket: { connectTimeout: 1000, reconnectStrategy: false },
    });
    subscriber.on('error', () => {});
    void subscriber
      .connect()
      .then(() =>
        subscriber?.pSubscribe(LOCATION_CHANNEL_PATTERN, (message) => {
          try {
            const event = JSON.parse(message) as LocationUpdateEvent;
            if (event.groupId) emitToGroup(event);
          } catch {
            // Ignore malformed external pub/sub payloads.
          }
        }),
      )
      .then(() => {
        valkeySubscribed = true;
      })
      .catch(() => {
        valkeySubscribed = false;
      });
  }

  return {
    io,
    async close() {
      unsubscribeLocal();
      if (subscriber?.isOpen) {
        await subscriber.pUnsubscribe(LOCATION_CHANNEL_PATTERN).catch(() => undefined);
        subscriber.destroy();
      }
      await new Promise<void>((resolve) => {
        void io.close(() => resolve());
      });
    },
  };
}
