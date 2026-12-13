import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bytesToBase64,
  DEFAULT_JITTER_BUFFER_MS,
  LIVE_INPUT_FRAME_MS,
  LIVE_INPUT_FRAME_SAMPLES,
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  Pcm16Base64Encoder,
  Pcm16DecoderPool,
  PlaybackJitterScheduler,
  type ScheduledAudioUnit,
} from '../../packages/shared/audio';
import { estimateUsageCostUsd } from '../../packages/shared/persona';
import {
  LiveVisionRateLimiter,
  MIN_LIVE_VISION_FRAME_INTERVAL_MS,
} from '../../packages/shared/multimodal';
import { getReconnectDelayMs, transitionCompanionState } from '../../packages/shared/state';
import type {
  AttachmentKind,
  CompanionState,
  MemoryItem,
  Message,
  UserSettings,
  VoiceType,
} from '../../packages/shared/types';
import {
  buildVoiceSwitchGreetingPrompt,
  getEffectivePitchSemitones,
  getVoiceCharacter,
  isVoiceType,
} from '../../packages/shared/voiceProfiles';
import { synthesizeSpeech, transcribeAudioBlob, type UsagePayload } from '../lib/api';

interface LiveStartContext {
  preferredName: string;
  memories: MemoryItem[];
  recentMessages: Array<Pick<Message, 'role' | 'content' | 'mode'>>;
}

interface LiveOpenOverrides {
  voiceId?: string;
  voiceType?: VoiceType;
  greetingPrompt?: string;
  isVoiceSwitch?: boolean;
}

interface UseVoiceEngineOptions {
  settings: UserSettings;
  onLiveTurnCommitted: (turn: { userText: string; assistantText: string; voiceId: string }) => void;
  onLiveSessionEnded: (summary: {
    durationSec: number;
    turnCount: number;
    interruptionsCount: number;
    voiceId: string;
    usage: UsagePayload;
  }) => void;
  onVoiceChangedByAssistant?: (voiceType: VoiceType, voiceId: string) => void;
  onBargeInInterrupted?: () => void;
  onUsageRecorded: (usage: UsagePayload) => void;
  onError: (message: string) => void;
}

const MAX_RECONNECT_ATTEMPTS = 5;
const PRIME_MAX_WAIT_MS = 260;
const ECHO_TAIL_MS = 280;
const VOICE_SWITCH_IDLE_WAIT_MS = 1_100;
const VOICE_SWITCH_MAX_WAIT_MS = 3_200;
const MAX_WS_BUFFERED_BYTES = 16_384; // Prevent piling up stale 30ms uplink frames
const PING_INTERVAL_MS = 4_000;
const HIGH_RTT_MS = 650;
const CHUNK_STALL_MS = 480;
const LAG_HOLD_MS = 3_200;
const MIC_WORKLET_URL = '/worklets/mic-capture-processor.js';
const MIC_WORKLET_NAME = 'mic-capture-processor';
const PITCH_WORKLET_URL = '/worklets/pitch-shift-processor.js';
const PITCH_WORKLET_NAME = 'pitch-shift-processor';
const NON_RETRYABLE_CLOSE_CODES = new Set([1000, 1008, 4001, 4003]);

const loadedWorkletContexts = new WeakSet<AudioContext>();
const loadedPitchWorkletContexts = new WeakSet<AudioContext>();

function createAudioContextCompat(targetSampleRate: number): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  try {
    return new AudioCtx({ sampleRate: targetSampleRate, latencyHint: 'interactive' });
  } catch {
    // Older iOS Safari versions can reject non-hardware constructor sample rates
    return new AudioCtx({ latencyHint: 'interactive' });
  }
}

function unlockAudioContextSync(ctx: AudioContext): void {
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  try {
    const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = silent;
    src.connect(ctx.destination);
    src.start(0);
    src.onended = () => {
      try {
        src.disconnect();
      } catch {
        // already disconnected
      }
    };
  } catch {
    // ignore unlock failure before gesture
  }
}

function logAudio(event: string, details?: Record<string, unknown>): void {
  if (details) {
    console.log(`[Rafiq Audio] ${event}`, details);
  } else {
    console.log(`[Rafiq Audio] ${event}`);
  }
}

