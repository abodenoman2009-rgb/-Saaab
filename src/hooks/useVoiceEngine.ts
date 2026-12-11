import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bytesToBase64,
  computeRmsLevel,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
} from '../../packages/shared/audio';
import { estimateUsageCostUsd } from '../../packages/shared/persona';
import { getReconnectDelayMs, transitionCompanionState } from '../../packages/shared/state';
import type { CompanionState, MemoryItem, Message, UserSettings } from '../../packages/shared/types';
import { synthesizeSpeech, transcribeAudioBlob, type UsagePayload } from '../lib/api';

interface LiveStartContext {
  preferredName: string;
  memories: MemoryItem[];
  recentMessages: Array<Pick<Message, 'role' | 'content' | 'mode'>>;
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
  onUsageRecorded: (usage: UsagePayload) => void;
  onError: (message: string) => void;
}

const MAX_RECONNECT_ATTEMPTS = 3;

export function useVoiceEngine(options: UseVoiceEngineOptions) {
  const [liveActive, setLiveActive] = useState(false);
  const [muted, setMuted] = useState(false);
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
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef(0);
  const rafLevelRef = useRef<number | null>(null);

  const pendingUserTextRef = useRef('');
  const pendingAssistantTextRef = useRef('');
  const intentionalCloseRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const lastContextRef = useRef<LiveStartContext | null>(null);
  const sessionStartMsRef = useRef(0);
  const turnCountRef = useRef(0);
  const interruptCountRef = useRef(0);

  // Unary WAV TTS player refs
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);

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

  const flushPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const stopTtsPlayback = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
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
      setCompanionState((prev) => transitionCompanionState(prev, { type: 'SPEAKING_END', liveActive: false }));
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
      callbacksRef.current.onLiveTurnCommitted({
        userText,
        assistantText,
        voiceId: settingsRef.current.voiceId,
      });
    }
  }, []);

  const teardownAudioGraph = useCallback(() => {
    if (rafLevelRef.current !== null) {
      cancelAnimationFrame(rafLevelRef.current);
      rafLevelRef.current = null;
    }
    flushPlaybackQueue();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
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
    audioLevelRef.current = 0;
  }, [audioLevelRef, flushPlaybackQueue]);

  const stopLiveVoice = useCallback(() => {
    intentionalCloseRef.current = true;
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

    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        } catch {
          // ignore
        }
      }
      wsRef.current.close();
      wsRef.current = null;
    }

    commitPendingTurn();
    teardownAudioGraph();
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
  }, [commitPendingTurn, teardownAudioGraph]);

  const schedulePcmChunk = useCallback((base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    const gain = gainNodeRef.current;
    if (!ctx || !gain) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const floats = pcm16Base64ToFloat32(base64Pcm);
    if (floats.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, floats.length, 24000);
    audioBuffer.copyToChannel(new Float32Array(floats), 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = settingsRef.current.speechRate;
    source.connect(gain);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + audioBuffer.duration / settingsRef.current.speechRate;

    activeSourcesRef.current.add(source);
    setCompanionState('speaking');

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0 && liveActiveRef.current) {
        setCompanionState((prev) =>
          prev === 'speaking'
            ? transitionCompanionState(prev, {
                type: 'SPEAKING_END',
                liveActive: settingsRef.current.continuousVoice,
              })
            : prev,
        );
      }
    };

    source.start(startAt);
  }, []);

  const openLiveSocket = useCallback(
    async (context: LiveStartContext, isReconnect: boolean) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        callbacksRef.current.onError(
          'المتصفح الحالي لا يدعم الوصول إلى الميكروفون. يمكنك استخدام المحادثة الكتابية بحرية.',
        );
        setCompanionState('error');
        return;
      }

      if (!isReconnect) {
        stopTtsPlayback();
        intentionalCloseRef.current = false;
        reconnectAttemptsRef.current = 0;
        lastContextRef.current = context;
        setLiveInputTranscript('');
        setLiveOutputTranscript('');
        pendingUserTextRef.current = '';
        pendingAssistantTextRef.current = '';
        setCompanionState('connecting');
      } else {
        setCompanionState('reconnecting');
      }

      try {
        const s = settingsRef.current;
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: s.noiseSuppression,
            noiseSuppression: s.noiseSuppression,
            autoGainControl: s.noiseSuppression,
          },
        });
        micStreamRef.current = stream;

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const inputCtx = new AudioCtx({ sampleRate: 16000 });
        const outputCtx = new AudioCtx({ sampleRate: 24000 });
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;

        const gain = outputCtx.createGain();
        gain.gain.value = s.volume;
        const analyser = outputCtx.createAnalyser();
        analyser.fftSize = 256;
        gain.connect(analyser);
        analyser.connect(outputCtx.destination);
        gainNodeRef.current = gain;
        analyserRef.current = analyser;
        nextStartTimeRef.current = outputCtx.currentTime;

        const freqBins = new Uint8Array(analyser.frequencyBinCount);
        const pollOutputLevel = () => {
          if (activeSourcesRef.current.size > 0 && analyserRef.current) {
            analyserRef.current.getByteTimeDomainData(freqBins);
            let sum = 0;
            for (let i = 0; i < freqBins.length; i++) {
              const norm = (freqBins[i] - 128) / 128;
              sum += norm * norm;
            }
            audioLevelRef.current = Math.min(1, Math.sqrt(sum / freqBins.length) * 3.8);
          }
          rafLevelRef.current = requestAnimationFrame(pollOutputLevel);
        };
        rafLevelRef.current = requestAnimationFrame(pollOutputLevel);

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          const cur = settingsRef.current;
          ws.send(
            JSON.stringify({
              type: 'start',
              voiceId: cur.voiceId,
              preferredName: context.preferredName,
              languageMode: cur.languageMode,
              arabicDialect: cur.arabicDialect,
              toneStyle: cur.toneStyle,
              memories: cur.memoryEnabled
                ? context.memories.slice(0, 12).map(({ embedding: _e, ...rest }) => rest)
                : [],
              recentMessages: context.recentMessages.slice(-8).map((m) => ({
                role: m.role,
                content: m.content,
                mode: m.mode,
              })),
            }),
          );
        };

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);

        let loudFrames = 0;
        processor.onaudioprocess = (event) => {
          if (mutedRef.current) {
            if (activeSourcesRef.current.size === 0) audioLevelRef.current = 0;
            return;
          }
          const samples = event.inputBuffer.getChannelData(0);
          const rms = computeRmsLevel(samples);
          if (activeSourcesRef.current.size === 0) {
            audioLevelRef.current = rms;
          } else if (settingsRef.current.interruptible && rms > 0.34) {
            loudFrames += 1;
            if (loudFrames >= 3) {
              loudFrames = 0;
              flushPlaybackQueue();
              interruptCountRef.current += 1;
              setCompanionState('listening');
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'interrupt' }));
              }
            }
          } else {
            loudFrames = 0;
          }

          if (ws.readyState === WebSocket.OPEN && liveActiveRef.current) {
            const base64 = float32ToPcm16Base64(samples, inputCtx.sampleRate, 16000);
            ws.send(JSON.stringify({ type: 'audio', data: base64 }));
          }
        };

        ws.onmessage = (event) => {
          let payload: {
            type: string;
            data?: string;
            text?: string;
            message?: string;
          };
          try {
            payload = JSON.parse(event.data);
          } catch {
            return;
          }

          if (payload.type === 'ready') {
            reconnectAttemptsRef.current = 0;
            if (sessionStartMsRef.current === 0) sessionStartMsRef.current = Date.now();
            setLiveActive(true);
            setCompanionState('listening');
          } else if (payload.type === 'inputTranscript' && payload.text) {
            pendingUserTextRef.current += payload.text;
            setLiveInputTranscript(pendingUserTextRef.current.trim());
            if (activeSourcesRef.current.size === 0) {
              setCompanionState('listening');
            }
          } else if (payload.type === 'outputTranscript' && payload.text) {
            pendingAssistantTextRef.current += payload.text;
            setLiveOutputTranscript(pendingAssistantTextRef.current.trim());
          } else if (payload.type === 'audio' && payload.data) {
            schedulePcmChunk(payload.data);
          } else if (payload.type === 'interrupted') {
            flushPlaybackQueue();
            interruptCountRef.current += 1;
            commitPendingTurn();
            setCompanionState('listening');
          } else if (payload.type === 'turnComplete') {
            turnCountRef.current += 1;
            commitPendingTurn();
            if (activeSourcesRef.current.size === 0) {
              if (!settingsRef.current.continuousVoice) {
                setMuted(true);
              }
              setCompanionState('listening');
            }
          } else if (payload.type === 'error') {
            callbacksRef.current.onError(payload.message || 'حدث خطأ في الاتصال الصوتي.');
            intentionalCloseRef.current = true;
            stopLiveVoice();
            setCompanionState('error');
          }
        };

        ws.onclose = () => {
          teardownAudioGraph();
          wsRef.current = null;
          if (intentionalCloseRef.current) return;

          if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS && lastContextRef.current) {
            const delay = getReconnectDelayMs(reconnectAttemptsRef.current);
            reconnectAttemptsRef.current += 1;
            setCompanionState('reconnecting');
            reconnectTimerRef.current = window.setTimeout(() => {
              if (!intentionalCloseRef.current && lastContextRef.current) {
                void openLiveSocket(lastContextRef.current, true);
              }
            }, delay);
          } else {
            commitPendingTurn();
            setLiveActive(false);
            setCompanionState('error');
            callbacksRef.current.onError('انقطع الاتصال الصوتي المباشر. يمكنك إعادة المحاولة أو المتابعة كتابةً.');
          }
        };

        ws.onerror = () => {
          // handled inside onclose
        };
      } catch (err) {
        teardownAudioGraph();
        setLiveActive(false);
        setCompanionState('error');
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          callbacksRef.current.onError(
            'لم يُمنح إذن الميكروفون. اسمح بالوصول إلى الميكروفون من شريط المتصفح ثم أعد المحاولة.',
          );
        } else if (name === 'NotFoundError') {
          callbacksRef.current.onError('لم يُعثر على ميكروفون متصل بهذا الجهاز.');
        } else {
          callbacksRef.current.onError('تعذّر بدء المحادثة الصوتية. تأكد من الاتصال بالإنترنت وإذن الميكروفون.');
        }
      }
    },
    [audioLevelRef, commitPendingTurn, flushPlaybackQueue, schedulePcmChunk, stopLiveVoice, stopTtsPlayback, teardownAudioGraph],
  );

  const interruptAssistant = useCallback(() => {
    if (liveActiveRef.current) {
      flushPlaybackQueue();
      interruptCountRef.current += 1;
      commitPendingTurn();
      setCompanionState('listening');
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
      }
    } else {
      stopTtsPlayback();
    }
  }, [commitPendingTurn, flushPlaybackQueue, stopTtsPlayback]);

  const sendLiveText = useCallback((text: string): boolean => {
    if (!liveActiveRef.current || wsRef.current?.readyState !== WebSocket.OPEN) {
      return false;
    }
    wsRef.current.send(JSON.stringify({ type: 'text', text }));
    pendingUserTextRef.current = text;
    setLiveInputTranscript(text);
    setCompanionState('thinking');
    return true;
  }, []);

  const speakText = useCallback(
    async (text: string, messageId: string, overrideVoiceId?: string) => {
      if (playingMessageId === messageId || loadingMessageId === messageId) {
        stopTtsPlayback();
        return;
      }

      stopTtsPlayback();
      const abort = new AbortController();
      ttsAbortRef.current = abort;
      setLoadingMessageId(messageId);

      try {
        const s = settingsRef.current;
        const { blob, usage } = await synthesizeSpeech({
          text,
          voiceId: overrideVoiceId || s.voiceId,
          toneStyle: s.toneStyle,
          language: s.languageMode,
          signal: abort.signal,
        });
        if (abort.signal.aborted) return;

        callbacksRef.current.onUsageRecorded(usage);
        const url = URL.createObjectURL(blob);
        ttsUrlRef.current = url;
        const audio = new Audio(url);
        audio.volume = s.volume;
        audio.playbackRate = s.speechRate;
        ttsAudioRef.current = audio;

        let pulseId: number | null = null;
        let phase = 0;
        const stepPulse = () => {
          if (ttsAudioRef.current && !ttsAudioRef.current.paused) {
            phase += 0.14;
            audioLevelRef.current = 0.28 + Math.abs(Math.sin(phase)) * 0.42;
            pulseId = requestAnimationFrame(stepPulse);
          }
        };

        audio.onplay = () => {
          setLoadingMessageId(null);
          setPlayingMessageId(messageId);
          if (!liveActiveRef.current) setCompanionState('speaking');
          pulseId = requestAnimationFrame(stepPulse);
        };
        audio.onended = () => {
          if (pulseId !== null) cancelAnimationFrame(pulseId);
          stopTtsPlayback();
        };
        audio.onerror = () => {
          if (pulseId !== null) cancelAnimationFrame(pulseId);
          stopTtsPlayback();
          callbacksRef.current.onError('تعذّر تشغيل الملف الصوتي.');
        };

        await audio.play();
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        stopTtsPlayback();
        callbacksRef.current.onError(
          err instanceof Error ? err.message : 'تعذّر توليد الصوت في الوقت الحالي.',
        );
      }
    },
    [audioLevelRef, loadingMessageId, playingMessageId, stopTtsPlayback],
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
            echoCancellation: settingsRef.current.noiseSuppression,
            noiseSuppression: settingsRef.current.noiseSuppression,
            autoGainControl: settingsRef.current.noiseSuppression,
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

  // Clean up everything on unmount
  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      teardownAudioGraph();
      ttsAbortRef.current?.abort();
      ttsAudioRef.current?.pause();
      if (ttsUrlRef.current) URL.revokeObjectURL(ttsUrlRef.current);
      dictateStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [teardownAudioGraph]);

  return {
    liveActive,
    muted,
    setMuted,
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
    stopLiveVoice,
    interruptAssistant,
    sendLiveText,
    speakText,
    stopTtsPlayback,
    toggleDictation,
  };
}
