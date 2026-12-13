export const LIVE_INPUT_SAMPLE_RATE = 16000;
export const LIVE_OUTPUT_SAMPLE_RATE = 24000;
export const LIVE_INPUT_FRAME_MS = 30;
export const LIVE_INPUT_FRAME_SAMPLES = (LIVE_INPUT_SAMPLE_RATE * LIVE_INPUT_FRAME_MS) / 1000; // 480 samples (30ms @ 16kHz)
export const DEFAULT_JITTER_BUFFER_MS = 200; // Target pre-buffer inside 150–250ms window

const INV_INT16_NEG = 1 / 32768;
const INV_INT16_POS = 1 / 32767;

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_DECODE_TABLE = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_ALPHABET.length; i++) {
  BASE64_DECODE_TABLE[BASE64_ALPHABET.charCodeAt(i)] = i;
}

export function resampleLinear(
  input: Float32Array,
  fromSampleRate: number,
  toSampleRate: number,
): Float32Array {
  if (fromSampleRate === toSampleRate || input.length === 0) {
    return input;
  }
  const ratio = fromSampleRate / toSampleRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const srcPos = i * ratio;
    const low = Math.floor(srcPos);
    const high = Math.min(low + 1, input.length - 1);
    const frac = srcPos - low;
    output[i] = input[low] * (1 - frac) + input[high] * frac;
  }
  return output;
}

export function float32ToInt16(float32: Float32Array): Int16Array {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return int16;
}

export function int16ToFloat32(int16: Int16Array): Float32Array {
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    const sample = int16[i];
    float32[i] = sample * (sample < 0 ? INV_INT16_NEG : INV_INT16_POS);
  }
  return float32;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Reusable decoder for incoming base64-encoded little-endian PCM16 chunks.
 * Avoids allocating intermediate binary strings, DataViews, Int16Arrays, and
 * Float32Arrays on every chunk during steady-state voice streaming.
 *
 * IMPORTANT: The returned Float32Array is a subarray view over the internal
 * scratch buffer and is valid until the next call to `decodeBase64Pcm16`.
 */
export class Pcm16DecoderPool {
  private byteScratch: Uint8Array;
  private floatScratch: Float32Array;

  constructor(initialSamples = 4800) {
    const cap = Math.max(256, initialSamples);
    this.byteScratch = new Uint8Array(cap * 2);
    this.floatScratch = new Float32Array(cap);
  }

  get byteCapacity(): number {
    return this.byteScratch.byteLength;
  }

  get sampleCapacity(): number {
    return this.floatScratch.length;
  }

  private ensureByteCapacity(neededBytes: number): void {
    if (neededBytes <= this.byteScratch.byteLength) return;
    let nextCap = this.byteScratch.byteLength;
    while (nextCap < neededBytes) nextCap *= 2;
    this.byteScratch = new Uint8Array(nextCap);
  }

  private ensureSampleCapacity(neededSamples: number): void {
    if (neededSamples <= this.floatScratch.length) return;
    let nextCap = this.floatScratch.length;
    while (nextCap < neededSamples) nextCap *= 2;
    this.floatScratch = new Float32Array(nextCap);
  }

  decodeBase64Pcm16(base64: string): Float32Array {
    const len = base64.length;
    if (len < 2) return this.floatScratch.subarray(0, 0);

    const maxBytes = ((len * 3) >>> 2) + 3;
    this.ensureByteCapacity(maxBytes);

    const bytes = this.byteScratch;
    let outIdx = 0;
    let bitBuf = 0;
    let bitCount = 0;

    for (let i = 0; i < len; i++) {
      const code = base64.charCodeAt(i);
      if (code === 61 /* '=' */) break;
      if (code >= 128) continue;
      const val = BASE64_DECODE_TABLE[code];
      if (val < 0) continue;
      bitBuf = (bitBuf << 6) | val;
      bitCount += 6;
      if (bitCount >= 8) {
        bitCount -= 8;
        bytes[outIdx++] = (bitBuf >>> bitCount) & 0xff;
      }
    }

    const sampleCount = outIdx >>> 1;
    if (sampleCount === 0) return this.floatScratch.subarray(0, 0);

    this.ensureSampleCapacity(sampleCount);
    const floats = this.floatScratch;
    for (let i = 0, b = 0; i < sampleCount; i++, b += 2) {
      const raw = bytes[b] | (bytes[b + 1] << 8);
      const signed = raw & 0x8000 ? raw - 0x10000 : raw;
      floats[i] = signed * (signed < 0 ? INV_INT16_NEG : INV_INT16_POS);
    }

    return floats.subarray(0, sampleCount);
  }
}

/**
 * Reusable lookup-table base64 encoder for fixed-size PCM16 uplink frames.
 */
export class Pcm16Base64Encoder {
  private charScratch: string[] = [];

