import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../ui/Icon.tsx';

function RecordingWaveform({ stream }: { stream: MediaStream }) {
  const [levels, setLevels] = useState<number[]>(Array(24).fill(0));
  useEffect(() => {
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    try {
      context = new AudioContext();
      void context.resume().catch(() => {});
      source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(
          samples.reduce((sum, value) => sum + value * value, 0) / samples.length,
        );
        setLevels((old) => [...old.slice(1), Math.min(1, rms * 5)]);
      }, 80);
    } catch {
      // Recording still works if live audio analysis is unavailable.
    }
    return () => {
      clearInterval(timer);
      source?.disconnect();
      void context?.close().catch(() => {});
    };
  }, [stream]);
  return (
    <div className="recording-waveform" aria-label="Microphone volume waveform" role="img">
      {levels.map((level, index) => (
        <span key={index} style={{ height: `${4 + level * 28}px` }} />
      ))}
    </div>
  );
}

export function VoiceRecorder({
  onReady,
  disabled,
}: {
  onReady: (audio: Blob, durationMs: number) => void;
  disabled: boolean;
}) {
  const [status, setStatus] = useState<'idle' | 'starting' | 'recording'>('idle');
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const active = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    timer: ReturnType<typeof setInterval>;
    discard: boolean;
  } | null>(null);
  const generation = useRef(0);
  function stop(discard = false) {
    const state = active.current;
    if (state) {
      state.discard = discard;
      clearInterval(state.timer);
      if (state.recorder.state !== 'inactive') state.recorder.stop();
      state.stream.getTracks().forEach((t) => t.stop());
    }
  }
  useEffect(
    () => () => {
      generation.current++;
      stop(true);
    },
    [],
  );
  async function start() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording needs HTTPS or localhost and a supported browser.');
      return;
    }
    const version = ++generation.current;
    setStatus('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (version !== generation.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(
        (type) => MediaRecorder.isTypeSupported(type),
      );
      if (!mimeType) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error('This browser cannot record a supported voice format.');
      }
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
      } catch (error) {
        stream.getTracks().forEach((t) => t.stop());
        throw error;
      }
      const chunks: Blob[] = [],
        started = Date.now();
      const state = {
        recorder,
        stream,
        timer: setInterval(() => {
          const elapsed = Date.now() - started;
          setSeconds(Math.floor(elapsed / 1000));
          if (elapsed >= 119000) stop();
        }, 250),
        discard: false,
      };
      active.current = state;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        state.discard = true;
        stop(true);
        setError('Recording failed. Please try again.');
      };
      recorder.onstop = () => {
        clearInterval(state.timer);
        stream.getTracks().forEach((t) => t.stop());
        active.current = null;
        if (version !== generation.current) return;
        setStatus('idle');
        if (!state.discard) {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          if (!blob.size || blob.size > 1000000)
            setError('Recording is empty or larger than 1 MB. Please record a shorter note.');
          else onReady(blob, Math.min(120000, Math.max(1, Date.now() - started)));
        }
      };
      recorder.start();
      setSeconds(0);
      setStatus('recording');
    } catch (error) {
      stop(true);
      active.current = null;
      if (version === generation.current) {
        setStatus('idle');
        setError(error instanceof Error ? error.message : 'Microphone access failed');
      }
    }
  }
  return (
    <div className={`chat-recorder${status !== 'idle' ? ' is-active' : ''}`}>
      {status === 'idle' ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => void start()}
          aria-label="Record voice message"
          title="Record voice note"
          className="chat-record-trigger"
        >
          <Icon name="mic" size={21} />
        </button>
      ) : status === 'starting' ? (
        <span role="status">Opening microphone…</span>
      ) : (
        <>
          <span role="status" className="chat-recording">
            ● Recording {seconds}s / 120s
          </span>
          {active.current && <RecordingWaveform stream={active.current.stream} />}
          <button type="button" onClick={() => stop()}>
            Stop & preview
          </button>
          <button type="button" onClick={() => stop(true)}>
            Cancel
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