export function useVoiceEngine(options: UseVoiceEngineOptions) {
  const [liveActive, setLiveActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [networkLag, setNetworkLag] = useState(false);
  const [switchingVoiceType, setSwitchingVoiceType] = useState<VoiceType | null>(null);
  const [companionState, setCompanionState] = useState<CompanionState>('idle');
  const [liveInputTranscript, setLiveInputTranscript] = useState('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState('');
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [loadingMessageId, setLoadingMessageId] = useState<string | null>(null);
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [audioLevelRef] = useState(() => ({ current: 0 }));

  const settingsRef = useRef(options.settings);
  settingsRef.current = options.settings;
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  const mutedRef = useRef(false);
  mutedRef.current = muted;
  const liveActiveRef = useRef(false);
  liveActiveRef.current = liveActive;

  const wsRef = useRef<WebSocket | null>(null);
  const connectionIdRef = useRef(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const silentSinkRef = useRef<GainNode | null>(null);

  // Persistent AudioContexts unlocked synchronously inside the user's tap gesture (iOS/mobile safe)
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const pitchShiftNodeRef = useRef<AudioWorkletNode | null>(null);
  const pitchShiftLoadingRef = useRef<Promise<AudioWorkletNode | null> | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const analyserBinsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  // Reusable zero-churn audio pools and contiguous jitter-buffer scheduler
  const decoderPoolRef = useRef<Pcm16DecoderPool | null>(null);
  if (!decoderPoolRef.current) {
    decoderPoolRef.current = new Pcm16DecoderPool(8192);
  }
  const encoderRef = useRef<Pcm16Base64Encoder | null>(null);
  if (!encoderRef.current) {
    encoderRef.current = new Pcm16Base64Encoder();
  }
  const schedulerRef = useRef<PlaybackJitterScheduler<AudioBuffer> | null>(null);
  if (!schedulerRef.current) {
    schedulerRef.current = new PlaybackJitterScheduler<AudioBuffer>({
      jitterBufferMs: DEFAULT_JITTER_BUFFER_MS,
      leadInMs: 20,
    });
  }

  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isAssistantSpeakingRef = useRef(false);
  const micGatedRef = useRef(false);
  const echoTailTimerRef = useRef<number | null>(null);
  const primeTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const lagClearTimerRef = useRef<number | null>(null);
  const lastChunkArrivalMsRef = useRef(0);
  const droppedFramesRef = useRef(0);
  const rafLevelRef = useRef<number | null>(null);

  const pendingUserTextRef = useRef('');
  const pendingAssistantTextRef = useRef('');
  const intentionalCloseRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const lastContextRef = useRef<LiveStartContext | null>(null);
  const recentMessagesRef = useRef<Array<Pick<Message, 'role' | 'content' | 'mode'>>>([]);
  const pendingVoiceSwitchRef = useRef<{
    voiceType: VoiceType;
    voiceId: string;
    sawPostToolAudio: boolean;
  } | null>(null);
  const voiceSwitchTimerRef = useRef<number | null>(null);
  const openLiveSocketRef = useRef<
    (context: LiveStartContext, isReconnect: boolean, overrides?: LiveOpenOverrides) => Promise<void>
  >(async () => {});
  const executePendingVoiceSwitchRef = useRef<() => void>(() => {});
  const sessionStartMsRef = useRef(0);
  const turnCountRef = useRef(0);
  const interruptCountRef = useRef(0);
  const clientInterruptedPendingRef = useRef(false);
  const serverTurnGeneratingRef = useRef(false);
  const clientInterruptClearTimerRef = useRef<number | null>(null);
  const liveTurnEpochRef = useRef(0);
  const lastWorkletStatePushMsRef = useRef(0);
  const visionRateLimiterRef = useRef<LiveVisionRateLimiter | null>(null);
  if (!visionRateLimiterRef.current) {
    visionRateLimiterRef.current = new LiveVisionRateLimiter(MIN_LIVE_VISION_FRAME_INTERVAL_MS);
  }

  // Unary WAV TTS player refs
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsBufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const ttsUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const ttsEpochRef = useRef(0);

  // Dictation MediaRecorder refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const dictateChunksRef = useRef<Blob[]>([]);
  const dictateStreamRef = useRef<MediaStream | null>(null);

  // Keep output volume synchronized immediately when user adjusts slider
  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = options.settings.volume;
    }
    if (ttsAudioRef.current) {
      ttsAudioRef.current.volume = options.settings.volume;
      ttsAudioRef.current.playbackRate = options.settings.speechRate;
    }
  }, [options.settings.volume, options.settings.speechRate]);

  const setMicGate = useCallback((gated: boolean, immediate = true) => {
    if (echoTailTimerRef.current !== null) {
      window.clearTimeout(echoTailTimerRef.current);
      echoTailTimerRef.current = null;
    }
    const apply = (next: boolean) => {
      if (micGatedRef.current === next) return;
      micGatedRef.current = next;
      workletNodeRef.current?.port.postMessage({ type: 'gate', gated: next });
    };
    if (gated || immediate) {
      apply(gated);
    } else {
      echoTailTimerRef.current = window.setTimeout(() => {
        echoTailTimerRef.current = null;
        if (!isAssistantSpeakingRef.current && !mutedRef.current) {
          apply(false);
        }
      }, ECHO_TAIL_MS);
    }
  }, []);

  const syncWorkletAssistantState = useCallback(
    (speaking: boolean, outputLevel = 0) => {
      workletNodeRef.current?.port.postMessage({
        type: 'assistantState',
        speaking,
        outputLevel,
        bargeInEnabled: Boolean(settingsRef.current.interruptible),
      });
    },
    [],
  );

  // Propagate manual mute and interruptible changes straight into the AudioWorklet
  useEffect(() => {
    if (!liveActiveRef.current) return;
    if (muted) {
      setMicGate(true, true);
      if (!isAssistantSpeakingRef.current) {
        audioLevelRef.current = 0;
      }
      return;
    }

    if (isAssistantSpeakingRef.current && !options.settings.interruptible) {
      setMicGate(true, true);
    } else if (!pendingVoiceSwitchRef.current) {
      setMicGate(false, true);
    }
    syncWorkletAssistantState(isAssistantSpeakingRef.current, isAssistantSpeakingRef.current ? 0.25 : 0);
  }, [audioLevelRef, muted, options.settings.interruptible, setMicGate, syncWorkletAssistantState]);

  const markNetworkLag = useCallback((reason: string, details?: Record<string, unknown>) => {
    setNetworkLag(true);
    if (lagClearTimerRef.current !== null) {
      window.clearTimeout(lagClearTimerRef.current);
    }
    lagClearTimerRef.current = window.setTimeout(() => {
      lagClearTimerRef.current = null;
      setNetworkLag(false);
    }, LAG_HOLD_MS);
    logAudio(`network-lag:${reason}`, details);
  }, []);

  const clearNetworkLag = useCallback(() => {
    if (lagClearTimerRef.current !== null) {
      window.clearTimeout(lagClearTimerRef.current);
      lagClearTimerRef.current = null;
    }
    setNetworkLag(false);
  }, []);

  const ensureAudioContexts = useCallback(() => {
    let inputCtx = inputCtxRef.current;
    if (!inputCtx || inputCtx.state === 'closed') {
      inputCtx = createAudioContextCompat(LIVE_INPUT_SAMPLE_RATE);
      inputCtxRef.current = inputCtx;
    }

    let outputCtx = outputCtxRef.current;
    if (!outputCtx || outputCtx.state === 'closed') {
      outputCtx = createAudioContextCompat(LIVE_OUTPUT_SAMPLE_RATE);
      outputCtxRef.current = outputCtx;

      const gain = outputCtx.createGain();
      gain.gain.value = settingsRef.current.volume;
      const analyser = outputCtx.createAnalyser();
      analyser.fftSize = 256;
      gain.connect(analyser);
      analyser.connect(outputCtx.destination);
      gainNodeRef.current = gain;
      analyserRef.current = analyser;
      analyserBinsRef.current = new Uint8Array(analyser.frequencyBinCount);
    } else if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = settingsRef.current.volume;
    }

    unlockAudioContextSync(inputCtx);
    unlockAudioContextSync(outputCtx);

    logAudio('contexts-ready', {
      inputSampleRate: inputCtx.sampleRate,
      outputSampleRate: outputCtx.sampleRate,
      inputState: inputCtx.state,
      outputState: outputCtx.state,
    });

    return { inputCtx, outputCtx };
  }, []);

  const syncOutputPitchShift = useCallback(
    async (voiceType: VoiceType, childPitchEnabled: boolean): Promise<void> => {
      const semitones = getEffectivePitchSemitones(voiceType, childPitchEnabled);
      const outputCtx = outputCtxRef.current;
      const gain = gainNodeRef.current;
      const analyser = analyserRef.current;
      if (!outputCtx || outputCtx.state === 'closed' || !gain || !analyser) return;

      if (pitchShiftNodeRef.current) {
        pitchShiftNodeRef.current.port.postMessage({ type: 'setSemitones', semitones });
        logAudio('pitch-shift-updated', { voiceType, childPitchEnabled, semitones });
        return;
      }

      // Keep pure direct graph (gain -> analyser -> destination) whenever pitch effect is inactive
      if (semitones <= 0 || !outputCtx.audioWorklet) return;

      if (!pitchShiftLoadingRef.current) {
        pitchShiftLoadingRef.current = (async () => {
          try {
            if (!loadedPitchWorkletContexts.has(outputCtx)) {
              await outputCtx.audioWorklet.addModule(PITCH_WORKLET_URL);
              loadedPitchWorkletContexts.add(outputCtx);
            }
            if (outputCtxRef.current !== outputCtx || outputCtx.state === 'closed') {
              return null;
            }
            const node = new AudioWorkletNode(outputCtx, PITCH_WORKLET_NAME, {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              outputChannelCount: [1],
              processorOptions: { semitones },
            });
            gain.disconnect();
            gain.connect(node);
            node.connect(analyser);
            pitchShiftNodeRef.current = node;
            logAudio('pitch-shift-worklet-attached', { semitones, sampleRate: outputCtx.sampleRate });
            return node;
          } catch (err) {
            logAudio('pitch-shift-worklet-unavailable', {
              reason: err instanceof Error ? err.message : 'unknown',
            });
            return null;
          } finally {
            pitchShiftLoadingRef.current = null;
          }
        })();
      }

      const attached = await pitchShiftLoadingRef.current;
      if (attached) {
        attached.port.postMessage({ type: 'setSemitones', semitones });
      }
    },
    [],
  );

  // Update AudioWorklet pitch shift live whenever voice character or child effect toggle changes
  useEffect(() => {
    void syncOutputPitchShift(options.settings.voiceType, options.settings.childPitchEnabled);
  }, [options.settings.voiceType, options.settings.childPitchEnabled, syncOutputPitchShift]);

  // Re-resume suspended AudioContexts after mobile iOS/Safari tab switches or OS interruptions
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' || !liveActiveRef.current) return;
      if (outputCtxRef.current?.state === 'suspended') {
        void outputCtxRef.current.resume().catch(() => {});
      }
      if (inputCtxRef.current?.state === 'suspended') {
        void inputCtxRef.current.resume().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  const clearPrimeTimer = useCallback(() => {
    if (primeTimerRef.current !== null) {
      window.clearTimeout(primeTimerRef.current);
      primeTimerRef.current = null;
    }
  }, []);

  const clearPingTimer = useCallback(() => {
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
  }, []);

  const clearVoiceSwitchTimer = useCallback(() => {
    if (voiceSwitchTimerRef.current !== null) {
      window.clearTimeout(voiceSwitchTimerRef.current);
      voiceSwitchTimerRef.current = null;
    }
  }, []);

  const flushPlaybackQueue = useCallback(
    (reason: string, reopenMic = true) => {
      clearPrimeTimer();
      for (const src of activeSourcesRef.current) {
        src.onended = null;
        try {
          src.stop();
          src.disconnect();
        } catch {
          // already stopped
        }
      }
      activeSourcesRef.current.clear();

      const now = outputCtxRef.current?.currentTime ?? 0;
      const flushed = schedulerRef.current!.flush(now);
      isAssistantSpeakingRef.current = false;
      lastChunkArrivalMsRef.current = 0;
      audioLevelRef.current = 0;

      if (reopenMic && liveActiveRef.current && !mutedRef.current) {
        setMicGate(false, true);
      }
      syncWorkletAssistantState(false, 0);

      if (flushed.clearedActive > 0 || flushed.clearedPending > 0 || reason === 'server-interrupted' || reason === 'vad-barge-in') {
        logAudio('playback-flushed', {
          reason,
          clearedActive: flushed.clearedActive,
          clearedPending: flushed.clearedPending,
          droppedBufferedMs: Math.round(flushed.droppedBufferedMs),
          epoch: flushed.epoch,
        });
      }
    },
    [audioLevelRef, clearPrimeTimer, setMicGate, syncWorkletAssistantState],
  );

  const finishAssistantTurn = useCallback(
    (source: 'onended' | 'turnComplete-empty') => {
      isAssistantSpeakingRef.current = false;
      lastChunkArrivalMsRef.current = 0;
      audioLevelRef.current = 0;

      if (!liveActiveRef.current) return;

      if (pendingVoiceSwitchRef.current) {
        logAudio('voice-switch-after-turn-complete', {
          source,
          targetVoiceType: pendingVoiceSwitchRef.current.voiceType,
          targetVoiceId: pendingVoiceSwitchRef.current.voiceId,
        });
        executePendingVoiceSwitchRef.current();
        return;
      }

      syncWorkletAssistantState(false, 0);

      const continuous = settingsRef.current.continuousVoice;
      if (!continuous) {
        setMuted(true);
        setMicGate(true, true);
      } else if (!mutedRef.current) {
        // Hold gate briefly only when barge-in is disabled so room tail never triggers a turn
        setMicGate(false, settingsRef.current.interruptible);
      }

      setCompanionState((prev) =>
        prev === 'speaking' || prev === 'thinking'
          ? transitionCompanionState(prev, {
              type: 'SPEAKING_END',
              liveActive: true,
            })
          : prev,
      );

      logAudio('state->listening', {
        source,
        continuousVoice: continuous,
        echoTailMs: continuous && !settingsRef.current.interruptible ? ECHO_TAIL_MS : 0,
      });
    },
    [audioLevelRef, setMicGate, syncWorkletAssistantState],
  );

  const startScheduledUnits = useCallback(
    (units: ScheduledAudioUnit<AudioBuffer>[]) => {
      const ctx = outputCtxRef.current;
      const gain = gainNodeRef.current;
      const scheduler = schedulerRef.current;
      if (!ctx || !gain || !scheduler || units.length === 0) return;

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const rate = settingsRef.current.speechRate;
      isAssistantSpeakingRef.current = true;
      if (!settingsRef.current.interruptible) {
        setMicGate(true, true);
      } else if (!mutedRef.current && !pendingVoiceSwitchRef.current) {
        setMicGate(false, true);
      }
      syncWorkletAssistantState(true, 0.25);
      setCompanionState('speaking');

      for (let i = 0; i < units.length; i++) {
        const unit = units[i];
        const source = ctx.createBufferSource();
        source.buffer = unit.item;
        source.playbackRate.value = rate;
        source.connect(gain);

        activeSourcesRef.current.add(source);
        source.onended = () => {
          activeSourcesRef.current.delete(source);
          try {
            source.disconnect();
          } catch {
            // already disconnected
          }
          const outcome = scheduler.onSourceEnded(unit.epoch);
          if (outcome.stale) return;
          if (outcome.turnFinished) {
            finishAssistantTurn('onended');
          }
        };

        source.start(unit.startAt);
      }
    },
    [finishAssistantTurn, setMicGate, syncWorkletAssistantState],
  );

  const schedulePcmChunk = useCallback(
    (base64Pcm: string, seq = 0, serverTs?: number) => {
      const ctx = outputCtxRef.current;
      const gain = gainNodeRef.current;
      const decoder = decoderPoolRef.current;
      const scheduler = schedulerRef.current;
      if (!ctx || !gain || !decoder || !scheduler) return;

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const decodedView = decoder.decodeBase64Pcm16(base64Pcm);
      if (decodedView.length === 0) return;

      const audioBuffer = ctx.createBuffer(1, decodedView.length, LIVE_OUTPUT_SAMPLE_RATE);
      audioBuffer.getChannelData(0).set(decodedView);

      const arrivalMs = performance.now();
      const interArrivalMs =
        lastChunkArrivalMsRef.current > 0 ? arrivalMs - lastChunkArrivalMsRef.current : 0;
      lastChunkArrivalMsRef.current = arrivalMs;

      const now = ctx.currentTime;
      const rate = settingsRef.current.speechRate;
      const result = scheduler.enqueue(audioBuffer, audioBuffer.duration, now, rate, seq);

      // Notify AudioWorklet immediately once the first chunk starts filling the jitter buffer
      isAssistantSpeakingRef.current = true;
      if (!settingsRef.current.interruptible) {
        setMicGate(true, true);
      } else if (!mutedRef.current && !pendingVoiceSwitchRef.current) {
        setMicGate(false, true);
      }
      syncWorkletAssistantState(true, 0.22);

      // Extend transition timeout once the model starts speaking its brief post-tool confirmation phrase
      if (pendingVoiceSwitchRef.current && !pendingVoiceSwitchRef.current.sawPostToolAudio) {
        pendingVoiceSwitchRef.current.sawPostToolAudio = true;
        clearVoiceSwitchTimer();
        voiceSwitchTimerRef.current = window.setTimeout(() => {
          voiceSwitchTimerRef.current = null;
          if (pendingVoiceSwitchRef.current) {
            executePendingVoiceSwitchRef.current();
          }
        }, VOICE_SWITCH_MAX_WAIT_MS);
      }

      if (result.toSchedule.length > 0) {
        clearPrimeTimer();
        startScheduledUnits(result.toSchedule);
      } else if (primeTimerRef.current === null && result.pendingCount > 0) {
        primeTimerRef.current = window.setTimeout(() => {
          primeTimerRef.current = null;
          const curCtx = outputCtxRef.current;
          const curSched = schedulerRef.current;
          if (!curCtx || !curSched) return;
          const units = curSched.forcePrime(curCtx.currentTime);
          if (units.length > 0) {
            logAudio('jitter-prime-timeout', {
              flushedChunks: units.length,
              waitMs: PRIME_MAX_WAIT_MS,
            });
            startScheduledUnits(units);
          }
        }, PRIME_MAX_WAIT_MS);
      }

      const chunkMs = (audioBuffer.duration / Math.max(0.5, rate)) * 1000;
      const clockDeltaMs = typeof serverTs === 'number' ? Math.round(Date.now() - serverTs) : undefined;

      logAudio('chunk', {
        seq,
        chunkMs: Math.round(chunkMs),
        bufferMs: Math.round(result.totalBufferedMs),
        pendingMs: Math.round(result.pendingMs),
        scheduledAheadMs: Math.round(result.scheduledAheadMs),
        interArrivalMs: Math.round(interArrivalMs),
        primedNow: result.primedNow,
        underrun: result.underrun,
        ...(clockDeltaMs !== undefined ? { clockDeltaMs } : {}),
      });

      if (result.underrun) {
        markNetworkLag('playback-underrun', {
          seq,
          interArrivalMs: Math.round(interArrivalMs),
          bufferMs: Math.round(result.totalBufferedMs),
        });
      } else if (interArrivalMs > CHUNK_STALL_MS && scheduler.isPrimed && !scheduler.isTurnComplete) {
        markNetworkLag('chunk-delay', {
          seq,
          interArrivalMs: Math.round(interArrivalMs),
          scheduledAheadMs: Math.round(result.scheduledAheadMs),
        });
      }
    },
    [clearPrimeTimer, clearVoiceSwitchTimer, markNetworkLag, setMicGate, startScheduledUnits, syncWorkletAssistantState],
  );

  const stopTtsPlayback = useCallback(() => {
    ttsEpochRef.current += 1;
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (ttsBufferSourceRef.current) {
      ttsBufferSourceRef.current.onended = null;
      try {
        ttsBufferSourceRef.current.stop();
        ttsBufferSourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      ttsBufferSourceRef.current = null;
    }
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current.src = '';
      ttsAudioRef.current = null;
    }
    if (ttsUrlRef.current) {
      URL.revokeObjectURL(ttsUrlRef.current);
      ttsUrlRef.current = null;
    }
    setPlayingMessageId(null);
    setLoadingMessageId(null);
    if (!liveActiveRef.current) {
      audioLevelRef.current = 0;
      setCompanionState((prev) =>
        transitionCompanionState(prev, { type: 'SPEAKING_END', liveActive: false }),
      );
    }
  }, [audioLevelRef]);

  const commitPendingTurn = useCallback(() => {
    const userText = pendingUserTextRef.current.trim();
    const assistantText = pendingAssistantTextRef.current.trim();
    pendingUserTextRef.current = '';
    pendingAssistantTextRef.current = '';
    setLiveInputTranscript('');
    setLiveOutputTranscript('');
    if (userText || assistantText) {
      if (userText) {
        recentMessagesRef.current = [
          ...recentMessagesRef.current,
          { role: 'user' as const, content: userText, mode: 'voice' as const },
        ].slice(-12);
      }
      if (assistantText) {
        recentMessagesRef.current = [
          ...recentMessagesRef.current,
          { role: 'assistant' as const, content: assistantText, mode: 'voice' as const },
        ].slice(-12);
      }
      callbacksRef.current.onLiveTurnCommitted({
        userText,
        assistantText,
        voiceId: settingsRef.current.voiceId,
      });
    }
  }, []);

  const teardownCaptureAndStreams = useCallback(
    (closeContexts: boolean) => {
      clearPingTimer();
      clearPrimeTimer();
      if (echoTailTimerRef.current !== null) {
        window.clearTimeout(echoTailTimerRef.current);
        echoTailTimerRef.current = null;
      }
      if (clientInterruptClearTimerRef.current !== null) {
        window.clearTimeout(clientInterruptClearTimerRef.current);
        clientInterruptClearTimerRef.current = null;
      }
      clientInterruptedPendingRef.current = false;
      serverTurnGeneratingRef.current = false;
      if (rafLevelRef.current !== null) {
        cancelAnimationFrame(rafLevelRef.current);
        rafLevelRef.current = null;
      }

      flushPlaybackQueue(closeContexts ? 'unmount' : 'teardown', false);
      micGatedRef.current = false;
      visionRateLimiterRef.current?.reset();

      if (workletNodeRef.current) {
        workletNodeRef.current.port.onmessage = null;
        try {
          workletNodeRef.current.disconnect();
        } catch {
          // ignore
        }
        workletNodeRef.current = null;
      }
      if (micSourceRef.current) {
        try {
          micSourceRef.current.disconnect();
        } catch {
          // ignore
        }
        micSourceRef.current = null;
      }
      if (silentSinkRef.current) {
        try {
          silentSinkRef.current.disconnect();
        } catch {
          // ignore
        }
        silentSinkRef.current = null;
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((track) => track.stop());
        micStreamRef.current = null;
      }

      if (pitchShiftNodeRef.current) {
        pitchShiftNodeRef.current.port.postMessage({ type: 'reset' });
      }

      if (closeContexts) {
        if (pitchShiftNodeRef.current) {
          try {
            pitchShiftNodeRef.current.disconnect();
          } catch {
            // ignore
          }
          pitchShiftNodeRef.current = null;
        }
        pitchShiftLoadingRef.current = null;
        if (inputCtxRef.current) {
          inputCtxRef.current.close().catch(() => {});
          inputCtxRef.current = null;
        }
        if (outputCtxRef.current) {
          outputCtxRef.current.close().catch(() => {});
          outputCtxRef.current = null;
        }
        gainNodeRef.current = null;
        analyserRef.current = null;
        analyserBinsRef.current = null;
      }

      audioLevelRef.current = 0;
    },
    [audioLevelRef, clearPingTimer, clearPrimeTimer, flushPlaybackQueue],
  );

  const stopLiveVoice = useCallback(() => {
    intentionalCloseRef.current = true;
    connectionIdRef.current += 1;
    clearVoiceSwitchTimer();
    pendingVoiceSwitchRef.current = null;
    setSwitchingVoiceType(null);
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    const hadSession = sessionStartMsRef.current > 0;
    const durationSec = hadSession
      ? Math.max(0, Math.round((Date.now() - sessionStartMsRef.current) / 1000))
      : 0;
    const turns = turnCountRef.current;
    const interrupts = interruptCountRef.current;
    sessionStartMsRef.current = 0;
    turnCountRef.current = 0;
    interruptCountRef.current = 0;
    droppedFramesRef.current = 0;

    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        } catch {
          // ignore
        }
      }
      wsRef.current.close(1000, 'client_stop');
      wsRef.current = null;
    }

    commitPendingTurn();
    // Keep persistent AudioContexts allocated for instant gesture-safe reuse on iOS Safari
    teardownCaptureAndStreams(false);
    clearNetworkLag();
    setLiveActive(false);
    setMuted(false);
    setCompanionState('idle');

    if (hadSession && durationSec >= 1) {
      callbacksRef.current.onLiveSessionEnded({
        durationSec,
        turnCount: turns,
        interruptionsCount: interrupts,
        voiceId: settingsRef.current.voiceId,
        usage: {
          kind: 'live',
          model: 'gemini-4-live',
          inputTokens: 0,
          outputTokens: 0,
          audioSeconds: durationSec,
          ttsChars: 0,
          estimatedCostUsd: estimateUsageCostUsd({ kind: 'live', audioSeconds: durationSec }),
        },
      });
    }
  }, [clearNetworkLag, clearVoiceSwitchTimer, commitPendingTurn, teardownCaptureAndStreams]);

  const performLiveVoiceSwitch = useCallback(
    (
      nextVoiceId: string,
      context: LiveStartContext,
      nextVoiceType?: VoiceType,
      optionsSwitch?: { withGreeting?: boolean; notifyAssistantChange?: boolean },
    ) => {
      clearVoiceSwitchTimer();
      pendingVoiceSwitchRef.current = null;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      commitPendingTurn();

      const resolvedType = nextVoiceType ?? settingsRef.current.voiceType;
      const resolvedVoiceId = nextVoiceId || getVoiceCharacter(resolvedType).voiceId;
      settingsRef.current = {
        ...settingsRef.current,
        voiceType: resolvedType,
        voiceId: resolvedVoiceId,
      };
      setSwitchingVoiceType(resolvedType);

      if (optionsSwitch?.notifyAssistantChange) {
        callbacksRef.current.onVoiceChangedByAssistant?.(resolvedType, resolvedVoiceId);
      }

      const mergedRecent =
        recentMessagesRef.current.length > 0
          ? recentMessagesRef.current.slice(-10)
          : context.recentMessages.slice(-10);
      const nextContext: LiveStartContext = {
        ...context,
        recentMessages: mergedRecent,
      };
      lastContextRef.current = nextContext;

      if (wsRef.current) {
        try {
          if (wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'stop' }));
          }
          wsRef.current.close(1000, 'voice_changed');
        } catch {
          // ignore
        }
        wsRef.current = null;
      }

      teardownCaptureAndStreams(false);
      void syncOutputPitchShift(resolvedType, settingsRef.current.childPitchEnabled);

      const greetingPrompt = optionsSwitch?.withGreeting
        ? buildVoiceSwitchGreetingPrompt(
            resolvedType,
            settingsRef.current.languageMode,
            nextContext.preferredName,
          )
        : undefined;

      logAudio('voice-switched-restart', {
        voiceType: resolvedType,
        voiceId: resolvedVoiceId,
        preservedMessages: mergedRecent.length,
        withGreeting: Boolean(greetingPrompt),
      });

      void openLiveSocketRef.current(nextContext, true, {
        voiceId: resolvedVoiceId,
        voiceType: resolvedType,
        greetingPrompt,
        isVoiceSwitch: true,
      });
    },
    [clearVoiceSwitchTimer, commitPendingTurn, syncOutputPitchShift, teardownCaptureAndStreams],
  );

  executePendingVoiceSwitchRef.current = () => {
    const pending = pendingVoiceSwitchRef.current;
    if (!pending) return;
    const baseCtx: LiveStartContext = lastContextRef.current ?? {
      preferredName: '',
      memories: [],
      recentMessages: recentMessagesRef.current.slice(-10),
    };
    performLiveVoiceSwitch(pending.voiceId, baseCtx, pending.voiceType, {
      withGreeting: true,
      notifyAssistantChange: true,
    });
  };

  const openLiveSocket = useCallback(
    async (context: LiveStartContext, isReconnect: boolean, overrides?: LiveOpenOverrides) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        callbacksRef.current.onError(
          'المتصفح الحالي لا يدعم الوصول إلى الميكروفون. يمكنك استخدام المحادثة الكتابية بحرية.',
        );
        setCompanionState('error');
        return;
      }

      if (overrides?.voiceId || overrides?.voiceType) {
        settingsRef.current = {
          ...settingsRef.current,
          ...(overrides.voiceType ? { voiceType: overrides.voiceType } : {}),
          ...(overrides.voiceId ? { voiceId: overrides.voiceId } : {}),
        };
      }

      const myConnectionId = ++connectionIdRef.current;

      // Unlock/create persistent 16kHz input and 24kHz output AudioContexts synchronously
      // inside the tap gesture before any `await` so iOS Safari allows audio playback.
      const { inputCtx, outputCtx } = ensureAudioContexts();
      void syncOutputPitchShift(
        settingsRef.current.voiceType,
        settingsRef.current.childPitchEnabled,
      );

      if (!isReconnect) {
        stopTtsPlayback();
        clearVoiceSwitchTimer();
        pendingVoiceSwitchRef.current = null;
        setSwitchingVoiceType(null);
        intentionalCloseRef.current = false;
        reconnectAttemptsRef.current = 0;
        droppedFramesRef.current = 0;
        lastContextRef.current = context;
        recentMessagesRef.current = context.recentMessages.slice(-12);
        clearNetworkLag();
        setLiveInputTranscript('');
        setLiveOutputTranscript('');
        pendingUserTextRef.current = '';
        pendingAssistantTextRef.current = '';
        setCompanionState('connecting');
      } else {
        setCompanionState('reconnecting');
      }

      try {
        if (!inputCtx.audioWorklet) {
          throw new Error('AUDIOWORKLET_UNSUPPORTED');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: { ideal: 1 },
            sampleRate: { ideal: LIVE_INPUT_SAMPLE_RATE },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        if (myConnectionId !== connectionIdRef.current || intentionalCloseRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        micStreamRef.current = stream;

        if (!loadedWorkletContexts.has(inputCtx)) {
          await inputCtx.audioWorklet.addModule(MIC_WORKLET_URL);
          loadedWorkletContexts.add(inputCtx);
        }

        if (myConnectionId !== connectionIdRef.current || intentionalCloseRef.current) {
          teardownCaptureAndStreams(false);
          return;
        }

        if (inputCtx.state === 'suspended') {
          await inputCtx.resume().catch(() => {});
        }
        if (outputCtx.state === 'suspended') {
          await outputCtx.resume().catch(() => {});
        }

        const micSource = inputCtx.createMediaStreamSource(stream);
        const workletNode = new AudioWorkletNode(inputCtx, MIC_WORKLET_NAME, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
          processorOptions: {
            targetSampleRate: LIVE_INPUT_SAMPLE_RATE,
            frameSamples: LIVE_INPUT_FRAME_SAMPLES,
          },
        });
        const silentSink = inputCtx.createGain();
        silentSink.gain.value = 0;

        micSource.connect(workletNode);
        workletNode.connect(silentSink);
        silentSink.connect(inputCtx.destination);

        micSourceRef.current = micSource;
        workletNodeRef.current = workletNode;
        silentSinkRef.current = silentSink;

        // Keep gate closed until WebSocket reports ready (and while muted/speaking)
        micGatedRef.current = true;
        workletNode.port.postMessage({ type: 'gate', gated: true });

        const trackSettings = stream.getAudioTracks()[0]?.getSettings();
        logAudio('capture-worklet-ready', {
          frameMs: LIVE_INPUT_FRAME_MS,
          frameSamples: LIVE_INPUT_FRAME_SAMPLES,
          contextRate: inputCtx.sampleRate,
          trackSampleRate: trackSettings?.sampleRate,
          echoCancellation: trackSettings?.echoCancellation,
          noiseSuppression: trackSettings?.noiseSuppression,
          autoGainControl: trackSettings?.autoGainControl,
        });

        const pollOutputLevel = () => {
          const analyser = analyserRef.current;
          const bins = analyserBinsRef.current;
          if (activeSourcesRef.current.size > 0 && analyser && bins) {
            analyser.getByteTimeDomainData(bins);
            let sum = 0;
            for (let i = 0; i < bins.length; i++) {
              const norm = (bins[i] - 128) / 128;
              sum += norm * norm;
            }
            const level = Math.min(1, Math.sqrt(sum / bins.length) * 3.8);
            audioLevelRef.current = level;
            const nowMs = performance.now();
            if (nowMs - lastWorkletStatePushMsRef.current >= 45) {
              lastWorkletStatePushMsRef.current = nowMs;
              workletNode.port.postMessage({
                type: 'assistantState',
                speaking: true,
                outputLevel: level,
                bargeInEnabled: Boolean(settingsRef.current.interruptible),
              });
            }
          }
          rafLevelRef.current = requestAnimationFrame(pollOutputLevel);
        };
        rafLevelRef.current = requestAnimationFrame(pollOutputLevel);

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
        wsRef.current = ws;

        const sendUplinkFrame = (buffer: ArrayBuffer) => {
          if (ws.readyState !== WebSocket.OPEN || !liveActiveRef.current) {
            return;
          }
          if (ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
            droppedFramesRef.current += 1;
            if (droppedFramesRef.current === 1 || droppedFramesRef.current % 10 === 0) {
              markNetworkLag('uplink-backpressure', {
                bufferedBytes: ws.bufferedAmount,
                droppedFrames: droppedFramesRef.current,
              });
            }
            return;
          }
          const base64 = encoderRef.current!.encodeBytes(new Uint8Array(buffer));
          ws.send(JSON.stringify({ type: 'audio', data: base64 }));
        };

        const recycleWorkletBuffer = (buffer: ArrayBuffer) => {
          try {
            workletNode.port.postMessage({ type: 'recycle', buffer }, [buffer]);
          } catch {
            // ignore if port already disconnected
          }
        };

        workletNode.port.onmessage = (
          event: MessageEvent<{
            type: string;
            buffer?: ArrayBuffer;
            buffers?: ArrayBuffer[];
            rms?: number;
          }>,
        ) => {
          const data = event.data;
          if (!data) return;

          if (data.type === 'bargeIn' && Array.isArray(data.buffers)) {
            const buffers = data.buffers;
            const rms = typeof data.rms === 'number' ? data.rms : 0;
            try {
              if (
                myConnectionId !== connectionIdRef.current ||
                mutedRef.current ||
                !settingsRef.current.interruptible ||
                !liveActiveRef.current ||
                pendingVoiceSwitchRef.current
              ) {
                return;
              }

              // Instant local voice barge-in cutoff + full cancellation
              flushPlaybackQueue('vad-barge-in', true);
              stopTtsPlayback();
              callbacksRef.current.onBargeInInterrupted?.();
              if (clientInterruptClearTimerRef.current !== null) {
                window.clearTimeout(clientInterruptClearTimerRef.current);
                clientInterruptClearTimerRef.current = null;
              }
              if (serverTurnGeneratingRef.current) {
                clientInterruptedPendingRef.current = true;
                clientInterruptClearTimerRef.current = window.setTimeout(() => {
                  clientInterruptClearTimerRef.current = null;
                  clientInterruptedPendingRef.current = false;
                  serverTurnGeneratingRef.current = false;
                }, 900);
              } else {
                clientInterruptedPendingRef.current = false;
              }
              interruptCountRef.current += 1;
              liveTurnEpochRef.current += 1;
              commitPendingTurn();
              setCompanionState('listening');
              audioLevelRef.current = rms;

              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'interrupt' }));
                for (let i = 0; i < buffers.length; i++) {
                  const buf = buffers[i];
                  if (buf instanceof ArrayBuffer) {
                    sendUplinkFrame(buf);
                  }
                }
              }

              logAudio('vad-barge-in', {
                rms: Number(rms.toFixed(3)),
                prerollFrames: buffers.length,
                serverTurnGenerating: serverTurnGeneratingRef.current,
              });
            } finally {
              for (let i = 0; i < buffers.length; i++) {
                const buf = buffers[i];
                if (buf instanceof ArrayBuffer) {
                  recycleWorkletBuffer(buf);
                }
              }
            }
            return;
          }

          if (data.type !== 'frame' || !(data.buffer instanceof ArrayBuffer)) return;
          const buffer = data.buffer;
          const rms = typeof data.rms === 'number' ? data.rms : 0;

          try {
            if (
              myConnectionId !== connectionIdRef.current ||
              mutedRef.current ||
              micGatedRef.current ||
              (isAssistantSpeakingRef.current && !settingsRef.current.interruptible)
            ) {
              if (!isAssistantSpeakingRef.current) {
                audioLevelRef.current = 0;
              }
              return;
            }

            audioLevelRef.current = rms;
            sendUplinkFrame(buffer);
          } finally {
            recycleWorkletBuffer(buffer);
          }
        };

        ws.onopen = () => {
          if (myConnectionId !== connectionIdRef.current) {
            ws.close(1000, 'stale_socket');
            return;
          }
          const cur = settingsRef.current;
          const historyForStart =
            recentMessagesRef.current.length > 0
              ? recentMessagesRef.current.slice(-10)
              : context.recentMessages.slice(-10);
          ws.send(
            JSON.stringify({
              type: 'start',
              voiceId: cur.voiceId,
              voiceType: cur.voiceType,
              preferredName: context.preferredName,
              languageMode: cur.languageMode,
              arabicDialect: cur.arabicDialect,
              toneStyle: cur.toneStyle,
              interruptible: cur.interruptible,
              memories: cur.memoryEnabled
                ? context.memories.slice(0, 12).map(({ embedding: _e, ...rest }) => rest)
                : [],
              recentMessages: historyForStart.map((m) => ({
                role: m.role,
                content: m.content,
                mode: m.mode,
              })),
              ...(overrides?.greetingPrompt ? { greetingPrompt: overrides.greetingPrompt } : {}),
            }),
          );

          clearPingTimer();
          pingTimerRef.current = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
            }
          }, PING_INTERVAL_MS);
        };

        ws.onmessage = (event) => {
          if (myConnectionId !== connectionIdRef.current) return;
          let payload: {
            type: string;
            data?: string;
            seq?: number;
            ts?: number;
            text?: string;
            message?: string;
            source?: string;
            turnCount?: number;
            voiceType?: string;
            voiceId?: string;
          };
          try {
            payload = JSON.parse(event.data);
          } catch {
            return;
          }

          if (payload.type === 'pong' && typeof payload.ts === 'number') {
            const rttMs = Math.max(0, Math.round(performance.now() - payload.ts));
            if (rttMs >= HIGH_RTT_MS) {
              markNetworkLag('high-rtt', { rttMs });
            }
            return;
          }

          if (payload.type === 'ready') {
            reconnectAttemptsRef.current = 0;
            droppedFramesRef.current = 0;
            clientInterruptedPendingRef.current = false;
            serverTurnGeneratingRef.current = false;
            if (clientInterruptClearTimerRef.current !== null) {
              window.clearTimeout(clientInterruptClearTimerRef.current);
              clientInterruptClearTimerRef.current = null;
            }
            clearNetworkLag();
            setSwitchingVoiceType(null);
            if (sessionStartMsRef.current === 0) sessionStartMsRef.current = Date.now();
            liveActiveRef.current = true;
            setLiveActive(true);
            setCompanionState(overrides?.greetingPrompt ? 'thinking' : 'listening');
            setMicGate(mutedRef.current || Boolean(overrides?.greetingPrompt), true);
            syncWorkletAssistantState(false, 0);
            logAudio('session-ready', {
              isReconnect,
              isVoiceSwitch: Boolean(overrides?.isVoiceSwitch),
              voiceType: settingsRef.current.voiceType,
              voiceId: settingsRef.current.voiceId,
              interruptible: settingsRef.current.interruptible,
              jitterBufferMs: DEFAULT_JITTER_BUFFER_MS,
            });
          } else if (payload.type === 'voiceChangeRequested' && isVoiceType(payload.voiceType)) {
            const nextType = payload.voiceType;
            const nextVoiceId = payload.voiceId || getVoiceCharacter(nextType).voiceId;
            pendingVoiceSwitchRef.current = {
              voiceType: nextType,
              voiceId: nextVoiceId,
              sawPostToolAudio: false,
            };
            setSwitchingVoiceType(nextType);
            setMicGate(true, true);
            clearVoiceSwitchTimer();
            voiceSwitchTimerRef.current = window.setTimeout(() => {
              voiceSwitchTimerRef.current = null;
              if (pendingVoiceSwitchRef.current) {
                executePendingVoiceSwitchRef.current();
              }
            }, VOICE_SWITCH_IDLE_WAIT_MS);
            logAudio('voice-change-requested', {
              targetVoiceType: nextType,
              targetVoiceId: nextVoiceId,
            });
          } else if (payload.type === 'inputTranscript' && payload.text) {
            pendingUserTextRef.current += payload.text;
            setLiveInputTranscript(pendingUserTextRef.current.trim());
            // Never yank UI out of speaking while scheduled assistant audio is still playing
            if (!isAssistantSpeakingRef.current && !schedulerRef.current!.hasAudioInFlight) {
              setCompanionState('listening');
            }
          } else if (payload.type === 'outputTranscript' && payload.text) {
            if (clientInterruptedPendingRef.current) {
              return;
            }
            serverTurnGeneratingRef.current = true;
            pendingAssistantTextRef.current += payload.text;
            setLiveOutputTranscript(pendingAssistantTextRef.current.trim());
          } else if (payload.type === 'audio' && payload.data) {
            if (clientInterruptedPendingRef.current) {
              return;
            }
            serverTurnGeneratingRef.current = true;
            schedulePcmChunk(payload.data, payload.seq ?? 0, payload.ts);
          } else if (payload.type === 'interrupted') {
            if (payload.source === 'user') {
              return;
            }
            serverTurnGeneratingRef.current = false;
            if (clientInterruptClearTimerRef.current !== null) {
              window.clearTimeout(clientInterruptClearTimerRef.current);
              clientInterruptClearTimerRef.current = null;
            }
            if (clientInterruptedPendingRef.current) {
              clientInterruptedPendingRef.current = false;
              flushPlaybackQueue('server-interrupted-ack', true);
              if (!isAssistantSpeakingRef.current) {
                setCompanionState('listening');
              }
              return;
            }
            // Genuine server-confirmed interruption clears the entire playback queue immediately
            interruptCountRef.current += 1;
            liveTurnEpochRef.current += 1;
            flushPlaybackQueue('server-interrupted', true);
            commitPendingTurn();
            setCompanionState('listening');
          } else if (payload.type === 'turnComplete') {
            serverTurnGeneratingRef.current = false;
            if (clientInterruptClearTimerRef.current !== null) {
              window.clearTimeout(clientInterruptClearTimerRef.current);
              clientInterruptClearTimerRef.current = null;
            }
            if (clientInterruptedPendingRef.current) {
              clientInterruptedPendingRef.current = false;
              return;
            }
            turnCountRef.current += 1;
            const curCtx = outputCtxRef.current;
            const { toSchedule, turnFinishedImmediately } = schedulerRef.current!.markTurnComplete(
              curCtx?.currentTime ?? 0,
            );
            clearPrimeTimer();
            if (toSchedule.length > 0) {
              logAudio('turn-complete-flush-tail', { chunks: toSchedule.length });
              startScheduledUnits(toSchedule);
            }
            commitPendingTurn();
            logAudio('turn-complete', {
              turnCount: turnCountRef.current,
              activeSources: schedulerRef.current!.activeSourceCount,
              turnFinishedImmediately,
            });
            if (turnFinishedImmediately) {
              finishAssistantTurn('turnComplete-empty');
            }
          } else if (payload.type === 'error') {
            logAudio('server-error', { message: payload.message });
            callbacksRef.current.onError(payload.message || 'حدث خطأ في الاتصال الصوتي.');
            intentionalCloseRef.current = true;
            stopLiveVoice();
            setCompanionState('error');
          }
        };

        ws.onclose = (closeEvent) => {
          if (myConnectionId !== connectionIdRef.current) return;
          teardownCaptureAndStreams(false);
          wsRef.current = null;
          if (intentionalCloseRef.current) return;

          logAudio('socket-closed', {
            code: closeEvent.code,
            reason: closeEvent.reason || 'none',
            wasClean: closeEvent.wasClean,
            attempt: reconnectAttemptsRef.current + 1,
          });

          const canRetry =
            !NON_RETRYABLE_CLOSE_CODES.has(closeEvent.code) &&
            reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS &&
            Boolean(lastContextRef.current);

          if (canRetry && lastContextRef.current) {
            const delay = getReconnectDelayMs(reconnectAttemptsRef.current);
            reconnectAttemptsRef.current += 1;
            setNetworkLag(true);
            setCompanionState('reconnecting');
            reconnectTimerRef.current = window.setTimeout(() => {
              if (!intentionalCloseRef.current && lastContextRef.current) {
                void openLiveSocket(lastContextRef.current, true);
              }
            }, delay);
          } else {
            commitPendingTurn();
            clearNetworkLag();
            clearVoiceSwitchTimer();
            pendingVoiceSwitchRef.current = null;
            setSwitchingVoiceType(null);
            liveActiveRef.current = false;
            setLiveActive(false);
            setCompanionState('error');
            callbacksRef.current.onError(
              closeEvent.code === 1008
                ? 'تم رفض الاتصال الصوتي من الخادم. أعد تحميل الصفحة وحاول مجدداً.'
                : 'انقطع الاتصال الصوتي المباشر. يمكنك إعادة المحاولة أو المتابعة كتابةً.',
            );
          }
        };

        ws.onerror = () => {
          if (myConnectionId !== connectionIdRef.current) return;
          logAudio('socket-error');
        };
      } catch (err) {
        if (myConnectionId !== connectionIdRef.current) return;
        teardownCaptureAndStreams(false);
        clearNetworkLag();
        clearVoiceSwitchTimer();
        pendingVoiceSwitchRef.current = null;
        setSwitchingVoiceType(null);
        liveActiveRef.current = false;
        setLiveActive(false);
        setCompanionState('error');
        const name = err instanceof DOMException ? err.name : '';
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'AUDIOWORKLET_UNSUPPORTED') {
          callbacksRef.current.onError(
            'المتصفح الحالي أو الاتصال غير الآمن لا يدعم AudioWorklet للصوت المباشر. افتح التطبيق عبر HTTPS وحدّث المتصفح.',
          );
        } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          callbacksRef.current.onError(
            'لم يُمنح إذن الميكروفون. اسمح بالوصول إلى الميكروفون من شريط المتصفح ثم أعد المحاولة.',
          );
        } else if (name === 'NotFoundError') {
          callbacksRef.current.onError('لم يُعثر على ميكروفون متصل بهذا الجهاز.');
        } else {
          callbacksRef.current.onError(
            'تعذّر بدء المحادثة الصوتية. تأكد من الاتصال بالإنترنت وإذن الميكروفون.',
          );
        }
      }
    },
    [
      audioLevelRef,
      clearNetworkLag,
      clearPingTimer,
      clearPrimeTimer,
      clearVoiceSwitchTimer,
      commitPendingTurn,
      ensureAudioContexts,
      finishAssistantTurn,
      flushPlaybackQueue,
      markNetworkLag,
      schedulePcmChunk,
      setMicGate,
      startScheduledUnits,
      stopLiveVoice,
      stopTtsPlayback,
      syncOutputPitchShift,
      syncWorkletAssistantState,
      teardownCaptureAndStreams,
    ],
  );

  openLiveSocketRef.current = openLiveSocket;

  const interruptAssistant = useCallback(() => {
    stopTtsPlayback();
    callbacksRef.current.onBargeInInterrupted?.();
    if (liveActiveRef.current) {
      flushPlaybackQueue('manual-interrupt', true);
      if (clientInterruptClearTimerRef.current !== null) {
        window.clearTimeout(clientInterruptClearTimerRef.current);
        clientInterruptClearTimerRef.current = null;
      }
      if (serverTurnGeneratingRef.current) {
        clientInterruptedPendingRef.current = true;
        clientInterruptClearTimerRef.current = window.setTimeout(() => {
          clientInterruptClearTimerRef.current = null;
          clientInterruptedPendingRef.current = false;
          serverTurnGeneratingRef.current = false;
        }, 900);
      } else {
        clientInterruptedPendingRef.current = false;
      }
      interruptCountRef.current += 1;
      liveTurnEpochRef.current += 1;
      commitPendingTurn();
      setCompanionState('listening');
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
      }
    }
  }, [commitPendingTurn, flushPlaybackQueue, stopTtsPlayback]);

  const sendLiveText = useCallback(
    (text: string): boolean => {
      if (!liveActiveRef.current || wsRef.current?.readyState !== WebSocket.OPEN) {
        return false;
      }
      if (outputCtxRef.current?.state === 'suspended') {
        void outputCtxRef.current.resume().catch(() => {});
      }
      if (clientInterruptClearTimerRef.current !== null) {
        window.clearTimeout(clientInterruptClearTimerRef.current);
        clientInterruptClearTimerRef.current = null;
      }
      clientInterruptedPendingRef.current = false;
      if (isAssistantSpeakingRef.current || schedulerRef.current?.hasAudioInFlight) {
        flushPlaybackQueue('user-text-interrupt', true);
        commitPendingTurn();
      }
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
      pendingUserTextRef.current = text;
      setLiveInputTranscript(text);
      setCompanionState('thinking');
      return true;
    },
    [commitPendingTurn, flushPlaybackQueue],
  );

  const sendLiveVideoFrame = useCallback(
    (
      base64Jpeg: string,
      source: 'camera' | 'image' = 'camera',
      force = false,
    ): boolean => {
      const ws = wsRef.current;
      if (!liveActiveRef.current || !ws || ws.readyState !== WebSocket.OPEN) {
        return false;
      }
      if (ws.bufferedAmount > 512 * 1024) {
        return false;
      }
      const approxBytes = Math.floor((base64Jpeg.length * 3) / 4);
      if (!visionRateLimiterRef.current!.shouldSend(Date.now(), approxBytes, force)) {
        return false;
      }
      ws.send(
        JSON.stringify({
          type: 'video',
          data: base64Jpeg,
          mimeType: 'image/jpeg',
          source,
        }),
      );
      return true;
    },
    [],
  );

  const sendLiveMediaContext = useCallback(
    (params: {
      label: string;
      kind: AttachmentKind;
      extractedText?: string;
      userQuestion?: string;
      imageBase64Jpeg?: string;
    }): boolean => {
      const ws = wsRef.current;
      if (!liveActiveRef.current || !ws || ws.readyState !== WebSocket.OPEN) {
        return false;
      }
      if (outputCtxRef.current?.state === 'suspended') {
        void outputCtxRef.current.resume().catch(() => {});
      }
      if (clientInterruptClearTimerRef.current !== null) {
        window.clearTimeout(clientInterruptClearTimerRef.current);
        clientInterruptClearTimerRef.current = null;
      }
      clientInterruptedPendingRef.current = false;
      if (isAssistantSpeakingRef.current || schedulerRef.current?.hasAudioInFlight) {
        flushPlaybackQueue('user-media-context', true);
        commitPendingTurn();
      }
      if (params.imageBase64Jpeg) {
        sendLiveVideoFrame(params.imageBase64Jpeg, 'image', true);
      }
      ws.send(
        JSON.stringify({
          type: 'mediaContext',
          label: params.label,
          kind: params.kind,
          extractedText: params.extractedText || '',
          userQuestion: params.userQuestion || '',
        }),
      );
      setCompanionState('thinking');
      return true;
    },
    [commitPendingTurn, flushPlaybackQueue, sendLiveVideoFrame],
  );

  const speakText = useCallback(
    async (
      text: string,
      messageId: string,
      overrideVoiceId?: string,
      overrideVoiceType?: VoiceType,
    ) => {
      if (playingMessageId === messageId || loadingMessageId === messageId) {
        stopTtsPlayback();
        return;
      }

      stopTtsPlayback();
      const myTtsEpoch = ++ttsEpochRef.current;
      const abort = new AbortController();
      ttsAbortRef.current = abort;
      setLoadingMessageId(messageId);

      try {
        const s = settingsRef.current;
        const activeType = overrideVoiceType ?? s.voiceType;
        const effectiveSemitones = getEffectivePitchSemitones(activeType, s.childPitchEnabled);
        if (effectiveSemitones > 0) {
          ensureAudioContexts();
        }
        const { blob, usage } = await synthesizeSpeech({
          text,
          voiceId: overrideVoiceId || s.voiceId,
          voiceType: activeType,
          toneStyle: s.toneStyle,
          language: s.languageMode,
          signal: abort.signal,
        });
        if (abort.signal.aborted || myTtsEpoch !== ttsEpochRef.current) return;

        callbacksRef.current.onUsageRecorded(usage);

        // Route child voice WAV playback through the pitch-shift AudioWorklet when enabled
        if (effectiveSemitones > 0 && outputCtxRef.current && gainNodeRef.current) {
          const { outputCtx } = ensureAudioContexts();
          if (outputCtx.state === 'suspended') {
            await outputCtx.resume().catch(() => {});
          }
          await syncOutputPitchShift(activeType, true);
          const rawBuf = await blob.arrayBuffer();
          if (abort.signal.aborted || myTtsEpoch !== ttsEpochRef.current) return;
          const decoded = await outputCtx.decodeAudioData(rawBuf.slice(0));
          if (abort.signal.aborted || myTtsEpoch !== ttsEpochRef.current) return;
          const src = outputCtx.createBufferSource();
          src.buffer = decoded;
          src.playbackRate.value = s.speechRate;
          src.connect(gainNodeRef.current);
          ttsBufferSourceRef.current = src;

          let pulseId: number | null = null;
          let phase = 0;
          const stepPulse = () => {
            if (ttsBufferSourceRef.current === src && myTtsEpoch === ttsEpochRef.current) {
              phase += 0.14;
              audioLevelRef.current = 0.28 + Math.abs(Math.sin(phase)) * 0.42;
              pulseId = requestAnimationFrame(stepPulse);
            }
          };
          src.onended = () => {
            if (pulseId !== null) cancelAnimationFrame(pulseId);
            if (ttsBufferSourceRef.current === src && myTtsEpoch === ttsEpochRef.current) {
              stopTtsPlayback();
            }
          };
          setLoadingMessageId(null);
          setPlayingMessageId(messageId);
          if (!liveActiveRef.current) setCompanionState('speaking');
          pulseId = requestAnimationFrame(stepPulse);
          src.start(0);
          return;
        }

        const url = URL.createObjectURL(blob);
        if (abort.signal.aborted || myTtsEpoch !== ttsEpochRef.current) {
          URL.revokeObjectURL(url);
          return;
        }
        ttsUrlRef.current = url;
        const audio = new Audio(url);
        (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
        audio.volume = s.volume;
        audio.playbackRate = s.speechRate;
        ttsAudioRef.current = audio;

        let pulseId: number | null = null;
        let phase = 0;
        const stepPulse = () => {
          if (ttsAudioRef.current === audio && !audio.paused && myTtsEpoch === ttsEpochRef.current) {
            phase += 0.14;
            audioLevelRef.current = 0.28 + Math.abs(Math.sin(phase)) * 0.42;
            pulseId = requestAnimationFrame(stepPulse);
          }
        };

        audio.onplay = () => {
          if (myTtsEpoch !== ttsEpochRef.current) {
            audio.pause();
            return;
          }
          setLoadingMessageId(null);
          setPlayingMessageId(messageId);
          if (!liveActiveRef.current) setCompanionState('speaking');
          pulseId = requestAnimationFrame(stepPulse);
        };
        audio.onended = () => {
          if (pulseId !== null) cancelAnimationFrame(pulseId);
          if (myTtsEpoch === ttsEpochRef.current) stopTtsPlayback();
        };
        audio.onerror = () => {
          if (pulseId !== null) cancelAnimationFrame(pulseId);
          if (myTtsEpoch === ttsEpochRef.current) {
            stopTtsPlayback();
            callbacksRef.current.onError('تعذّر تشغيل الملف الصوتي.');
          }
        };

        await audio.play();
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError' || myTtsEpoch !== ttsEpochRef.current) return;
        stopTtsPlayback();
        callbacksRef.current.onError(
          err instanceof Error ? err.message : 'تعذّر توليد الصوت في الوقت الحالي.',
        );
      }
    },
    [
      audioLevelRef,
      ensureAudioContexts,
      loadingMessageId,
      playingMessageId,
      stopTtsPlayback,
      syncOutputPitchShift,
    ],
  );

  const toggleDictation = useCallback(
    async (onTranscript: (text: string) => void) => {
      if (isDictating) {
        mediaRecorderRef.current?.stop();
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        callbacksRef.current.onError('الإملاء الصوتي غير مدعوم في هذا المتصفح.');
        return;
      }

      try {
        stopTtsPlayback();
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        dictateStreamRef.current = stream;
        dictateChunksRef.current = [];

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : 'audio/mp4';

        const recorder = new MediaRecorder(stream, { mimeType });
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) dictateChunksRef.current.push(ev.data);
        };

        recorder.onstop = async () => {
          setIsDictating(false);
          dictateStreamRef.current?.getTracks().forEach((t) => t.stop());
          dictateStreamRef.current = null;
          mediaRecorderRef.current = null;

          const blob = new Blob(dictateChunksRef.current, { type: mimeType });
          dictateChunksRef.current = [];
          if (blob.size < 256) {
            setCompanionState('idle');
            return;
          }

          setIsTranscribing(true);
          setCompanionState('thinking');
          try {
            const buffer = await blob.arrayBuffer();
            const base64 = bytesToBase64(new Uint8Array(buffer));
            const res = await transcribeAudioBlob(base64, mimeType, settingsRef.current.languageMode);
            if (res.usage) callbacksRef.current.onUsageRecorded(res.usage);
            if (res.text) {
              onTranscript(res.text);
            }
          } catch (err) {
            callbacksRef.current.onError(
              err instanceof Error ? err.message : 'تعذّر تحويل الصوت إلى نص.',
            );
          } finally {
            setIsTranscribing(false);
            if (!liveActiveRef.current) setCompanionState('idle');
          }
        };

        recorder.start(250);
        setIsDictating(true);
        setCompanionState('listening');
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        callbacksRef.current.onError(
          name === 'NotAllowedError'
            ? 'لم يُمنح إذن الميكروفون للإملاء الصوتي.'
            : 'تعذّر تشغيل الميكروفون.',
        );
      }
    },
    [isDictating, stopTtsPlayback],
  );

  // Clean up everything (including persistent AudioContexts) on unmount
  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      connectionIdRef.current += 1;
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      if (lagClearTimerRef.current !== null) window.clearTimeout(lagClearTimerRef.current);
      if (voiceSwitchTimerRef.current !== null) window.clearTimeout(voiceSwitchTimerRef.current);
      if (clientInterruptClearTimerRef.current !== null) {
        window.clearTimeout(clientInterruptClearTimerRef.current);
      }
      wsRef.current?.close(1000, 'unmount');
      teardownCaptureAndStreams(true);
      ttsAbortRef.current?.abort();
      ttsBufferSourceRef.current?.stop();
      ttsAudioRef.current?.pause();
      if (ttsUrlRef.current) URL.revokeObjectURL(ttsUrlRef.current);
      dictateStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [teardownCaptureAndStreams]);

  return {
    liveActive,
    muted,
    setMuted,
    networkLag,
    switchingVoiceType,
    companionState,
    setCompanionState,
    liveInputTranscript,
    liveOutputTranscript,
    playingMessageId,
    loadingMessageId,
    isDictating,
    isTranscribing,
    audioLevelRef,
    startLiveVoice: (ctx: LiveStartContext) => openLiveSocket(ctx, false),
    switchLiveVoice: (voiceId: string, ctx: LiveStartContext, voiceType?: VoiceType) =>
      performLiveVoiceSwitch(voiceId, ctx, voiceType, { withGreeting: true }),
    stopLiveVoice,
    interruptAssistant,
    sendLiveText,
    sendLiveVideoFrame,
    sendLiveMediaContext,
    speakText,
    stopTtsPlayback,
    toggleDictation,
  };
}
