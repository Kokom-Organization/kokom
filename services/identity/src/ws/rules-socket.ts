import type { Server as HttpServer } from 'node:http';
import { createClient } from 'redis';
import { Server as SocketIOServer } from 'socket.io';
import { CHANNELS } from '../cache/valkey.ts';
import { extractBearerToken } from '../http/middleware/auth.ts';
import type { RulesService } from '../services/rules.service.ts';
import type { SigningKeyManager } from '../services/signing-keys.service.ts';

export interface RulesSocketOptions {
  httpServer: HttpServer;
  rules: RulesService;
  keyManager: SigningKeyManager;
  allowTestKey?: boolean;
  valkeyUrl?: string;
}

export interface RulesSocketHandle {
  io: SocketIOServer;
  close(): Promise<void>;
}

/**
 * Attaches the /ws/rules Socket.IO endpoint (Kokom spec v0.3 Section 8 & 12.2).
 * Clients authenticate during the handshake with `auth.accessToken` or an
 * `Authorization: Bearer <token>` header, and receive `rules.updated` events
 * whenever an admin updates a rule (locally or via Valkey pub/sub fan-out).
 */
export function attachRulesSocket(options: RulesSocketOptions): RulesSocketHandle {
  const io = new SocketIOServer(options.httpServer, {
    path: '/ws/rules',
    cors: { origin: true, credentials: true },
  });

  io.use((socket, next) => {
    void (async () => {
      try {
        const authToken =
          typeof socket.handshake.auth?.accessToken === 'string'
            ? socket.handshake.auth.accessToken
            : extractBearerToken(socket.handshake.headers.authorization);
        if (!authToken) {
          next(new Error('UNAUTHORIZED'));
          return;
        }
        const user = await options.keyManager.verifyAccessToken(authToken, options.allowTestKey);
        socket.data.user = user;
        next();
      } catch {
        next(new Error('UNAUTHORIZED'));
      }
    })();
  });

  const unsubscribeLocal = options.rules.onRulesUpdated((event) => {
    io.emit(CHANNELS.rulesUpdated, event);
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
        subscriber?.subscribe(CHANNELS.rulesUpdated, (message) => {
          try {
            io.emit(CHANNELS.rulesUpdated, JSON.parse(message));
          } catch {
            // Ignore malformed external pub/sub payloads.
          }
        }),
      )
      .catch(() => undefined);
  }

  return {
    io,
    async close() {
      unsubscribeLocal();
      if (subscriber?.isOpen) {
        await subscriber.unsubscribe(CHANNELS.rulesUpdated).catch(() => undefined);
        subscriber.destroy();
      }
      await new Promise<void>((resolve) => {
        void io.close(() => resolve());
      });
    },
  };
}
