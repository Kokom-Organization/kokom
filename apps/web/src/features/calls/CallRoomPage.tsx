import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ConnectionState, Room, RoomEvent, Track, type Participant } from 'livekit-client';
import { useCallApi } from './context.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';

function ParticipantTile({ participant, local }: { participant: Participant; local: boolean }) {
  const groups = useGroupApi(),
    media = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const attachments: {
      element: HTMLMediaElement;
      track: NonNullable<ReturnType<Participant['getTrackPublication']>>['track'];
    }[] = [];
    for (const pub of participant.trackPublications.values()) {
      if (!pub.track || pub.isMuted || (local && pub.kind === Track.Kind.Audio)) continue;
      const element = pub.track.attach();
      if (local) element.muted = true;
      if (element instanceof HTMLVideoElement) element.playsInline = true;
      media.current?.appendChild(element);
      attachments.push({ element, track: pub.track });
    }
    return () => {
      for (const { element, track } of attachments) {
        track?.detach(element);
        element.remove();
      }
    };
  });
  return (
    <article className="km-participant" data-testid="participant">
      <div ref={media} className="km-media" />
      <strong>
        {groups.getUserName(participant.identity)}
        {local ? ' (You)' : ''}
      </strong>
      <p>
        {participant.isMicrophoneEnabled ? 'Microphone on' : 'Microphone off'} ·{' '}
        {participant.isCameraEnabled ? 'Camera on' : 'Camera off'}
      </p>
    </article>
  );
}

export function CallRoomPage() {
  const { id: groupId = '', callId = '' } = useParams(),
    [search] = useSearchParams();
  const api = useCallApi();
  const roomRef = useRef<Room | null>(null),
    mounted = useRef(true),
    operation = useRef(false);
  const [state, setState] = useState('Ready to join'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null);
  const [videoAllowed, setVideoAllowed] = useState(search.get('video') === '1');
  const [participants, setParticipants] = useState<Participant[]>([]),
    [revision, setRevision] = useState(0),
    [confirmEnd, setConfirmEnd] = useState(false);
  const [ended, setEnded] = useState(false),
    [canPlayAudio, setCanPlayAudio] = useState(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      operation.current = false;
      const room = roomRef.current;
      roomRef.current = null;
      if (room) {
        room.removeAllListeners();
        void room.disconnect();
      }
    };
  }, [callId]);
  async function action(fn: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (mounted.current) setError(e);
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function join() {
    const prior = roomRef.current;
    prior?.removeAllListeners();
    await prior?.disconnect();
    setState('Connecting…');
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    const sync = () => {
      if (mounted.current && roomRef.current === room) {
        setParticipants([room.localParticipant, ...room.remoteParticipants.values()]);
        setRevision((n) => n + 1);
        setCanPlayAudio(room.canPlaybackAudio);
      }
    };
    for (const event of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.AudioPlaybackStatusChanged,
    ])
      room.on(event, sync);
    room.on(RoomEvent.ConnectionStateChanged, (value) => {
      if (mounted.current && roomRef.current === room) setState(value);
    });
    room.on(RoomEvent.Disconnected, () => {
      if (mounted.current && roomRef.current === room) {
        setParticipants([]);
        setState('Disconnected');
      }
    });
    try {
      const access = await api.token(callId);
      // Use the server-issued grants to preserve the original mode when reusing a call.
      const payload = JSON.parse(
        atob(access.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
      );
      setVideoAllowed(
        Array.isArray(payload.video?.canPublishSources) &&
          payload.video.canPublishSources.includes('camera'),
      );
      if (!mounted.current || roomRef.current !== room) return;
      await room.connect(access.serverUrl, access.token);
      if (!mounted.current || roomRef.current !== room) {
        await room.disconnect();
        return;
      }
      sync();
      setState(ConnectionState.Connected);
    } catch (e) {
      await room.disconnect();
      if (mounted.current && roomRef.current === room) {
        roomRef.current = null;
        setState('Unable to connect');
      }
      throw e;
    }
  }
  const connected = state === ConnectionState.Connected;
  const local = roomRef.current?.localParticipant;
  return (
    <section className="kg-page km-page" data-revision={revision}>
      <Link to={`/groups/${groupId}/calls`}>← Call history</Link>
      <p className="km-eyebrow">Group conversation</p>
      <h1>{videoAllowed ? 'Video call' : 'Audio call'}</h1>
      <p role="status">{ended ? 'Call ended' : state}</p>
      <ErrorBanner error={error} />
      {api.preview && (
        <p className="kg-alert kg-alert-warn">
          Demo mode does not connect audio or video. Switch to real API mode to use the call.
        </p>
      )}
      {!connected && !ended && (
        <div className="kg-card">
          <p>Join with microphone and camera off. Enable each device when you are ready.</p>
          <button
            className="kg-btn kg-btn-primary"
            disabled={busy || api.preview || state === ConnectionState.Reconnecting}
            onClick={() => void action(join)}
          >
            Join room
          </button>
        </div>
      )}
      <div className="km-participants">
        {participants.map((p) => (
          <ParticipantTile key={p.identity} participant={p} local={p === local} />
        ))}
      </div>
      {connected && (
        <div className="kg-card kg-row">
          <button
            className="kg-btn kg-btn-secondary"
            disabled={busy}
            onClick={() =>
              void action(async () => {
                await local?.setMicrophoneEnabled(!local.isMicrophoneEnabled);
                setRevision((n) => n + 1);
              })
            }
          >
            {local?.isMicrophoneEnabled ? 'Mute microphone' : 'Enable microphone'}
          </button>
          {videoAllowed && (
            <button
              className="kg-btn kg-btn-secondary"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await local?.setCameraEnabled(!local.isCameraEnabled);
                  setRevision((n) => n + 1);
                })
              }
            >
              {local?.isCameraEnabled ? 'Turn camera off' : 'Enable camera'}
            </button>
          )}
          {!canPlayAudio && (
            <button
              className="kg-btn kg-btn-secondary"
              onClick={() =>
                void action(async () => {
                  await roomRef.current?.startAudio();
                  setCanPlayAudio(true);
                })
              }
            >
              Enable speaker audio
            </button>
          )}
        </div>
      )}
      {!ended && (
        <div className="kg-row">
          <button
            className="kg-btn kg-btn-secondary"
            disabled={busy}
            onClick={() =>
              void action(async () => {
                const room = roomRef.current;
                roomRef.current = null;
                room?.removeAllListeners();
                await room?.disconnect();
                setParticipants([]);
                setState('Left call');
                await api.leave(callId);
              })
            }
          >
            Leave call
          </button>
          <button
            className="kg-btn kg-btn-danger"
            disabled={busy}
            onClick={() => setConfirmEnd(true)}
          >
            End for everyone
          </button>
        </div>
      )}
      {confirmEnd && !ended && (
        <div role="alertdialog" aria-label="End call" className="kg-card">
          <p>End this call for every participant?</p>
          <div className="kg-row">
            <button
              className="kg-btn kg-btn-danger"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await api.end(callId);
                  const room = roomRef.current;
                  roomRef.current = null;
                  room?.removeAllListeners();
                  await room?.disconnect();
                  setParticipants([]);
                  setEnded(true);
                  setConfirmEnd(false);
                })
              }
            >
              Confirm end call
            </button>
            <button
              className="kg-btn kg-btn-secondary"
              disabled={busy}
              onClick={() => setConfirmEnd(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
