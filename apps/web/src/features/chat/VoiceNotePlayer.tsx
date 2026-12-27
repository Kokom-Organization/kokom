import { useEffect, useRef, useState } from 'react';

export function voicePeaks(channels: Float32Array[], count = 40): number[] {
  const length = channels[0]?.length ?? 0;
  if (!length) return Array(count).fill(0);
  const peaks = Array.from({ length: count }, (_, bar) => {
    const start = Math.floor((bar * length) / count);
    const end = Math.min(length, Math.max(start + 1, Math.floor(((bar + 1) * length) / count)));
    let sum = 0;
    for (const channel of channels) {
      for (let i = start; i < end; i++) sum += channel[i] ** 2;
    }
    return Math.sqrt(sum / ((end - start) * channels.length));
  });
  const max = Math.max(...peaks);
  return peaks.map((peak) => (max ? peak / max : 0));
}

function clock(seconds: number) {
  const value = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

export function VoiceNotePlayer({ blob, durationMs = 0 }: { blob: Blob; durationMs?: number }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState('');
  const [peaks, setPeaks] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(durationMs / 1000);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    const value = URL.createObjectURL(blob);
    setUrl(value);
    setPeaks([]);
    setPosition(0);
    setPlaying(false);
    setError('');
    setDuration(durationMs / 1000);
    let context: AudioContext | undefined;
    async function decode() {
      try {
        context = new AudioContext();
        const buffer = await context.decodeAudioData(await blob.arrayBuffer());
        if (!cancelled) {
          setPeaks(
            voicePeaks(
              Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
            ),
          );
          setDuration(buffer.duration);
        }
      } catch {
        // Playback remains available when this browser cannot decode the waveform.
      } finally {
        void context?.close().catch(() => {});
      }
    }
    void decode();
    return () => {
      cancelled = true;
      URL.revokeObjectURL(value);
    };
  }, [blob, durationMs]);
  async function toggle() {
    const element = audio.current;
    if (!element) return;
    setError('');
    if (!element.paused) element.pause();
    else {
      try {
        if (element.ended) element.currentTime = 0;
        element.playbackRate = speed;
        await element.play();
      } catch {
        setError('Could not play this voice note. Try again.');
      }
    }
  }
  return (
    <div className="voice-note">
      <audio
        ref={audio}
        src={url || undefined}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          if (Number.isFinite(event.currentTarget.duration))
            setDuration(event.currentTarget.duration);
        }}
        onError={() => setError('Could not load this voice note.')}
      />
      <button
        type="button"
        className="voice-play"
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        disabled={!url}
        onClick={() => void toggle()}
      >
        {playing ? (
          <span aria-hidden="true">Ⅱ</span>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m9 5 11 7-11 7Z" fill="currentColor" />
          </svg>
        )}
      </button>
      <div className="voice-track">
        <div className="voice-waveform" aria-hidden="true">
          {(peaks.length ? peaks : Array(40).fill(0)).map((peak, index) => (
            <span
              key={index}
              className={position > 0 && index / 40 <= position / duration ? 'played' : ''}
              style={{ height: `${4 + peak * 28}px` }}
            />
          ))}
        </div>
        <input
          type="range"
          aria-label="Seek voice note"
          min={0}
          max={duration || 1}
          step={0.01}
          value={Math.min(position, duration || 1)}
          disabled={!duration}
          onChange={(event) => {
            if (audio.current) {
              audio.current.currentTime = Number(event.target.value);
              setPosition(Number(event.target.value));
            }
          }}
        />
      </div>
      <span className="voice-time">{clock(position || duration)}</span>
      <button
        type="button"
        className="voice-speed"
        aria-label={`Playback speed ${speed} times`}
        onClick={() => {
          const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
          setSpeed(next);
          if (audio.current) audio.current.playbackRate = next;
        }}
      >
        {speed}×
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
