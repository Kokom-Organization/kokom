import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DUMMY_GROUP_IDS } from '../../groups/dummy-data.ts';
import { useGroupApi } from '../../groups/context.tsx';
import { LocationErrorBanner } from '../components/LocationErrorBanner.tsx';
import { LocationMap } from '../components/LocationMap.tsx';
import { useLocationApi } from '../context.tsx';
import { DEFAULT_MAP_CENTER } from '../dummy-data.ts';

export function LocationMapPage({ currentUserId }: { currentUserId: string }) {
  const { id } = useParams();
  const groupId = id ?? DUMMY_GROUP_IDS.goaTrip;
  const center = DEFAULT_MAP_CENTER[groupId] ?? [15.5494, 73.7535];

  const api = useLocationApi();
  const groups = useGroupApi();
  const members = useQuery({
    queryKey: ['members', groupId, currentUserId],
    queryFn: () => groups.listMembers(groupId, undefined, 100),
  });
  const userNames: Record<string, string> = Object.fromEntries(
    (members.data?.items ?? []).map((member) => [member.userId, groups.getUserName(member.userId)]),
  );
  const queryClient = useQueryClient();

  const [durationMinutes, setDurationMinutes] = useState('30');
  const [myLat, setMyLat] = useState(String(center[0]));
  const [myLng, setMyLng] = useState(String(center[1]));
  const [pinDropMode, setPinDropMode] = useState(false);
  const [pinLat, setPinLat] = useState(String(Number((center[0] + 0.002).toFixed(5))));
  const [pinLng, setPinLng] = useState(String(Number((center[1] + 0.002).toFixed(5))));
  const [pinNote, setPinNote] = useState('');
  const [pinMinutes, setPinMinutes] = useState('60');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  const shareQuery = useQuery({
    queryKey: ['location', groupId, 'my-share', currentUserId],
    queryFn: () => api.getMyShare(groupId),
  });
  const positionsQuery = useQuery({
    queryKey: ['location', groupId, 'positions'],
    queryFn: () => api.listPositions(groupId),
  });
  const pinsQuery = useQuery({
    queryKey: ['location', groupId, 'pins'],
    queryFn: () => api.listPins(groupId),
  });

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ['location', groupId] });
  }

  async function handleStartSharing(event: FormEvent) {
    event.preventDefault();
    setActionError(null);
    setFeedback(null);
    try {
      const windowInfo = await api.startSharing(groupId, Number(durationMinutes));
      setFeedback(
        `Sharing started until ${new Date(windowInfo.expiresAt).toLocaleTimeString()}. Send a position to appear on the map.`,
      );
      await refresh();
    } catch (err) {
      setActionError(err);
    }
  }

  async function handleStopSharing() {
    setActionError(null);
    setFeedback(null);
    try {
      await api.stopSharing(groupId);
      setFeedback('Stopped sharing and cleared your stored coordinates.');
      await refresh();
    } catch (err) {
      setActionError(err);
    }
  }

  async function handleSendPosition(coords: { lat: number; lng: number }) {
    setActionError(null);
    setFeedback(null);
    try {
      await api.updatePosition(groupId, coords);
      setMyLat(String(coords.lat));
      setMyLng(String(coords.lng));
      setFeedback(`Updated position to ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}.`);
      await refresh();
    } catch (err) {
      setActionError(err);
    }
  }

  async function handleCreatePin(event: FormEvent) {
    event.preventDefault();
    setActionError(null);
    setFeedback(null);
    try {
      const expiresAt = new Date(Date.now() + Number(pinMinutes) * 60_000).toISOString();
      await api.createPin(groupId, {
        lat: Number(pinLat),
        lng: Number(pinLng),
        note: pinNote || undefined,
        expiresAt,
      });
      setPinNote('');
      setPinDropMode(false);
      setFeedback('Pin dropped on the map.');
      await refresh();
    } catch (err) {
      setActionError(err);
    }
  }

  async function handleDeletePin(pinId: string) {
    setActionError(null);
    setFeedback(null);
    try {
      await api.deletePin(pinId);
      setFeedback('Pin deleted.');
      await refresh();
    } catch (err) {
      setActionError(err);
    }
  }

  const parsedPinLat = Number(pinLat);
  const parsedPinLng = Number(pinLng);
  const draftPin =
    pinDropMode && Number.isFinite(parsedPinLat) && Number.isFinite(parsedPinLng)
      ? { lat: parsedPinLat, lng: parsedPinLng }
      : null;

  return (
    <section className="kl-page">
      <div className="kl-header-row">
        <div>
          <h1>Live Location Map</h1>
          <p className="kl-muted">
            Group: <code>{groupId}</code> ·{' '}
            <Link to={`/groups/${DUMMY_GROUP_IDS.goaTrip}/location`}>Goa Trip</Link> ·{' '}
            <Link to={`/groups/${DUMMY_GROUP_IDS.roommates}/location`}>Roommates</Link>
          </p>
        </div>
        <div className="kl-legend">
          <span>
            <span className="kl-dot kl-dot-me" />
            You
          </span>
          <span>
            <span className="kl-dot kl-dot-member" />
            Sharing members
          </span>
          <span>
            <span className="kl-dot kl-dot-pin" />
            Pins
          </span>
        </div>
      </div>

      <LocationErrorBanner
        error={actionError || shareQuery.error || positionsQuery.error || pinsQuery.error}
      />
      {feedback && <div className="kl-success">{feedback}</div>}

      <LocationMap
        center={center}
        currentUserId={currentUserId}
        userNames={userNames}
        positions={positionsQuery.data?.items ?? []}
        pins={pinsQuery.data?.items ?? []}
        pinDropMode={pinDropMode}
        draftPin={draftPin}
        onMapPick={({ lat, lng }) => {
          setPinLat(String(lat));
          setPinLng(String(lng));
        }}
      />

      <div className="kl-grid">
        <div className="kl-card">
          <div className="kl-header-row">
            <h2>Share My Location</h2>
            {shareQuery.data ? (
              <span className="kl-badge kl-badge-live">
                LIVE until {new Date(shareQuery.data.expiresAt).toLocaleTimeString()}
              </span>
            ) : (
              <span className="kl-badge">Not sharing</span>
            )}
          </div>

          <form className="kl-row" onSubmit={handleStartSharing}>
            <div className="kl-field">
              <label htmlFor="kl-duration">Duration (min)</label>
              <select
                id="kl-duration"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
              >
                <option value="15">15 min</option>
                <option value="30">30 min</option>
                <option value="60">60 min</option>
                <option value="120">2 hours</option>
                <option value="1440">24 hours</option>
              </select>
            </div>
            <button type="submit" className="kl-btn">
              Start sharing
            </button>
            <button
              type="button"
              className="kl-btn kl-btn-danger"
              disabled={!shareQuery.data}
              onClick={handleStopSharing}
            >
              Stop sharing
            </button>
          </form>

          <div className="kl-row">
            <div className="kl-field">
              <label htmlFor="kl-my-lat">My lat</label>
              <input id="kl-my-lat" value={myLat} onChange={(e) => setMyLat(e.target.value)} />
            </div>
            <div className="kl-field">
              <label htmlFor="kl-my-lng">My lng</label>
              <input id="kl-my-lng" value={myLng} onChange={(e) => setMyLng(e.target.value)} />
            </div>
            <button
              type="button"
              className="kl-btn kl-btn-secondary"
              disabled={!shareQuery.data}
              onClick={() => handleSendPosition({ lat: Number(myLat), lng: Number(myLng) })}
            >
              Update position
            </button>
          </div>
          <p className="kl-muted">
            Tip: Click{' '}
            <button
              type="button"
              className="kl-btn kl-btn-secondary"
              disabled={!shareQuery.data}
              onClick={() =>
                handleSendPosition({
                  lat: Number((Number(myLat) + (Math.random() - 0.5) * 0.004).toFixed(5)),
                  lng: Number((Number(myLng) + (Math.random() - 0.5) * 0.004).toFixed(5)),
                })
              }
            >
              Simulate step
            </button>{' '}
            to move your marker on the map.
          </p>
        </div>

        <form className="kl-card" onSubmit={handleCreatePin}>
          <div className="kl-header-row">
            <h2>Drop a Pin</h2>
            <button
              type="button"
              className={`kl-btn ${pinDropMode ? '' : 'kl-btn-secondary'}`}
              onClick={() => setPinDropMode((prev) => !prev)}
            >
              {pinDropMode ? 'Click map to pick…' : 'Pick on map'}
            </button>
          </div>
          <div className="kl-row">
            <div className="kl-field">
              <label htmlFor="kl-pin-lat">Lat</label>
              <input
                id="kl-pin-lat"
                required
                value={pinLat}
                onChange={(e) => setPinLat(e.target.value)}
              />
            </div>
            <div className="kl-field">
              <label htmlFor="kl-pin-lng">Lng</label>
              <input
                id="kl-pin-lng"
                required
                value={pinLng}
                onChange={(e) => setPinLng(e.target.value)}
              />
            </div>
            <div className="kl-field">
              <label htmlFor="kl-pin-exp">Expires</label>
              <select
                id="kl-pin-exp"
                value={pinMinutes}
                onChange={(e) => setPinMinutes(e.target.value)}
              >
                <option value="30">30 min</option>
                <option value="60">1 hour</option>
                <option value="180">3 hours</option>
                <option value="1440">24 hours</option>
              </select>
            </div>
          </div>
          <div className="kl-field">
            <label htmlFor="kl-pin-note">Note (optional)</label>
            <input
              id="kl-pin-note"
              value={pinNote}
              onChange={(e) => setPinNote(e.target.value)}
              placeholder="e.g. Meet at the main gate"
            />
          </div>
          <button type="submit" className="kl-btn">
            Drop pin
          </button>
        </form>
      </div>

      <div className="kl-grid">
        <div className="kl-card">
          <h2>Sharing Members ({positionsQuery.data?.items.length ?? 0})</h2>
          <ul className="kl-list">
            {(positionsQuery.data?.items ?? []).map((pos) => (
              <li key={pos.userId} className="kl-list-item">
                <div>
                  <strong>{userNames[pos.userId] ?? groups.getUserName(pos.userId)}</strong>
                  <div className="kl-muted">
                    {pos.lat.toFixed(5)}, {pos.lng.toFixed(5)} · updated{' '}
                    {new Date(pos.lastUpdated).toLocaleTimeString()}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="kl-card">
          <h2>Active Pins ({pinsQuery.data?.items.length ?? 0})</h2>
          <ul className="kl-list">
            {(pinsQuery.data?.items ?? []).map((pin) => (
              <li key={pin.id} className="kl-list-item">
                <div>
                  <strong>{pin.note ?? 'Pinned spot'}</strong>
                  <div className="kl-muted">
                    by {userNames[pin.createdBy] ?? groups.getUserName(pin.createdBy)} ·{' '}
                    {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)} · expires{' '}
                    {new Date(pin.expiresAt).toLocaleTimeString()}
                  </div>
                </div>
                <button
                  type="button"
                  className="kl-btn kl-btn-secondary"
                  onClick={() => handleDeletePin(pin.id)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
