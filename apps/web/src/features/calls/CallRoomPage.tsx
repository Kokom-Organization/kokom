import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ConnectionState, Room, RoomEvent, Track, type Participant } from 'livekit-client';
import { useCallApi } from './context.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { callErrorMessage, callServerProblem } from './connection.ts';
import { useSecureApi } from '../secure/api.tsx';
import { callEndMessage } from './status.ts';
import { Avatar } from '../../ui/Avatar.tsx';

type Attachable = NonNullable<ReturnType<Participant['getTrackPublication']>>['track'];
function MediaTrack({ track, muted = false }: { track: Attachable; muted?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!track) return;
    const element = track.attach();
    element.muted = muted;
    if (element instanceof HTMLVideoElement) element.playsInline = true;
    host.current?.appendChild(element);
    return () => {
      track.detach(element);
      element.remove();
    };
  }, [track, muted]);
  return <div ref={host} className={track?.kind === Track.Kind.Audio ? 'cr-audio' : 'cr-video'} />;
}
function ParticipantTile({ participant, local }: { participant: Participant; local: boolean }) {
  const groups = useGroupApi();
  const name = local ? 'You' : participant.name || groups.getUserName(participant.identity);
  const camera = participant.getTrackPublication(Track.Source.Camera),
    microphone = participant.getTrackPublication(Track.Source.Microphone);
  return (
    <article
      className={`cr-person ${participant.isSpeaking ? 'cr-speaking' : ''}`}
      data-testid="participant"
    >
      {camera?.track && !camera.isMuted ? (
        <MediaTrack track={camera.track} muted={local} />
      ) : (
        <div className="cr-person-placeholder">
          <div className="cr-person-avatar">{name.slice(0, 1).toUpperCase()}</div>
          <span>{local ? 'Your camera is off' : 'Camera off'}</span>
        </div>
      )}
      {!local && microphone?.track && <MediaTrack track={microphone.track} />}
      <div className="cr-person-label">
        <span>{name}</span>
        <span className={participant.isMicrophoneEnabled ? 'cr-mic-on' : ''}>
          <Icon name={participant.isMicrophoneEnabled ? 'mic' : 'micOff'} size={15} />
          {participant.isSpeaking
            ? 'Speaking'
            : participant.isMicrophoneEnabled
              ? 'Mic on'
              : 'Muted'}
        </span>
      </div>
    </article>
  );
}
export function CallRoomPage() {
  const queryClient = useQueryClient();
  const location = useLocation(),
    navigate = useNavigate();
  const autoJoinIntent = useRef(Boolean(location.state?.autoJoin)),
    autoJoined = useRef(false);
  const openedAt = useRef(Date.now());
  const [localEndReason, setLocalEndReason] = useState<
    'NO_ANSWER' | 'NOBODY_JOINED' | 'PARTICIPANTS_LEFT' | null
  >(null);
  const { id: groupId = '', callId = '' } = useParams(),
    [search] = useSearchParams();
  const api = useCallApi(),
    groups = useGroupApi();
  const secure = useSecureApi();
  const direct = location.pathname.startsWith('/private/');
  const callState = useQuery({
    queryKey: ['call-room-state', callId, groups.getCurrentUser().id],
    queryFn: () => api.get(callId),
    enabled: Boolean(callId),
    refetchInterval: (query) => (query.state.data?.status === 'ENDED' ? false : 1000),
    refetchIntervalInBackground: true,
  });
  const callBase = `${direct ? '/private' : '/groups'}/${groupId}`;
  const group = useQuery({
    queryKey: ['group', groupId, groups.getCurrentUser().id],
    queryFn: async () =>
      direct
        ? await secure.audience(groupId).then((people) => {
            const peers = people.filter((p) => p.userId !== groups.getCurrentUser().id);
            return {
              name: peers.map((p) => p.name).join(', '),
              avatarUrl: peers[0]?.avatarUrl ?? null,
            };
          })
        : groups.getGroup(groupId),
  });
  useQuery({
    queryKey: ['members', groupId, groups.getCurrentUser().id],
    queryFn: () => groups.listMembers(groupId, undefined, 100),
    enabled: Boolean(groupId) && !direct,
  });
  const roomRef = useRef<Room | null>(null),
    mounted = useRef(true),
    operation = useRef(false);
  const [state, setState] = useState('Ready to join'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [videoAllowed, setVideoAllowed] = useState(search.get('video') === '1');
  const [participants, setParticipants] = useState<Participant[]>([]),
    [revision, setRevision] = useState(0);
  const [hangingUp, setHangingUp] = useState(false);
  const [ended, setEnded] = useState(false),
    [canPlayAudio, setCanPlayAudio] = useState(true),
    [elapsed, setElapsed] = useState(0);
  const connected = state === ConnectionState.Connected;
  const answered =
    connected && new Set(participants.map((participant) => participant.identity)).size >= 2;
  const hadPeer = useRef(false);
  if (answered || callState.data?.answeredAt) hadPeer.current = true;
  useEffect(() => {
    if (ended || answered || !connected || !hadPeer.current) return;
    const timer = window.setTimeout(() => {
      setLocalEndReason('PARTICIPANTS_LEFT');
      setEnded(true);
      void disconnect().then(() => {
        if (mounted.current) setState('Call ended');
      });
      void callState.refetch();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [answered, connected, ended, callState.data?.answeredAt]);
  useEffect(() => {
    if (!ended) return;
    void queryClient.invalidateQueries({ queryKey: ['calls', groupId] });
    void queryClient.invalidateQueries({ queryKey: ['workspace-calls', groupId] });
    navigate(direct ? `/secure/${groupId}` : `/groups/${groupId}`, { replace: true });
  }, [ended, direct, groupId, navigate, queryClient]);
  const endMessage = callEndMessage(callState.data?.endReason ?? localEndReason);
  const displayStatus =
    ended || callState.data?.status === 'ENDED'
      ? endMessage
      : answered
        ? 'Call connected.'
        : connected
          ? callState.data?.answeredAt
            ? 'Waiting for participants…'
            : 'Ringing...'
          : autoJoinIntent.current
            ? 'Calling...'
            : state;
  useEffect(() => {
    if (callState.data?.status !== 'ENDED') return;
    setEnded(true);
    void disconnect().then(() => {
      if (mounted.current) setState('Call ended');
    });
  }, [callState.data?.status]);
  useEffect(() => {
    if (ended || answered || callState.data?.answeredAt) return;
    const deadline =
      (callState.data?.createdAt ? Date.parse(callState.data.createdAt) : openedAt.current) + 30000;
    const timer = window.setTimeout(
      () => {
        setLocalEndReason(
          connected || callState.data?.participants.length ? 'NO_ANSWER' : 'NOBODY_JOINED',
        );
        setEnded(true);
        void disconnect().then(() => {
          if (mounted.current) setState('Call ended');
        });
        void callState.refetch();
      },
      Math.max(0, deadline - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [callId, callState.data?.createdAt, callState.data?.answeredAt, answered, connected, ended]);
  const reconnecting =
    state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting;
  const local = roomRef.current?.localParticipant;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const room = roomRef.current;
      roomRef.current = null;
      room?.removeAllListeners();
      void room?.disconnect();
    };
  }, [callId]);
  useEffect(() => {
    if (!answered) return;
    const started = callState.data?.answeredAt ? Date.parse(callState.data.answeredAt) : Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [answered, callState.data?.answeredAt]);
  async function action(fn: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (error) {
      if (mounted.current) setError(callErrorMessage(error));
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function join(enableMicrophone = false) {
    const prior = roomRef.current;
    prior?.removeAllListeners();
    await prior?.disconnect();
    setParticipants([]);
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
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ConnectionQualityChanged,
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
      const payload = JSON.parse(
        atob(access.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
      );
      setVideoAllowed(
        Array.isArray(payload.video?.canPublishSources) &&
          payload.video.canPublishSources.includes('camera'),
      );
      if (!mounted.current || roomRef.current !== room) return;
      const problem = callServerProblem(access.serverUrl, window.location.href);
      if (problem) throw new Error(problem);
      await room.connect(access.serverUrl, access.token, {
        websocketTimeout: 15000,
        peerConnectionTimeout: 20000,
      });
      if (!mounted.current || roomRef.current !== room) {
        await room.disconnect();
        return;
      }
      sync();
      setState(ConnectionState.Connected);
      if (enableMicrophone) {
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          sync();
        } catch (error) {
          if (mounted.current) setError(callErrorMessage(error));
        }
      }
    } catch (error) {
      room.removeAllListeners();
      await room.disconnect();
      if (mounted.current && roomRef.current === room) {
        roomRef.current = null;
        setParticipants([]);
        setState('Unable to connect');
      }
      throw error;
    }
  }
  async function disconnect() {
    const room = roomRef.current;
    roomRef.current = null;
    room?.removeAllListeners();
    await room?.disconnect();
    setParticipants([]);
  }
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || !autoJoinIntent.current || autoJoined.current || api.preview) return;
      autoJoined.current = true;
      navigate(location.pathname + location.search, { replace: true, state: null });
      void action(() => join(true));
    });
    return () => {
      cancelled = true;
    };
  }, [callId, navigate]);
  const time = `${Math.floor(elapsed / 60)
    .toString()
    .padStart(2, '0')}:${(elapsed % 60).toString().padStart(2, '0')}`;
  return (
    <section className="cr-room" data-revision={revision}>
      <header className="cr-header">
        <Link to={`${callBase}/calls`} className="cr-back" aria-label="Back to call history">
          ←
        </Link>
        <div>
          <p>{group.data?.name ?? 'Your group'}</p>
          <h1>{videoAllowed ? 'Video call' : 'Audio call'}</h1>
        </div>
        <div className={`cr-status ${connected ? 'is-connected' : ''}`}>
          <span />
          <span role="status">{displayStatus}</span>
        </div>
        {answered && <span className="cr-timer">{time}</span>}
      </header>
      <div className="cr-body">
        <div className="cr-stage">
          {participants.length > 0 && (answered || local?.isCameraEnabled) ? (
            <div className="cr-grid" data-count={participants.length}>
              {participants.map((participant) => (
                <ParticipantTile
                  key={participant.identity}
                  participant={participant}
                  local={participant === local}
                />
              ))}
            </div>
          ) : (
            <div className="cr-welcome">
              <div className="cr-orbit">
                <span />
                <span />
                <div>
                  {group.data && 'avatarUrl' in group.data && group.data.avatarUrl ? (
                    <Avatar
                      image={group.data.avatarUrl as string}
                      name={group.data.name}
                      className="cr-call-avatar"
                    />
                  ) : (
                    <Icon name={videoAllowed ? 'video' : 'call'} size={44} />
                  )}
                </div>
              </div>
              <h2>{ended ? endMessage : (group.data?.name ?? 'Your group')}</h2>
              <p>
                {ended
                  ? 'Your call has ended. Head back to your group to keep the conversation going.'
                  : displayStatus}
              </p>
              {!ended && !connected && !autoJoinIntent.current && (
                <>
                  <button
                    className="cr-join"
                    disabled={busy || api.preview || reconnecting}
                    onClick={() => void action(join)}
                  >
                    <Icon name={videoAllowed ? 'video' : 'call'} />
                    {busy ? 'Connecting…' : 'Join room'}
                  </button>
                  <small>
                    {autoJoinIntent.current
                      ? 'Your microphone turns on after connecting. Your camera stays off.'
                      : 'Join privately. Your microphone and camera start off.'}
                  </small>
                </>
              )}
              {ended && (
                <Link className="cr-join" to={direct ? `/secure/${groupId}` : `/groups/${groupId}`}>
                  Back to group
                </Link>
              )}
            </div>
          )}
          {connected && participants.length === 1 && !ended && (
            <div className="cr-waiting">
              <span className="cr-wait-dot" />
              {callState.data?.answeredAt
                ? 'Waiting for someone to reconnect…'
                : 'Waiting for someone to answer'}
            </div>
          )}
          {reconnecting && <p className="cr-waiting">Reconnecting to your conversation…</p>}
          {error && (
            <div className="cr-error" role="alert">
              <strong>{connected ? 'Device needs attention' : 'We couldn’t connect'}</strong>
              <p>{error}</p>
              {!connected && (
                <span>After the host updates the setup, press Join room to retry.</span>
              )}
            </div>
          )}
          {api.preview && (
            <p className="cr-error">
              Demo mode previews the room. Live audio and video require real API mode.
            </p>
          )}
          <div className="cr-overlay-controls" role="group" aria-label="Call controls">
            <div className="cr-device-controls">
              <button
                className={`cr-control ${local?.isMicrophoneEnabled ? 'is-on' : ''}`}
                disabled={!connected || busy}
                aria-label={local?.isMicrophoneEnabled ? 'Mute microphone' : 'Enable microphone'}
                aria-pressed={Boolean(local?.isMicrophoneEnabled)}
                onClick={() =>
                  void action(async () => {
                    await local?.setMicrophoneEnabled(!local.isMicrophoneEnabled);
                    setRevision((n) => n + 1);
                  })
                }
              >
                <span>
                  <Icon name={local?.isMicrophoneEnabled ? 'mic' : 'micOff'} size={23} />
                </span>
              </button>
              {videoAllowed && (
                <button
                  className={`cr-control ${local?.isCameraEnabled ? 'is-on' : ''}`}
                  disabled={!connected || busy}
                  aria-label={local?.isCameraEnabled ? 'Turn camera off' : 'Enable camera'}
                  aria-pressed={Boolean(local?.isCameraEnabled)}
                  onClick={() =>
                    void action(async () => {
                      await local?.setCameraEnabled(!local.isCameraEnabled);
                      setRevision((n) => n + 1);
                    })
                  }
                >
                  <span>
                    <Icon name={local?.isCameraEnabled ? 'video' : 'videoOff'} size={23} />
                  </span>
                </button>
              )}
              {connected && !canPlayAudio && (
                <button
                  className="cr-control"
                  aria-label="Enable speaker audio"
                  onClick={() =>
                    void action(async () => {
                      await roomRef.current?.startAudio();
                      setCanPlayAudio(true);
                    })
                  }
                >
                  <span>
                    <Icon name="speaker" size={23} />
                  </span>
                </button>
              )}
            </div>
            {!ended && (
              <button
                className="cr-hangup"
                aria-label="End call"
                title="End call"
                disabled={hangingUp}
                onClick={() => {
                  setHangingUp(true);
                  void api
                    .end(callId)
                    .then(async () => {
                      await disconnect();
                      setEnded(true);
                    })
                    .catch((error) => {
                      if (mounted.current) setError(callErrorMessage(error));
                    })
                    .finally(() => {
                      if (mounted.current) setHangingUp(false);
                    });
                }}
              >
                <Icon name="call" size={25} />
              </button>
            )}
          </div>
        </div>
        <aside className="cr-sidebar">
          <div className="cr-sidebar-title">
            <h2>In this call</h2>
            <span>{participants.length}</span>
          </div>
          {participants.length ? (
            participants.map((participant) => (
              <div className="cr-roster" key={participant.identity}>
                <span className="cr-roster-avatar">
                  {participant === local
                    ? 'Y'
                    : (participant.name || groups.getUserName(participant.identity)).slice(0, 1)}
                </span>
                <div>
                  <strong>
                    {participant === local
                      ? 'You'
                      : participant.name || groups.getUserName(participant.identity)}
                  </strong>
                  <small>
                    {participant.isSpeaking
                      ? 'Speaking now'
                      : participant.isMicrophoneEnabled
                        ? 'Microphone on'
                        : 'Microphone off'}
                  </small>
                </div>
                <Icon name={participant.isMicrophoneEnabled ? 'mic' : 'micOff'} size={17} />
              </div>
            ))
          ) : (
            <p className="cr-roster-empty">Your people will appear here once you join.</p>
          )}
          <div className="cr-tip">
            <Icon name="spark" />
            <strong>Your space to catch up.</strong>
            <p>
              {videoAllowed
                ? 'Turn on your camera when you’re ready. You can mute or leave at any time.'
                : 'This is an audio-only room. Start a video call from Call history to use cameras.'}
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}