  encodeBytes(bytes: Uint8Array): string {
    const len = bytes.byteLength;
    if (len === 0) return '';
    const out = this.charScratch;
    const needed = Math.ceil(len / 3) * 4;
    out.length = needed;
    let o = 0;
    let i = 0;
    for (; i + 2 < len; i += 3) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out[o++] = BASE64_ALPHABET[(n >>> 18) & 63];
      out[o++] = BASE64_ALPHABET[(n >>> 12) & 63];
      out[o++] = BASE64_ALPHABET[(n >>> 6) & 63];
      out[o++] = BASE64_ALPHABET[n & 63];
    }
    const rem = len - i;
    if (rem === 1) {
      const n = bytes[i] << 16;
      out[o++] = BASE64_ALPHABET[(n >>> 18) & 63];
      out[o++] = BASE64_ALPHABET[(n >>> 12) & 63];
      out[o++] = '=';
      out[o++] = '=';
    } else if (rem === 2) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out[o++] = BASE64_ALPHABET[(n >>> 18) & 63];
      out[o++] = BASE64_ALPHABET[(n >>> 12) & 63];
      out[o++] = BASE64_ALPHABET[(n >>> 6) & 63];
      out[o++] = '=';
    }
    return out.join('');
  }
}

export interface PendingAudioUnit<T> {
  item: T;
  durationSec: number;
  seq: number;
}

export interface ScheduledAudioUnit<T> {
  item: T;
  startAt: number;
  durationSec: number;
  seq: number;
  epoch: number;
}

export interface EnqueueResult<T> {
  toSchedule: ScheduledAudioUnit<T>[];
  primedNow: boolean;
  underrun: boolean;
  pendingCount: number;
  pendingMs: number;
  scheduledAheadMs: number;
  totalBufferedMs: number;
  epoch: number;
}

export interface FlushResult {
  clearedPending: number;
  clearedActive: number;
  droppedBufferedMs: number;
  epoch: number;
}

/**
 * Pure jitter-buffer and contiguous `nextStartTime` scheduler for streamed PCM playback.
 * - Accumulates `jitterBufferMs` (default 200ms) before starting playback or after a true underrun.
 * - Schedules consecutive chunks back-to-back on `nextStartTime` with zero artificial gaps.
 * - Flushes sub-threshold trailing audio immediately once `turnComplete` arrives or max wait elapses.
 * - Only reports `turnFinished` once `turnComplete` is set AND the final active source ends on the
 *   current playback epoch (ignoring stale `onended` events after interruption/flush).
 */
export class PlaybackJitterScheduler<T> {
  private readonly jitterBufferSec: number;
  private readonly leadInSec: number;
  private readonly pending: PendingAudioUnit<T>[] = [];
  private pendingDurationSec = 0;
  private primed = false;
  private turnComplete = false;
  private nextStartTime = 0;
  private activeCount = 0;
  private epoch = 0;

  constructor(options?: { jitterBufferMs?: number; leadInMs?: number }) {
    const jitterMs = Math.max(50, Math.min(600, options?.jitterBufferMs ?? DEFAULT_JITTER_BUFFER_MS));
    const leadMs = Math.max(5, Math.min(80, options?.leadInMs ?? 20));
    this.jitterBufferSec = jitterMs / 1000;
    this.leadInSec = leadMs / 1000;
  }

  get currentEpoch(): number {
    return this.epoch;
  }

  get isPrimed(): boolean {
    return this.primed;
  }

  get isTurnComplete(): boolean {
    return this.turnComplete;
  }

