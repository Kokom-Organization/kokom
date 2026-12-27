import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../../groups/context.tsx';
import { LocationErrorBanner } from '../components/LocationErrorBanner.tsx';
import { LocationMap } from '../components/LocationMap.tsx';
import { useLocationApi } from '../context.tsx';

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      reject(new Error('Location needs a secure connection. Open this app on localhost or HTTPS.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      () =>
        reject(
          new Error(
            'Could not get your location. Allow location access in your browser and try again.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  });
}

export function LocationMapPage({
  currentUserId,
  embedded = false,
  readOnly = false,
}: {
  currentUserId: string;
  embedded?: boolean;
  readOnly?: boolean;
}) {
  const { id: groupId = '' } = useParams();
  const api = useLocationApi();
  const groups = useGroupApi();
  const client = useQueryClient();
  const lastSent = useRef(0);
  const [duration, setDuration] = useState('30');
  const [pinDropMode, setPinDropMode] = useState(false);
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const [pinNote, setPinNote] = useState('');
  const [pinMinutes, setPinMinutes] = useState('60');
  const [feedback, setFeedback] = useState('');
  const [gpsError, setGpsError] = useState<unknown>(null);
  const [mapCenter, setMapCenter] = useState<[number, number] | null>(null);
  const group = useQuery({
    queryKey: ['group', groupId, currentUserId],
    queryFn: () => groups.getGroup(groupId),
    enabled: Boolean(groupId),
  });
  const members = useQuery({
    queryKey: ['members', groupId, currentUserId, 'location'],
    queryFn: () => groups.listMembers(groupId, undefined, 100),
    enabled: Boolean(groupId),
  });
  const names = Object.fromEntries(
    (members.data?.items ?? []).map((member) => [member.userId, groups.getUserName(member.userId)]),
  );
  const shareKey = ['location', groupId, 'my-share', currentUserId];
  const share = useQuery({
    queryKey: shareKey,
    queryFn: () => api.getMyShare(groupId),
    enabled: Boolean(groupId),
    refetchInterval: 5000,
  });
  const positions = useQuery({
    queryKey: ['location', groupId, 'positions', currentUserId],
    queryFn: () => api.listPositions(groupId),
    enabled: Boolean(groupId),
    refetchInterval: 10000,
  });
  const pins = useQuery({
    queryKey: ['location', groupId, 'pins', currentUserId],
    queryFn: () => api.listPins(groupId),
    enabled: Boolean(groupId),
    refetchInterval: 10000,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['location', groupId] });
  const expiresAt = share.data?.expiresAt;
  useEffect(() => {
    if (readOnly || !expiresAt || Date.parse(expiresAt) <= Date.now() || !navigator.geolocation)
      return;
    let disposed = false;
    let sending = false;
    const watcher = navigator.geolocation.watchPosition(
      async ({ coords }) => {
        if (
          disposed ||
          sending ||
          Date.now() >= Date.parse(expiresAt) ||
          Date.now() - lastSent.current < 1100
        )
          return;
        lastSent.current = Date.now();
        sending = true;
        try {
          await api.updatePosition(groupId, { lat: coords.latitude, lng: coords.longitude });
          if (!disposed) {
            setGpsError(null);
            await client.invalidateQueries({ queryKey: ['location', groupId, 'positions'] });
          }
        } catch (error) {
          if (!disposed) setGpsError(error);
        } finally {
          sending = false;
        }
      },
      () => {
        if (!disposed)
          setGpsError(
            new Error('Location updates paused. Check your browser location permission.'),
          );
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
    const timer = window.setTimeout(
      () => {
        navigator.geolocation.clearWatch(watcher);
        void client.invalidateQueries({ queryKey: shareKey });
      },
      Math.max(0, Date.parse(expiresAt) - Date.now()),
    );
    return () => {
      disposed = true;
      navigator.geolocation.clearWatch(watcher);
      window.clearTimeout(timer);
    };
  }, [api, groupId, expiresAt, currentUserId, client, readOnly]);
  useEffect(() => {
    setMapCenter(null);
    setDraft(null);
    setPinDropMode(false);
    setFeedback('');
    setGpsError(null);
  }, [groupId]);
  const start = useMutation({
    mutationFn: async () => {
      setGpsError(null);
      const { coords } = await getPosition();
      const window = await api.startSharing(groupId, Number(duration));
      setMapCenter([coords.latitude, coords.longitude]);
      lastSent.current = Date.now();
      await api.updatePosition(groupId, { lat: coords.latitude, lng: coords.longitude });
      client.setQueryData(shareKey, window);
    },
    onSuccess: () => {
      setFeedback('Your location is now shared with this group.');
      void refresh();
    },
    onError: () => {
      void refresh();
    },
  });
  const stop = useMutation({
    mutationFn: () => api.stopSharing(groupId),
    onSuccess: () => {
      client.setQueryData(shareKey, null);
      setFeedback('Location sharing stopped. Your stored position has been cleared.');
      void refresh();
    },
  });
  const createPin = useMutation({
    mutationFn: async () => {
      if (!draft) throw new Error('Choose a spot on the map first.');
      return api.createPin(groupId, {
        ...draft,
        note: pinNote.trim() || undefined,
        expiresAt: new Date(Date.now() + Number(pinMinutes) * 60000).toISOString(),
      });
    },
    onSuccess: () => {
      setDraft(null);
      setPinNote('');
      setPinDropMode(false);
      setFeedback('Meeting pin added.');
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deletePin(id),
    onSuccess: () => {
      setFeedback('Pin removed.');
      void refresh();
    },
  });
  const locate = useMutation({
    mutationFn: getPosition,
    onSuccess: ({ coords }) => {
      setMapCenter([coords.latitude, coords.longitude]);
      setFeedback('Map centered on you. This does not share your location.');
    },
  });
  const items = positions.data?.items ?? [];
  const pinItems = pins.data?.items ?? [];
  const center: [number, number] =
    mapCenter ??
    (items[0]
      ? [items[0].lat, items[0].lng]
      : pinItems[0]
        ? [pinItems[0].lat, pinItems[0].lng]
        : [20.5937, 78.9629]);
  const active = Boolean(expiresAt && Date.parse(expiresAt) > Date.now());
  const pending = start.isPending || stop.isPending;
  function submitPin(event: FormEvent) {
    event.preventDefault();
    createPin.mutate();
  }
  return (
    <section className="kl-page">
      {!embedded && (
        <Link to={`/groups/${groupId}`} className="kg-link kg-small">
          Back to group
        </Link>
      )}
      <div className="kl-header-row">
        <div>
          {embedded ? (
            <h2>Live location</h2>
          ) : (
            <h1>Location - {group.data?.name ?? 'Your group'}</h1>
          )}
          <p className="kl-muted">Find each other and choose a place to meet.</p>
        </div>
        <button
          type="button"
          className="kl-btn kl-btn-secondary"
          disabled={locate.isPending}
          onClick={() => locate.mutate()}
        >
          {locate.isPending ? 'Finding you...' : 'Find my location'}
        </button>
      </div>
      <LocationErrorBanner
        error={
          gpsError ||
          start.error ||
          stop.error ||
          locate.error ||
          createPin.error ||
          remove.error ||
          group.error ||
          positions.error ||
          pins.error ||
          share.error ||
          members.error
        }
      />
      {feedback && (
        <p className="kl-success" role="status">
          {feedback}
        </p>
      )}
      {readOnly ? (
        <Link to={`/groups/${groupId}?attach=location`} className="kg-btn kg-btn-primary">
          Manage location in chat
        </Link>
      ) : (
        <div className="kl-card">
          <div className="kl-header-row">
            <h2>Share with this group</h2>
            <span className={`kl-badge ${active ? 'kl-badge-live' : ''}`}>
              {active
                ? `Sharing until ${new Date(expiresAt!).toLocaleTimeString()}`
                : 'Not sharing'}
            </span>
          </div>
          <p className="kl-muted">
            Only group members can see your position. Updates run while this map is open and stop at
            the selected time. You can stop sharing at any time.
          </p>
          <div className="kl-row">
            <label className="kl-field">
              Share for
              <select value={duration} onChange={(e) => setDuration(e.target.value)}>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="120">2 hours</option>
              </select>
            </label>
            <button
              type="button"
              className="kl-btn"
              disabled={pending || share.isLoading || Boolean(group.data?.disbandedAt)}
              onClick={() => start.mutate()}
            >
              {start.isPending
                ? 'Getting your location...'
                : active
                  ? 'Extend sharing'
                  : 'Share my location'}
            </button>
            <button
              type="button"
              className="kl-btn kl-btn-danger"
              disabled={pending || share.isLoading}
              onClick={() => stop.mutate()}
            >
              {stop.isPending ? 'Stopping...' : 'Stop sharing'}
            </button>
          </div>
          <p className="kl-muted">
            After closing this map, your last position can remain visible until sharing expires. Use
            Stop sharing to clear it now.
          </p>
        </div>
      )}
      {(positions.isLoading || pins.isLoading) && <p role="status">Loading the group map...</p>}
      <LocationMap
        center={center}
        overview={!mapCenter && !items.length && !pinItems.length}
        currentUserId={currentUserId}
        userNames={names}
        positions={items}
        pins={pinItems}
        pinDropMode={pinDropMode}
        draftPin={draft}
        onMapPick={(coords) => setDraft(coords)}
      />
      <div className="kl-grid">
        {!readOnly && (
          <form className="kl-card" onSubmit={submitPin}>
            <h2>Choose a meeting spot</h2>
            <p className="kl-muted">Tap Pick on map, then tap the place where you want to meet.</p>
            <button
              type="button"
              className="kl-btn kl-btn-secondary"
              aria-pressed={pinDropMode}
              onClick={() => setPinDropMode(!pinDropMode)}
            >
              {pinDropMode ? 'Picking a spot - tap the map' : 'Pick on map'}
            </button>
            {draft && <p className="kl-muted">Spot selected on the map.</p>}
            <label className="kl-field">
              Place or directions
              <input
                maxLength={500}
                value={pinNote}
                onChange={(e) => setPinNote(e.target.value)}
                placeholder="Meet at the main gate"
              />
            </label>
            <label className="kl-field">
              Keep pin for
              <select value={pinMinutes} onChange={(e) => setPinMinutes(e.target.value)}>
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="180">3 hours</option>
                <option value="1440">24 hours</option>
              </select>
            </label>
            <button type="submit" className="kl-btn" disabled={!draft || createPin.isPending}>
              {createPin.isPending ? 'Adding...' : 'Add meeting pin'}
            </button>
          </form>
        )}
        <div className="kl-card">
          <h2>Sharing now ({items.length})</h2>
          {!items.length && !positions.isLoading && !positions.error && (
            <p className="kl-muted">No one is sharing yet. Share your location to appear here.</p>
          )}
          <ul className="kl-list">
            {items.map((pos) => (
              <li key={pos.userId} className="kl-list-item">
                <div>
                  <strong>
                    {pos.userId === currentUserId ? 'You' : names[pos.userId] || 'Group member'}
                  </strong>
                  <p className="kl-muted">
                    Updated {new Date(pos.lastUpdated).toLocaleTimeString()}
                  </p>
                </div>
                <button
                  type="button"
                  className="kl-btn kl-btn-secondary"
                  onClick={() => setMapCenter([pos.lat, pos.lng])}
                >
                  Show on map
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="kl-card">
        <h2>Meeting pins ({pinItems.length})</h2>
        {!pinItems.length && !pins.isLoading && !pins.error && (
          <p className="kl-muted">No meeting spots yet. Pick a place on the map to add one.</p>
        )}
        <ul className="kl-list">
          {pinItems.map((pin) => (
            <li key={pin.id} className="kl-list-item">
              <div>
                <strong>{pin.note || 'Meeting spot'}</strong>
                <p className="kl-muted">
                  {names[pin.createdBy] || 'Group member'} - until{' '}
                  {new Date(pin.expiresAt).toLocaleTimeString()}
                </p>
              </div>
              <div className="kl-row">
                <button
                  type="button"
                  className="kl-btn kl-btn-secondary"
                  onClick={() => setMapCenter([pin.lat, pin.lng])}
                >
                  Show on map
                </button>
                {!readOnly && pin.createdBy === currentUserId && (
                  <button
                    type="button"
                    className="kl-btn kl-btn-danger"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(pin.id)}
                  >
                    Remove pin
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
