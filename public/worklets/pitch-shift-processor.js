/**
 * Real-time time-preserving pitch-shift AudioWorkletProcessor for optional
 * subtle child voice elevation (+2 to +4 semitones max).
 *
 * Uses a dual-tap Hann-windowed circular delay line so playback duration and
 * speech tempo stay completely unchanged. When semitones === 0 it acts as a
 * zero-latency, bit-transparent passthrough with no audio coloring.
 */
const MAX_SEMITONES = 4.0;
const MIN_SEMITONES = 0.0;
const BUFFER_SIZE = 4096;
const BUFFER_MASK = BUFFER_SIZE - 1;
const TWO_PI = Math.PI * 2;

function clampSemitones(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(MIN_SEMITONES, Math.min(MAX_SEMITONES, value));
}

function softLimit(sample) {
  const abs = sample < 0 ? -sample : sample;
  if (abs <= 0.95) return sample;
  return Math.tanh(sample);
}

class PitchShiftProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    const initial = clampSemitones(opts.semitones ?? 0);

    // 36 ms grain window balances natural voice pitch stability and low latency (~18 ms avg)
    this.windowSize = Math.max(256, Math.min(2048, Math.round(sampleRate * 0.036)));
    this.ring = new Float32Array(BUFFER_SIZE);
    this.writeIndex = 0;
    this.phasor = 0;
    this.targetSemitones = initial;
    this.currentSemitones = initial;
    this.smoothCoeff = 0.0025;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'setSemitones') {
        this.targetSemitones = clampSemitones(msg.semitones);
      } else if (msg.type === 'reset') {
        this.ring.fill(0);
        this.writeIndex = 0;
        this.phasor = 0;
        this.currentSemitones = this.targetSemitones;
      }
    };
  }

  readDelayed(delaySamples) {
    let readPos = this.writeIndex - delaySamples;
    while (readPos < 0) readPos += BUFFER_SIZE;
    const idx0 = readPos & BUFFER_MASK;
    const idx1 = (idx0 + 1) & BUFFER_MASK;
    const frac = readPos - Math.floor(readPos);
    const s0 = this.ring[idx0];
    const s1 = this.ring[idx1];
    return s0 + (s1 - s0) * frac;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outCh = output[0];
    const len = outCh.length;

    if (!input || input.length === 0 || input[0].length === 0) {
      outCh.fill(0);
      return true;
    }
    const inCh = input[0];

    const ring = this.ring;
    const win = this.windowSize;
    const target = this.targetSemitones;
    let current = this.currentSemitones;

    // Bit-transparent passthrough when disabled and settled
    if (target < 0.01 && current < 0.01) {
      this.currentSemitones = 0;
      for (let i = 0; i < len; i++) {
        const sample = inCh[i];
        ring[this.writeIndex] = sample;
        this.writeIndex = (this.writeIndex + 1) & BUFFER_MASK;
        outCh[i] = sample;
      }
      return true;
    }

    let phasor = this.phasor;
    const coeff = this.smoothCoeff;

    for (let i = 0; i < len; i++) {
      const sample = inCh[i];
      ring[this.writeIndex] = sample;

      current += (target - current) * coeff;
      const ratio = Math.pow(2, current / 12);
      const step = (ratio - 1) / win;

      // Advance dual Hann-windowed read taps 180 degrees apart (gainA + gainB === 1)
      const phaseA = phasor;
      const phaseB = phaseA >= 0.5 ? phaseA - 0.5 : phaseA + 0.5;

      const delayA = (1 - phaseA) * win + 2;
      const delayB = (1 - phaseB) * win + 2;

      const gainA = 0.5 - 0.5 * Math.cos(TWO_PI * phaseA);
      const gainB = 0.5 - 0.5 * Math.cos(TWO_PI * phaseB);

      const mixed = this.readDelayed(delayA) * gainA + this.readDelayed(delayB) * gainB;
      outCh[i] = softLimit(mixed);

      phasor += step;
      if (phasor >= 1) {
        phasor -= Math.floor(phasor);
      } else if (phasor < 0) {
        phasor += 1;
      }

      this.writeIndex = (this.writeIndex + 1) & BUFFER_MASK;
    }

    this.phasor = phasor;
    this.currentSemitones = current;

    // Mirror mono signal to any additional output channels if requested
    for (let ch = 1; ch < output.length; ch++) {
      output[ch].set(outCh);
    }

    return true;
  }
}

registerProcessor('pitch-shift-processor', PitchShiftProcessor);
