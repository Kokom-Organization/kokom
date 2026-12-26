import { useEffect, useRef, useState } from 'react';

/** Non-musical notification beeps, generated locally; no recording or downloaded audio. */
export function useCallRinger(callId: string | undefined) {
  const context = useRef<AudioContext | null>(null),
    gain = useRef<GainNode | null>(null);
  const [ready, setReady] = useState(false),
    [muted, setMuted] = useState(false);
  const active = useRef(callId);
  active.current = callId;
  async function enable() {
    try {
      const audio = context.current ?? new AudioContext();
      context.current = audio;
      await audio.resume();
      setReady(audio.state === 'running');
    } catch {
      setReady(false);
    }
  }
  useEffect(() => {
    const unlock = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest('.ic-sound,.ic-alert-settings button')
      )
        return;
      if (context.current?.state !== 'running') void enable();
    };
    // Resume after the click handler, so unlocking sound cannot replace/move a button
    // between pointerdown and click (e.g. Enable sound becoming Silence ringing).
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
      void context.current?.close();
      context.current = null;
    };
  }, []);
  useEffect(() => {
    setMuted(false);
  }, [callId]);
  useEffect(() => {
    const audio = context.current;
    if (!callId || muted || !ready || !audio) return;
    const output = audio.createGain();
    output.gain.value = 0.12;
    output.connect(audio.destination);
    gain.current = output;
    let stopped = false;
    const tones = new Set<OscillatorNode>();
    function pulse() {
      if (stopped || active.current !== callId || !audio || audio.state !== 'running') return;
      // Two identical short beeps with a quiet gap, rather than a melody.
      for (const delay of [0, 0.35]) {
        const oscillator = audio.createOscillator(),
          envelope = audio.createGain(),
          at = audio.currentTime + delay;
        oscillator.frequency.value = 660;
        oscillator.type = 'sine';
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(1, at + 0.02);
        envelope.gain.setValueAtTime(1, at + 0.16);
        envelope.gain.linearRampToValueAtTime(0, at + 0.22);
        oscillator.connect(envelope);
        envelope.connect(output);
        tones.add(oscillator);
        oscillator.onended = () => {
          tones.delete(oscillator);
          oscillator.disconnect();
          envelope.disconnect();
        };
        oscillator.start(at);
        oscillator.stop(at + 0.23);
      }
    }
    pulse();
    const timer = setInterval(pulse, 2500);
    return () => {
      stopped = true;
      clearInterval(timer);
      output.gain.value = 0;
      for (const tone of tones) {
        try {
          tone.stop();
        } catch {
          /* Already stopped. */
        }
      }
      output.disconnect();
      gain.current = null;
    };
  }, [callId, muted, ready]);
  function silence() {
    if (gain.current) gain.current.gain.value = 0;
    setMuted(true);
  }
  return { ready, muted, enable, silence };
}
