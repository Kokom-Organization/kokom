import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voicePeaks } from '../src/features/chat/VoiceNotePlayer.tsx';

test('waveform follows recorded volume and preserves silence', () => {
  const samples = new Float32Array([0, 0, 0.25, -0.25, 1, -1, 0.5, -0.5]);
  assert.deepEqual(voicePeaks([samples], 4), [0, 0.25, 1, 0.5]);
  assert.deepEqual(voicePeaks([new Float32Array(8)], 4), [0, 0, 0, 0]);
  assert.deepEqual(voicePeaks([], 4), [0, 0, 0, 0]);
});

test('waveform includes both channels and handles very short audio', () => {
  const peaks = voicePeaks([new Float32Array(4), new Float32Array([1, 0, 0, 0])], 2);
  assert.deepEqual(peaks, [1, 0]);
  const short = voicePeaks([new Float32Array([0.5])]);
  assert.equal(short.length, 40);
  assert.ok(short.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
});