  get activeSourceCount(): number {
    return this.activeCount;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  get scheduledEndTime(): number {
    return this.nextStartTime;
  }

  get hasAudioInFlight(): boolean {
    return this.activeCount > 0 || this.pending.length > 0;
  }

  getBufferMetrics(nowSec: number): {
    pendingMs: number;
    scheduledAheadMs: number;
    totalBufferedMs: number;
  } {
    const pendingMs = this.pendingDurationSec * 1000;
    const scheduledAheadMs = Math.max(0, (this.nextStartTime - nowSec) * 1000);
    return {
      pendingMs,
      scheduledAheadMs,
      totalBufferedMs: pendingMs + scheduledAheadMs,
    };
  }

  enqueue(
    item: T,
    rawDurationSec: number,
    nowSec: number,
    playbackRate = 1,
    seq = 0,
  ): EnqueueResult<T> {
    const safeRate = Math.max(0.5, Math.min(2, playbackRate || 1));
    const durationSec = Math.max(0, rawDurationSec / safeRate);
    // Starting a brand-new server response resets previous completed turn flag
    if (this.turnComplete && !this.hasAudioInFlight) {
      this.turnComplete = false;
      this.primed = false;
    }

    let underrun = false;
    // Detect real playback starvation mid-turn so we re-buffer cleanly instead of stuttering
    if (this.primed && this.activeCount === 0 && nowSec > this.nextStartTime + 0.005) {
      underrun = true;
      this.primed = false;
    }

    this.pending.push({ item, durationSec, seq });
    this.pendingDurationSec += durationSec;

    let primedNow = false;
    const toSchedule: ScheduledAudioUnit<T>[] = [];

    if (!this.primed) {
      if (this.pendingDurationSec >= this.jitterBufferSec || this.turnComplete) {
        this.primed = true;
        primedNow = true;
        this.nextStartTime = Math.max(nowSec + this.leadInSec, this.nextStartTime);
        this.drainPendingInto(toSchedule);
      }
    } else {
      if (this.nextStartTime < nowSec + 0.004) {
        underrun = true;
        this.nextStartTime = nowSec + this.leadInSec;
      }
      this.drainPendingInto(toSchedule);
    }

    const metrics = this.getBufferMetrics(nowSec);
    return {
      toSchedule,
      primedNow,
      underrun,
      pendingCount: this.pending.length,
      pendingMs: metrics.pendingMs,
      scheduledAheadMs: metrics.scheduledAheadMs,
      totalBufferedMs: metrics.totalBufferedMs,
      epoch: this.epoch,
    };
  }

  /**
   * Forces any pre-buffered sub-threshold audio to start scheduling immediately
   * (used for short single-word turns or a bounded prime timeout).
   */
  forcePrime(nowSec: number): ScheduledAudioUnit<T>[] {
    if (this.pending.length === 0) return [];
    this.primed = true;
    this.nextStartTime = Math.max(nowSec + this.leadInSec, this.nextStartTime);
    const toSchedule: ScheduledAudioUnit<T>[] = [];
    this.drainPendingInto(toSchedule);
    return toSchedule;
  }

  markTurnComplete(nowSec: number): {
    toSchedule: ScheduledAudioUnit<T>[];
    turnFinishedImmediately: boolean;
  } {
    this.turnComplete = true;
    const toSchedule = this.pending.length > 0 ? this.forcePrime(nowSec) : [];
    const turnFinishedImmediately = this.activeCount === 0 && this.pending.length === 0;
    if (turnFinishedImmediately) {
      this.primed = false;
    }
    return { toSchedule, turnFinishedImmediately };
  }

  onSourceEnded(sourceEpoch: number): { stale: boolean; turnFinished: boolean; remainingActive: number } {
    if (sourceEpoch !== this.epoch) {
      return { stale: true, turnFinished: false, remainingActive: this.activeCount };
    }
    this.activeCount = Math.max(0, this.activeCount - 1);
    const turnFinished = this.turnComplete && this.activeCount === 0 && this.pending.length === 0;
    if (turnFinished) {
      this.primed = false;
      this.turnComplete = false;
    }
    return { stale: false, turnFinished, remainingActive: this.activeCount };
  }

  flush(nowSec: number): FlushResult {
    const metrics = this.getBufferMetrics(nowSec);
    const clearedPending = this.pending.length;
    const clearedActive = this.activeCount;
    this.pending.length = 0;
    this.pendingDurationSec = 0;
    this.activeCount = 0;
    this.primed = false;
    this.turnComplete = false;
    this.nextStartTime = Math.max(0, nowSec);
    this.epoch += 1;
    return {
      clearedPending,
      clearedActive,
      droppedBufferedMs: metrics.totalBufferedMs,
      epoch: this.epoch,
    };
  }

  private drainPendingInto(target: ScheduledAudioUnit<T>[]): void {
    for (let i = 0; i < this.pending.length; i++) {
      const unit = this.pending[i];
      const startAt = this.nextStartTime;
      this.nextStartTime = startAt + unit.durationSec;
      this.activeCount += 1;
      target.push({
        item: unit.item,
        startAt,
        durationSec: unit.durationSec,
        seq: unit.seq,
        epoch: this.epoch,
      });
    }
    this.pending.length = 0;
    this.pendingDurationSec = 0;
  }
}

export function float32ToPcm16Base64(
  samples: Float32Array,
  sourceRate = LIVE_INPUT_SAMPLE_RATE,
  targetRate = LIVE_INPUT_SAMPLE_RATE,
): string {
  const resampled = resampleLinear(samples, sourceRate, targetRate);
  const int16 = float32ToInt16(resampled);
  return bytesToBase64(new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength));
}

export function pcm16Base64ToFloat32(base64: string): Float32Array {
  const bytes = base64ToBytes(base64);
  const alignedLength = bytes.byteLength - (bytes.byteLength % 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, alignedLength);
  const sampleCount = alignedLength / 2;
  const int16 = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    int16[i] = view.getInt16(i * 2, true);
  }
  return int16ToFloat32(int16);
}

export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sum / samples.length);
  return Math.min(1, rms * 3.2);
}

export function isWavHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  return (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  );
}
