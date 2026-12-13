export interface SpeechFrameFeatures {
  rms: number;
  peak: number;
  zcr: number;
}

export interface VadStepInput {
  rms: number;
  peak?: number;
  zcr: number;
  assistantSpeaking: boolean;
  assistantOutputLevel: number;
  bargeInEnabled: boolean;
  manuallyMuted?: boolean;
}

export interface VadStepOutput {
  passAudio: boolean;
  speechDetected: boolean;
  bargeInTriggered: boolean;
  inBargeInTurn: boolean;
  threshold: number;
  noiseFloor: number;
  speakerEnvelope: number;
}

export interface BargeInVadOptions {
  baseSpeechRms?: number;
  idleSpeechRms?: number;
  noiseFloorMultiplier?: number;
  echoMultiplier?: number;
  echoDecay?: number;
  minSpeechZcr?: number;
  maxSpeechZcr?: number;
  minPeak?: number;
  requiredFrames?: number;
  fastTrackFrames?: number;
  fastTrackMultiplier?: number;
}

const INV_INT16_NEG = 1 / 32768;
const INV_INT16_POS = 1 / 32767;

export function computeFrameSpeechFeaturesFromInt16(samples: Int16Array): SpeechFrameFeatures {
  const len = samples.length;
  if (len === 0) return { rms: 0, peak: 0, zcr: 0 };
  let sumSq = 0;
  let peak = 0;
  let crossings = 0;
  let prevSign = samples[0] >= 0;

  for (let i = 0; i < len; i++) {
    const raw = samples[i];
    const s = raw * (raw < 0 ? INV_INT16_NEG : INV_INT16_POS);
    sumSq += s * s;
    const abs = s < 0 ? -s : s;
    if (abs > peak) peak = abs;
    const sign = raw >= 0;
    if (i > 0 && sign !== prevSign) {
      crossings += 1;
    }
    prevSign = sign;
  }

  const rms = Math.min(1, Math.sqrt(sumSq / len) * 3.2);
  const zcr = len > 1 ? crossings / (len - 1) : 0;
  return { rms, peak, zcr };
}

export function computeFrameSpeechFeaturesFromFloat32(samples: Float32Array): SpeechFrameFeatures {
  const len = samples.length;
  if (len === 0) return { rms: 0, peak: 0, zcr: 0 };
  let sumSq = 0;
  let peak = 0;
  let crossings = 0;
  let prevSign = samples[0] >= 0;

  for (let i = 0; i < len; i++) {
    const s = samples[i];
    sumSq += s * s;
    const abs = s < 0 ? -s : s;
    if (abs > peak) peak = abs;
    const sign = s >= 0;
    if (i > 0 && sign !== prevSign) {
      crossings += 1;
    }
    prevSign = sign;
  }

  const rms = Math.min(1, Math.sqrt(sumSq / len) * 3.2);
  const zcr = len > 1 ? crossings / (len - 1) : 0;
  return { rms, peak, zcr };
}

/**
 * Pure full-duplex Voice Activity Detector with adaptive noise-floor tracking and
 * speaker-echo envelope rejection for instant, low-false-positive barge-in.
 */
export class BargeInVadDetector {
  private readonly baseSpeechRms: number;
  private readonly idleSpeechRms: number;
  private readonly noiseFloorMultiplier: number;
  private readonly echoMultiplier: number;
  private readonly echoDecay: number;
  private readonly minSpeechZcr: number;
  private readonly maxSpeechZcr: number;
  private readonly minPeak: number;
  private readonly requiredFrames: number;
  private readonly fastTrackFrames: number;
  private readonly fastTrackMultiplier: number;

  private noiseFloor = 0.02;
  private speakerEnvelope = 0;
  private speechStreak = 0;
  private bargeInTurnActive = false;

  constructor(options?: BargeInVadOptions) {
    this.baseSpeechRms = options?.baseSpeechRms ?? 0.085;
    this.idleSpeechRms = options?.idleSpeechRms ?? 0.045;
    this.noiseFloorMultiplier = options?.noiseFloorMultiplier ?? 3.1;
    this.echoMultiplier = options?.echoMultiplier ?? 0.72;
    this.echoDecay = options?.echoDecay ?? 0.80;
    this.minSpeechZcr = options?.minSpeechZcr ?? 0.015;
    this.maxSpeechZcr = options?.maxSpeechZcr ?? 0.58;
    this.minPeak = options?.minPeak ?? 0.04;
    this.requiredFrames = options?.requiredFrames ?? 3; // 90 ms @ 30 ms frames
    this.fastTrackFrames = options?.fastTrackFrames ?? 2; // 60 ms @ 30 ms frames for clear loud speech
    this.fastTrackMultiplier = options?.fastTrackMultiplier ?? 1.85;
  }

  reset(): void {
    this.speakerEnvelope = 0;
    this.speechStreak = 0;
    this.bargeInTurnActive = false;
  }

