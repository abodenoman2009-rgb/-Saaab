import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bytesToBase64,
  computeRmsLevel,
  DEFAULT_JITTER_BUFFER_MS,
  float32ToPcm16Base64,
  isWavHeader,
  LIVE_INPUT_FRAME_MS,
  LIVE_INPUT_FRAME_SAMPLES,
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  Pcm16Base64Encoder,
  Pcm16DecoderPool,
  pcm16Base64ToFloat32,
  PlaybackJitterScheduler,
  resampleLinear,
} from '../packages/shared/audio';
import { liveClientMessageSchema } from '../server/validation';

test('live voice audio framing constants adhere to Gemini Live API specs (16kHz in / 24kHz out / 20-40ms frame)', () => {
  assert.equal(LIVE_INPUT_SAMPLE_RATE, 16000);
  assert.equal(LIVE_OUTPUT_SAMPLE_RATE, 24000);
  assert.ok(LIVE_INPUT_FRAME_MS >= 20 && LIVE_INPUT_FRAME_MS <= 40);
  assert.equal(LIVE_INPUT_FRAME_SAMPLES, (LIVE_INPUT_SAMPLE_RATE * LIVE_INPUT_FRAME_MS) / 1000);
  assert.ok(DEFAULT_JITTER_BUFFER_MS >= 150 && DEFAULT_JITTER_BUFFER_MS <= 250);
});

test('PCM16 base64 round-trip preserves waveform signal accurately', () => {
  const input = new Float32Array([0, 0.25, -0.5, 0.75, -0.95, 0.1]);
  const encoded = float32ToPcm16Base64(input, 16000, 16000);
  const decoded = pcm16Base64ToFloat32(encoded);
  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i] - input[i]) < 0.001, `Mismatch at sample ${i}`);
  }
});

test('Pcm16DecoderPool decodes accurately and reuses backing buffers across chunks', () => {
  const pool = new Pcm16DecoderPool(64);
  const a = new Float32Array([0, -1, 0.5, -0.25, 0.99, 0.125]);
  const b = new Float32Array([0.33, -0.66, 0.0, 0.75]);
  const encA = float32ToPcm16Base64(a, 24000, 24000);
  const encB = float32ToPcm16Base64(b, 24000, 24000);

  const viewA = pool.decodeBase64Pcm16(encA);
  const backingA = viewA.buffer;
  assert.equal(viewA.length, a.length);
  for (let i = 0; i < a.length; i++) {
    assert.ok(Math.abs(viewA[i] - a[i]) < 0.001, `Sample A[${i}] mismatch`);
  }

  const viewB = pool.decodeBase64Pcm16(encB);
  assert.equal(viewB.buffer, backingA, 'Expected scratch Float32Array backing buffer to be reused');
  assert.equal(viewB.length, b.length);
  for (let i = 0; i < b.length; i++) {
    assert.ok(Math.abs(viewB[i] - b[i]) < 0.001, `Sample B[${i}] mismatch`);
  }
});

test('Pcm16Base64Encoder matches bytesToBase64 across padding lengths', () => {
  const encoder = new Pcm16Base64Encoder();
  for (const len of [1, 2, 3, 4, 5, 959, 960, 961]) {
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = (i * 37 + 11) & 0xff;
    assert.equal(encoder.encodeBytes(bytes), bytesToBase64(bytes), `Mismatch at length ${len}`);
  }
});

test('PlaybackJitterScheduler primes to 200ms and schedules chunks contiguously without gaps', () => {
  const sched = new PlaybackJitterScheduler<string>({ jitterBufferMs: 200, leadInMs: 20 });

  const r1 = sched.enqueue('c1', 0.08, 10.0, 1, 1);
  assert.equal(r1.toSchedule.length, 0);
  assert.equal(r1.primedNow, false);
  assert.equal(r1.pendingCount, 1);

  const r2 = sched.enqueue('c2', 0.08, 10.03, 1, 2);
  assert.equal(r2.toSchedule.length, 0);
  assert.equal(r2.pendingCount, 2);

  // Total reaches 240ms >= 200ms -> primes and flushes all 3 chunks strictly back-to-back
  const r3 = sched.enqueue('c3', 0.08, 10.06, 1, 3);
  assert.equal(r3.primedNow, true);
  assert.equal(r3.toSchedule.length, 3);
  assert.ok(Math.abs(r3.toSchedule[0].startAt - 10.08) < 1e-6);
  assert.ok(Math.abs(r3.toSchedule[1].startAt - 10.16) < 1e-6);
  assert.ok(Math.abs(r3.toSchedule[2].startAt - 10.24) < 1e-6);

  // Subsequent chunk attaches seamlessly to nextStartTime with zero added gap
  const r4 = sched.enqueue('c4', 0.08, 10.09, 1, 4);
  assert.equal(r4.toSchedule.length, 1);
  assert.equal(r4.underrun, false);
  assert.ok(Math.abs(r4.toSchedule[0].startAt - 10.32) < 1e-6);
});

test('PlaybackJitterScheduler holds turn open until turnComplete AND final active onended fire', () => {
  const sched = new PlaybackJitterScheduler<string>({ jitterBufferMs: 200, leadInMs: 20 });
  const r1 = sched.enqueue('c1', 0.12, 1.0, 1, 1);
  const r2 = sched.enqueue('c2', 0.12, 1.02, 1, 2);
  assert.equal(r1.toSchedule.length, 0);
  assert.equal(r2.toSchedule.length, 2);
  const epoch = r2.epoch;

  // Even if both scheduled chunks drain before turnComplete (network pause), do NOT return to listening
  assert.equal(sched.onSourceEnded(epoch).turnFinished, false);
  assert.equal(sched.onSourceEnded(epoch).turnFinished, false);

  // Arriving late chunk detects underrun and re-buffers instead of firing prematurely
  const late = sched.enqueue('c3', 0.1, 2.0, 1, 3);
  assert.equal(late.underrun, true);
  assert.equal(late.toSchedule.length, 0);

  // turnComplete immediately flushes the trailing 100ms chunk, staying in speaking until onended
  const done = sched.markTurnComplete(2.05);
  assert.equal(done.toSchedule.length, 1);
  assert.equal(done.turnFinishedImmediately, false);

  // Final source onended completes the turn cleanly
  const end = sched.onSourceEnded(done.toSchedule[0].epoch);
  assert.equal(end.stale, false);
  assert.equal(end.turnFinished, true);
});

test('PlaybackJitterScheduler flush clears queue and invalidates stale onended callbacks', () => {
  const sched = new PlaybackJitterScheduler<string>({ jitterBufferMs: 160, leadInMs: 20 });
  const r = sched.enqueue('c1', 0.2, 5.0, 1, 1);
  const oldEpoch = r.toSchedule[0].epoch;
  sched.markTurnComplete(5.05);

  const flushed = sched.flush(5.08);
  assert.equal(flushed.clearedActive, 1);
  assert.equal(flushed.epoch, oldEpoch + 1);
  assert.equal(sched.hasAudioInFlight, false);

  const staleEnd = sched.onSourceEnded(oldEpoch);
  assert.equal(staleEnd.stale, true);
  assert.equal(staleEnd.turnFinished, false);
});

test('liveClientMessageSchema accepts live ping latency probe frames', () => {
  const ok = liveClientMessageSchema.safeParse({ type: 'ping', ts: 1234.5 });
  assert.equal(ok.success, true);
  const bad = liveClientMessageSchema.safeParse({ type: 'ping', ts: -5 });
  assert.equal(bad.success, false);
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
