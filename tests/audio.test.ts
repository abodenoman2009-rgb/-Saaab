import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRmsLevel,
  float32ToPcm16Base64,
  isWavHeader,
  pcm16Base64ToFloat32,
  resampleLinear,
} from '../packages/shared/audio';

test('PCM16 base64 round-trip preserves waveform signal accurately', () => {
  const input = new Float32Array([0, 0.25, -0.5, 0.75, -0.95, 0.1]);
  const encoded = float32ToPcm16Base64(input, 16000, 16000);
  const decoded = pcm16Base64ToFloat32(encoded);
  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i] - input[i]) < 0.001, `Mismatch at sample ${i}`);
  }
});

test('resampleLinear downsamples 48kHz buffers to 16kHz cleanly', () => {
  const input = new Float32Array(480);
  input.fill(0.5);
  const out = resampleLinear(input, 48000, 16000);
  assert.equal(out.length, 160);
  assert.ok(Math.abs(out[80] - 0.5) < 0.0001);
});

test('computeRmsLevel returns bounded [0, 1] level', () => {
  assert.equal(computeRmsLevel(new Float32Array(16)), 0);
  const loud = new Float32Array(16).fill(1);
  assert.equal(computeRmsLevel(loud), 1);
  const mid = new Float32Array(16).fill(0.1);
  assert.ok(computeRmsLevel(mid) > 0 && computeRmsLevel(mid) < 1);
});

test('isWavHeader identifies RIFF WAVE headers accurately', () => {
  const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]);
  const pcm = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(isWavHeader(wav), true);
  assert.equal(isWavHeader(pcm), false);
});
