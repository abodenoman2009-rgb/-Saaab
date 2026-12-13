/**
 * AudioWorkletProcessor capturing mono microphone input on the audio rendering thread,
 * resampling smoothly to 16 kHz PCM16 in fixed 30 ms (480-sample) frames with
 * recycled transferable ArrayBuffers.
 *
 * Supports full-duplex Voice Activity Detection (VAD) while the assistant speaks:
 * - When `bargeInEnabled` is true and the user is not manually muted, mic frames are
 *   scored against an adaptive noise floor + speaker-echo envelope threshold.
 * - Residual speaker echo stays held in a 5-frame (150 ms) pre-roll ring buffer without
 *   flooding the WebSocket or triggering false self-interruptions.
 * - As soon as sustained user speech clears the threshold (~60-90 ms), `{ type: 'bargeIn' }`
 *   fires immediately with all pre-roll buffers intact so zero initial syllables are lost,
 *   followed seamlessly by continuous full-duplex `{ type: 'frame' }` streaming.
 */
class MicCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = opts.targetSampleRate || 16000;
    this.frameSamples = opts.frameSamples || 480; // 30 ms at 16 kHz
    this.ratio = sampleRate / this.targetRate;
    this.phase = 0;
    this.prevSample = 0;
    this.hasPrev = false;

    // Gate & full-duplex VAD state
    this.gated = false;
    this.assistantSpeaking = false;
    this.bargeInEnabled = opts.bargeInEnabled !== false;
    this.assistantOutputLevel = 0;
    this.speakerEnvelope = 0;
    this.noiseFloor = 0.02;
    this.speechStreak = 0;
    this.bargeInTurnActive = false;

    // VAD constants (matching packages/shared/vad.ts)
    this.baseSpeechRms = 0.085;
    this.noiseFloorMultiplier = 3.1;
    this.echoMultiplier = 0.72;
    this.echoDecay = 0.80;
    this.minSpeechZcr = 0.015;
    this.maxSpeechZcr = 0.58;
    this.minPeak = 0.04;
    this.requiredFrames = 3;
    this.fastTrackFrames = 2;
    this.fastTrackMultiplier = 1.85;

    // Frame buffer pool & 5-frame (150 ms) circular pre-roll
    this.pool = [];
    for (let i = 0; i < 12; i++) {
      this.pool.push(new Int16Array(this.frameSamples));
    }
    this.preroll = [];
    this.maxPreroll = 5;

    this.currentFrame = this.pool.pop();
    this.writeIndex = 0;
    this.energySum = 0;
    this.peak = 0;
    this.crossings = 0;
    this.prevSign = true;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'recycle' && msg.buffer instanceof ArrayBuffer) {
        if (this.pool.length < 18 && msg.buffer.byteLength === this.frameSamples * 2) {
          this.pool.push(new Int16Array(msg.buffer));
        }
      } else if (msg.type === 'gate') {
        this.gated = Boolean(msg.gated);
        if (this.gated) {
          this.clearPartialAndPreroll();
          this.speechStreak = 0;
          this.bargeInTurnActive = false;
        }
      } else if (msg.type === 'assistantState') {
        const nextSpeaking = Boolean(msg.speaking);
        if (typeof msg.bargeInEnabled === 'boolean') {
          this.bargeInEnabled = msg.bargeInEnabled;
        }
        if (typeof msg.outputLevel === 'number') {
          this.assistantOutputLevel = Math.max(0, Math.min(1, msg.outputLevel));
        }
        if (!nextSpeaking && this.assistantSpeaking) {
          this.bargeInTurnActive = false;
          this.speechStreak = 0;
          this.clearPreroll();
        }
        this.assistantSpeaking = nextSpeaking;
      }
    };
  }

  acquireFrame() {
    return this.pool.length > 0 ? this.pool.pop() : new Int16Array(this.frameSamples);
  }

  recycleFrame(typed) {
    if (typed && this.pool.length < 18) {
      this.pool.push(typed);
    }
  }

  clearPreroll() {
    while (this.preroll.length > 0) {
      this.recycleFrame(this.preroll.shift());
    }
  }

  clearPartialAndPreroll() {
    this.writeIndex = 0;
    this.energySum = 0;
    this.peak = 0;
    this.crossings = 0;
    this.clearPreroll();
  }

  pushToPreroll(frame) {
    this.preroll.push(frame);
    while (this.preroll.length > this.maxPreroll) {
      this.recycleFrame(this.preroll.shift());
    }
  }

  pushSample(sample) {
    const clamped = sample > 1 ? 1 : sample < -1 ? -1 : sample;
    this.energySum += clamped * clamped;
    const abs = clamped < 0 ? -clamped : clamped;
    if (abs > this.peak) this.peak = abs;

    const sign = clamped >= 0;
    if (this.writeIndex > 0 && sign !== this.prevSign) {
      this.crossings += 1;
    }
    this.prevSign = sign;

    this.currentFrame[this.writeIndex++] =
      clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

    if (this.writeIndex >= this.frameSamples) {
      const finished = this.currentFrame;
      const rms = Math.min(1, Math.sqrt(this.energySum / this.frameSamples) * 3.2);
      const peak = this.peak;
      const zcr = this.frameSamples > 1 ? this.crossings / (this.frameSamples - 1) : 0;

      this.currentFrame = this.acquireFrame();
      this.writeIndex = 0;
      this.energySum = 0;
      this.peak = 0;
      this.crossings = 0;

      if (this.gated) {
        this.recycleFrame(finished);
        return;
      }

      if (this.assistantSpeaking) {
        this.speakerEnvelope = Math.max(
          this.assistantOutputLevel,
          this.speakerEnvelope * this.echoDecay,
        );
      } else {
        this.speakerEnvelope *= this.echoDecay;
        if (this.speakerEnvelope < 0.005) this.speakerEnvelope = 0;
        if (this.bargeInTurnActive) {
          this.bargeInTurnActive = false;
          this.speechStreak = 0;
        }
      }

      if (!this.assistantSpeaking) {
        if (this.speakerEnvelope < 0.03 && rms < Math.max(0.045, this.noiseFloor * 1.8)) {
          const alpha = rms > this.noiseFloor ? 0.025 : 0.07;
          this.noiseFloor = this.noiseFloor * (1 - alpha) + rms * alpha;
        }
        const buffer = finished.buffer;
        this.port.postMessage({ type: 'frame', buffer, rms }, [buffer]);
        return;
      }

      // Assistant is speaking cleanly: evaluate echo-aware VAD when barge-in is enabled
      if (!this.bargeInEnabled) {
        this.recycleFrame(finished);
        return;
      }

      if (this.bargeInTurnActive) {
        const buffer = finished.buffer;
        this.port.postMessage({ type: 'frame', buffer, rms }, [buffer]);
        return;
      }

      const threshold = Math.max(
        this.baseSpeechRms,
        this.noiseFloor * this.noiseFloorMultiplier,
        this.speakerEnvelope * this.echoMultiplier,
      );
      const zcrValid = zcr >= this.minSpeechZcr && zcr <= this.maxSpeechZcr;
      const speechDetected = rms >= threshold && peak >= this.minPeak && zcrValid;

      this.pushToPreroll(finished);

      if (speechDetected) {
        this.speechStreak += 1;
        const fastTrack =
          rms >= threshold * this.fastTrackMultiplier && this.speechStreak >= this.fastTrackFrames;
        if (this.speechStreak >= this.requiredFrames || fastTrack) {
          this.bargeInTurnActive = true;
          this.speechStreak = 0;
          const buffers = [];
          while (this.preroll.length > 0) {
            buffers.push(this.preroll.shift().buffer);
          }
          this.port.postMessage({ type: 'bargeIn', buffers, rms }, buffers);
        }
      } else {
        this.speechStreak = 0;
      }
    }
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    const len = channel.length;
    if (len === 0) return true;

    const shouldDropCompletely =
      this.gated || (this.assistantSpeaking && !this.bargeInEnabled);

    if (shouldDropCompletely) {
      this.prevSample = channel[len - 1];
      this.hasPrev = true;
      this.phase = 0;
      return true;
    }

    if (sampleRate === this.targetRate) {
      for (let i = 0; i < len; i++) {
        this.pushSample(channel[i]);
      }
      return true;
    }

    const ratio = this.ratio;
    let pos = this.phase;
    while (pos < len) {
      let s0;
      let s1;
      let frac;
      if (pos < 0) {
        s0 = this.hasPrev ? this.prevSample : channel[0];
        s1 = channel[0];
        frac = pos + 1;
      } else {
        const idx = pos | 0;
        frac = pos - idx;
        s0 = channel[idx];
        s1 = idx + 1 < len ? channel[idx + 1] : channel[len - 1];
      }
      this.pushSample(s0 + (s1 - s0) * frac);
      pos += ratio;
    }

    this.prevSample = channel[len - 1];
    this.hasPrev = true;
    this.phase = pos - len;
    return true;
  }
}

registerProcessor('mic-capture-processor', MicCaptureProcessor);
