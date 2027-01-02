import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocationApi } from './context.tsx';
import type { LocationApi } from './types.ts';

type Broadcast = { listeners: Set<(error: unknown) => void>; close: () => void };
const broadcasts = new WeakMap<LocationApi, Map<string, Broadcast>>();

// The map dialog and chat cards share a single GPS watcher for each active session.
export function useLiveLocation(
  groupId: string,
  userId: string,
  expiresAt?: string,
  enabled = true,
) {
  const api = useLocationApi();
  const client = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setError(null);
    if (!enabled || !expiresAt || Date.parse(expiresAt) <= Date.now() || !navigator.geolocation)
      return;
    let sessions = broadcasts.get(api);
    if (!sessions) {
      sessions = new Map();
      broadcasts.set(api, sessions);
    }
    const key = `${groupId}:${userId}:${expiresAt}`;
    let broadcast = sessions.get(key);
    if (!broadcast) {
      const listeners = new Set<(error: unknown) => void>();
      let closed = false;
      let sending = false;
      let lastSent = Date.now();
      let latest: { lat: number; lng: number } | undefined;
      let scheduled: number | undefined;
      const clearScheduled = () => {
        if (scheduled !== undefined) window.clearTimeout(scheduled);
        scheduled = undefined;
      };
      async function publish() {
        if (closed || sending || !latest || Date.now() >= Date.parse(expiresAt!)) return;
        const wait = 1100 - (Date.now() - lastSent);
        if (wait > 0) {
          if (scheduled === undefined)
            scheduled = window.setTimeout(() => {
              scheduled = undefined;
              void publish();
            }, wait);
          return;
        }
        const coords = latest;
        latest = undefined;
        sending = true;
        lastSent = Date.now();
        try {
          await api.updatePosition(groupId, coords);
          if (!closed) {
            listeners.forEach((notify) => notify(null));
            void client.invalidateQueries({ queryKey: ['location', groupId, 'positions'] });
          }
        } catch (cause) {
          if (!closed) listeners.forEach((notify) => notify(cause));
        } finally {
          sending = false;
          if (latest) void publish();
        }
      }
      const watcher = navigator.geolocation.watchPosition(
        ({ coords }) => {
          latest = { lat: coords.latitude, lng: coords.longitude };
          void publish();
        },
        () => {
          if (!closed)
            listeners.forEach((notify) =>
              notify(new Error('Location updates paused. Check your browser location permission.')),
            );
        },
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
      );
      const timer = window.setTimeout(
        () => {
          closed = true;
          clearScheduled();
          navigator.geolocation.clearWatch(watcher);
          void client.invalidateQueries({ queryKey: ['location', groupId] });
        },
        Math.max(0, Date.parse(expiresAt) - Date.now()),
      );
      broadcast = {
        listeners,
        close: () => {
          closed = true;
          clearScheduled();
          navigator.geolocation.clearWatch(watcher);
          window.clearTimeout(timer);
        },
      };
      sessions.set(key, broadcast);
    }
    broadcast.listeners.add(setError);
    return () => {
      broadcast.listeners.delete(setError);
      if (!broadcast.listeners.size) {
        broadcast.close();
        sessions.delete(key);
      }
    };
  }, [api, client, groupId, userId, expiresAt, enabled]);
  return error;
}
