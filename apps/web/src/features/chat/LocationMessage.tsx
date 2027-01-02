import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Icon } from '../../ui/Icon.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { useLocationApi } from '../location/context.tsx';
import { useLiveLocation } from '../location/useLiveLocation.ts';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import type { Message } from './api.tsx';
import './location-message.css';

const PreviewMap = lazy(() => import('./LocationPreviewMap.tsx'));

export function LocationMessage({ message }: { message: Message }) {
  const api = useLocationApi();
  const groups = useGroupApi();
  const userId = groups.getCurrentUser().id;
  const own = userId === message.senderId;
  const client = useQueryClient();
  const [now, setNow] = useState(Date.now);
  const [notice, setNotice] = useState('');
  const wasLive = useRef(false);
  const groupId = message.groupId;
  const positions = useQuery({
    queryKey: ['location', groupId, 'positions', userId],
    queryFn: () => api.listPositions(groupId),
    refetchInterval: 5000,
    staleTime: 3000,
    gcTime: 0,
  });
  const pins = useQuery({
    queryKey: ['location', groupId, 'pins', userId],
    queryFn: () => api.listPins(groupId),
    refetchInterval: 10000,
    gcTime: 0,
  });
  const myShareKey = ['location', groupId, 'my-share', userId];
  const myShare = useQuery({
    queryKey: myShareKey,
    queryFn: () => api.getMyShare(groupId),
    enabled: own,
    refetchInterval: 5000,
  });
  const created = Date.parse(message.createdAt);
  const currentPositions = !positions.isError
    ? (positions.data?.items ?? []).filter(
        (position) =>
          Number.isFinite(position.lat) &&
          Number.isFinite(position.lng) &&
          (!position.expiresAt || Date.parse(position.expiresAt) > now),
      )
    : [];
  const sender = currentPositions.find(
    (position) =>
      position.userId === message.senderId &&
      (!position.startedAt || Date.parse(position.startedAt) <= created),
  );
  const shareWindow =
    own &&
    myShare.data &&
    Date.parse(myShare.data.startedAt) <= created &&
    Date.parse(myShare.data.expiresAt) > now
      ? myShare.data
      : undefined;
  const live = Boolean(sender || shareWindow);
  if (live) wasLive.current = true;
  const expiresAt = sender?.expiresAt ?? shareWindow?.expiresAt;
  const startedAt = sender?.startedAt ?? shareWindow?.startedAt;
  const broadcastError = useLiveLocation(
    groupId,
    userId,
    shareWindow?.expiresAt ?? sender?.expiresAt,
    own && live,
  );
  useEffect(() => {
    if (!expiresAt) return;
    const timer = globalThis.setInterval(() => setNow(Date.now()), 1000);
    return () => globalThis.clearInterval(timer);
  }, [expiresAt]);
  const stop = useMutation({
    mutationFn: () => api.stopSharing(groupId),
    onSuccess: () => {
      client.setQueryData(myShareKey, null);
      client.setQueryData(
        ['location', groupId, 'positions', userId],
        (previous: { items: typeof currentPositions; nextCursor: string | null } | undefined) =>
          previous
            ? { ...previous, items: previous.items.filter((item) => item.userId !== userId) }
            : previous,
      );
      setNotice('Location sharing stopped.');
      void client.invalidateQueries({ queryKey: ['location', groupId] });
    },
  });
  const preview = sender ? [sender] : !wasLive.current ? currentPositions : [];
  const previewPins =
    !wasLive.current && !pins.isError
      ? (pins.data?.items ?? []).filter((pin) => Date.parse(pin.expiresAt) > now)
      : [];
  const minutes =
    expiresAt && startedAt
      ? Math.max(1, Math.round((Date.parse(expiresAt) - Date.parse(startedAt)) / 60000))
      : undefined;
  const duration = minutes
    ? minutes >= 60 && minutes % 60 === 0
      ? `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`
      : `${minutes} minutes`
    : '';
  const label = live
    ? `Live location${duration ? ` · ${duration}` : ''}`
    : wasLive.current
      ? 'Location sharing ended'
      : 'Shared group map';
  return (
    <article
      className={`chat-location-card${live ? ' is-live' : ''}`}
      aria-label="Shared location card"
    >
      <div className="chat-location-preview" role="region" aria-label="Shared location map preview">
        {preview.length > 0 || previewPins.length > 0 ? (
          <Suspense
            fallback={
              <div className="chat-location-map-placeholder">
                <Icon name="map" size={36} />
                <span>Loading map…</span>
              </div>
            }
          >
            <PreviewMap positions={preview} pins={previewPins} />
          </Suspense>
        ) : (
          <div className="chat-location-map-placeholder">
            <Icon name="map" size={38} />
            <span>
              {positions.isPending
                ? 'Loading map…'
                : live
                  ? 'Waiting for a location update'
                  : 'Open the group map'}
            </span>
          </div>
        )}
        {sender && (
          <span className="chat-location-avatar" aria-label={`${message.senderName}'s location`}>
            {message.senderName.charAt(0).toUpperCase()}
            <i />
          </span>
        )}
        <Link
          to={`/groups/${groupId}/location`}
          className="chat-location-map-link"
          aria-label="Open shared location map"
        />
        <span className="chat-location-badge">
          <Icon name={live ? 'map' : 'groups'} size={12} />
          {live ? 'LIVE' : 'GROUP MAP'}
        </span>
      </div>
      <div className="chat-location-info">
        <span className="chat-location-status-icon">
          <Icon name="map" size={21} />
        </span>
        <div>
          <strong>{label}</strong>
          <span>
            {live && expiresAt
              ? `Until ${new Date(expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'Only visible to this group'}
          </span>
        </div>
      </div>
      <ErrorBanner
        error={positions.error || pins.error || myShare.error || stop.error || broadcastError}
      />
      {notice && (
        <p className="chat-location-notice" role="status">
          {notice}
        </p>
      )}
      <footer>
        <Link to={`/groups/${groupId}/location`}>
          View map <Icon name="arrow" size={14} />
        </Link>
        {own && live && (
          <button type="button" disabled={stop.isPending} onClick={() => stop.mutate()}>
            {stop.isPending ? 'Stopping…' : 'Stop sharing'}
          </button>
        )}
      </footer>
    </article>
  );
}