  step(input: VadStepInput): VadStepOutput {
    const outLevel = Math.max(0, Math.min(1, input.assistantOutputLevel || 0));
    if (input.assistantSpeaking) {
      this.speakerEnvelope = Math.max(outLevel, this.speakerEnvelope * this.echoDecay);
    } else {
      this.speakerEnvelope *= this.echoDecay;
      if (this.speakerEnvelope < 0.005) this.speakerEnvelope = 0;
      // Assistant stopped speaking cleanly -> allow future barge-in on next reply
      if (this.bargeInTurnActive) {
        this.bargeInTurnActive = false;
        this.speechStreak = 0;
      }
    }

    if (input.manuallyMuted) {
      this.speechStreak = 0;
      return {
        passAudio: false,
        speechDetected: false,
        bargeInTriggered: false,
        inBargeInTurn: this.bargeInTurnActive,
        threshold: this.baseSpeechRms,
        noiseFloor: this.noiseFloor,
        speakerEnvelope: this.speakerEnvelope,
      };
    }

    const peak = input.peak ?? input.rms / 3.2;
    const zcrValid = input.zcr >= this.minSpeechZcr && input.zcr <= this.maxSpeechZcr;

    // Update adaptive ambient noise floor only when assistant is silent & frame looks quiet
    if (!input.assistantSpeaking && this.speakerEnvelope < 0.03) {
      if (input.rms < Math.max(this.idleSpeechRms, this.noiseFloor * 1.8)) {
        const alpha = input.rms > this.noiseFloor ? 0.025 : 0.07;
        this.noiseFloor = this.noiseFloor * (1 - alpha) + input.rms * alpha;
      }
    }

    const threshold = input.assistantSpeaking
      ? Math.max(
          this.baseSpeechRms,
          this.noiseFloor * this.noiseFloorMultiplier,
          this.speakerEnvelope * this.echoMultiplier,
        )
      : Math.max(this.idleSpeechRms, this.noiseFloor * 2.2);

    const speechDetected = input.rms >= threshold && peak >= this.minPeak && zcrValid;

    // Normal full-duplex listening when assistant is quiet
    if (!input.assistantSpeaking) {
      this.speechStreak = 0;
      return {
        passAudio: true,
        speechDetected,
        bargeInTriggered: false,
        inBargeInTurn: false,
        threshold,
        noiseFloor: this.noiseFloor,
        speakerEnvelope: this.speakerEnvelope,
      };
    }

    // Assistant is speaking with barge-in disabled -> keep mic blocked
    if (!input.bargeInEnabled) {
      this.speechStreak = 0;
      this.bargeInTurnActive = false;
      return {
        passAudio: false,
        speechDetected: false,
        bargeInTriggered: false,
        inBargeInTurn: false,
        threshold,
        noiseFloor: this.noiseFloor,
        speakerEnvelope: this.speakerEnvelope,
      };
    }

    // Already interrupted & streaming the user's interrupting turn -> keep passing frames
    if (this.bargeInTurnActive) {
      return {
        passAudio: true,
        speechDetected,
        bargeInTriggered: false,
        inBargeInTurn: true,
        threshold,
        noiseFloor: this.noiseFloor,
        speakerEnvelope: this.speakerEnvelope,
      };
    }

    if (speechDetected) {
      this.speechStreak += 1;
      const loudFastTrack =
        input.rms >= threshold * this.fastTrackMultiplier &&
        this.speechStreak >= this.fastTrackFrames;
      if (this.speechStreak >= this.requiredFrames || loudFastTrack) {
        this.bargeInTurnActive = true;
        this.speechStreak = 0;
        return {
          passAudio: true,
          speechDetected: true,
          bargeInTriggered: true,
          inBargeInTurn: true,
          threshold,
          noiseFloor: this.noiseFloor,
          speakerEnvelope: this.speakerEnvelope,
        };
      }
    } else {
      this.speechStreak = 0;
    }

    // Hold echo-quiet frames in pre-roll without sending them upstream until user confirms speech
    return {
      passAudio: false,
      speechDetected,
      bargeInTriggered: false,
      inBargeInTurn: false,
      threshold,
      noiseFloor: this.noiseFloor,
      speakerEnvelope: this.speakerEnvelope,
    };
  }
}

/**
 * Server-side turn cancellation guard preventing residual audio or transcripts
 * from an interrupted model generation from reaching the client after a barge-in.
 */
export class LiveTurnCancellationGuard {
  private modelTurnActive = false;
  private suppressing = false;
  private suppressDeadlineMs = 0;
  private readonly maxSuppressWindowMs: number;

  constructor(maxSuppressWindowMs = 1400) {
    this.maxSuppressWindowMs = maxSuppressWindowMs;
  }

  get isModelTurnActive(): boolean {
    return this.modelTurnActive;
  }

  get isSuppressing(): boolean {
    return this.suppressing;
  }

  reset(): void {
    this.modelTurnActive = false;
    this.suppressing = false;
    this.suppressDeadlineMs = 0;
  }

  onClientInterrupt(nowMs = Date.now()): boolean {
    if (!this.modelTurnActive) {
      return false;
    }
    this.suppressing = true;
    this.suppressDeadlineMs = nowMs + this.maxSuppressWindowMs;
    return true;
  }

  onClientTextTurn(): void {
    this.suppressing = false;
    this.suppressDeadlineMs = 0;
  }

  onServerInterrupted(): void {
    this.suppressing = false;
    this.suppressDeadlineMs = 0;
    this.modelTurnActive = false;
  }

  onServerTurnComplete(): void {
    this.suppressing = false;
    this.suppressDeadlineMs = 0;
    this.modelTurnActive = false;
  }

  shouldForwardModelOutput(nowMs = Date.now()): boolean {
    if (this.suppressing) {
      if (nowMs >= this.suppressDeadlineMs) {
        this.suppressing = false;
        this.suppressDeadlineMs = 0;
        this.modelTurnActive = true;
        return true;
      }
      return false;
    }
    this.modelTurnActive = true;
    return true;
  }
}
