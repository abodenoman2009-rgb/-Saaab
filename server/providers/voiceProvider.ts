import {
  ActivityHandling,
  EndSensitivity,
  type FunctionDeclaration,
  type LiveServerMessage,
  Modality,
  type Session,
  StartSensitivity,
  Type,
} from '@google/genai';
import {
  buildCompanionSystemInstruction,
  buildTtsStylePrompt,
  detectLanguage,
  stripMarkdownForSpeech,
} from '../../packages/shared/persona.ts';
import {
  CURATED_VOICES,
  DEFAULT_VOICE_ID,
  type ArabicDialect,
  type LanguageMode,
  type MemoryItem,
  type Message,
  type ToneStyle,
  type VoicePreset,
  type VoiceType,
} from '../../packages/shared/types.ts';
import { getVoiceCharacter } from '../../packages/shared/voiceProfiles.ts';
import { ai, liveAi, MODELS, ttsAi } from './aiProvider.ts';

export const CHANGE_VOICE_TOOL_DECLARATION: FunctionDeclaration = {
  name: 'change_voice',
  description:
    'يغيّر صوت وشخصية المساعد الصوتي المباشر عندما يطلب المستخدم ذلك بأي صياغة عربية أو إنجليزية، مثل: "غيّر صوتك إلى بنت"، "تكلم بصوت امرأة"، "حوّل صوتك لرجل"، "خلي صوتك شاب"، "تكلم بصوت طفل"، "احكي مثل ولد صغير"، "غيّر صوتك إلى طفلة"، "تكلمي بصوت بنت صغيرة"، "switch your voice to male/female/boy/girl". استدعِ هذه الأداة فوراً بالنوع الأقرب لطلب المستخدم.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      voice_type: {
        type: Type.STRING,
        enum: ['male', 'female', 'child_boy', 'child_girl'],
        description:
          'نوع الصوت المطلوب: male (رجل هادئ ورزين)، female (امرأة أو بنت بصوت ناعم وواضح)، child_boy (طفل ولد مرح وبسيط)، child_girl (طفلة بنت مرحة وبسيطة).',
      },
    },
    required: ['voice_type'],
  },
};

export interface SynthesizeOptions {
  voiceId: string;
  voiceType?: VoiceType;
  toneStyle: ToneStyle;
  language: LanguageMode;
  signal?: AbortSignal;
}

export interface LiveSessionOptions {
  voiceId: string;
  voiceType: VoiceType;
  preferredName?: string;
  languageMode: LanguageMode;
  arabicDialect: ArabicDialect;
  toneStyle: ToneStyle;
  interruptible?: boolean;
  memories: MemoryItem[];
  recentMessages: Array<Pick<Message, 'role' | 'content' | 'mode'>>;
}

export interface VoiceProvider {
  readonly name: string;
  listVoices(): Promise<VoicePreset[]>;
  synthesize(text: string, options: SynthesizeOptions): Promise<{ audioBuffer: Buffer; mimeType: string; chars: number; model: string }>;
  transcribe(audioBase64: string, mimeType: string, languageMode: LanguageMode): Promise<{ text: string; model: string }>;
  connectLive(
    options: LiveSessionOptions,
    handlers: {
      onMessage: (message: LiveServerMessage) => void;
      onError: (error: unknown) => void;
      onClose: (reason?: string) => void;
    },
  ): Promise<Session>;
}

let cachedVoices: { expiresAt: number; voices: VoicePreset[] } | null = null;
const VOICE_CACHE_TTL_MS = 10 * 60 * 1000;

class GeminiVoiceProvider implements VoiceProvider {
  readonly name = 'gemini';

  async listVoices(): Promise<VoicePreset[]> {
    if (cachedVoices && cachedVoices.expiresAt > Date.now()) {
      return cachedVoices.voices;
    }

    const merged = new Map<string, VoicePreset>();
    for (const preset of CURATED_VOICES) {
      merged.set(preset.id.toLowerCase(), preset);
    }

    if (liveAi && typeof liveAi.voices?.list === 'function') {
      try {
        const res = await liveAi.voices.list({
          type: ['prebuilt'],
          gender: ['female'],
          page_size: 40,
        });
        for (const v of res.voices ?? []) {
          if (!v.id) continue;
          const key = v.id.toLowerCase();
          if (merged.has(key)) {
            const existing = merged.get(key)!;
            merged.set(key, {
              ...existing,
              accent: v.accent ?? existing.accent,
              pitch: v.pitch ?? existing.pitch,
            });
            continue;
          }
          if (merged.size >= 18) break;
          const display = v.display_name || v.id;
          merged.set(key, {
            id: v.id,
            displayName: display,
            arabicLabel: display,
            gender: 'female',
            toneAr: v.description || 'صوت أنثوي طبيعي متاح عبر مزود Gemini.',
            toneEn: v.description || 'Natural female prebuilt voice provided by Gemini.',
            accent: v.accent ?? undefined,
            pitch: v.pitch ?? undefined,
          });
        }
      } catch (err) {
        console.warn('Could not fetch dynamic voice catalog; using curated male preset list.', err instanceof Error ? err.message : '');
      }
    }

    const voices = Array.from(merged.values());
    cachedVoices = { voices, expiresAt: Date.now() + VOICE_CACHE_TTL_MS };
    return voices;
  }

  async synthesize(
    text: string,
    options: SynthesizeOptions,
  ): Promise<{ audioBuffer: Buffer; mimeType: string; chars: number; model: string }> {
    if (!ttsAi) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }

    const spokenText = stripMarkdownForSpeech(text);
    if (!spokenText) {
      throw new Error('No speakable text provided.');
    }

    const detected =
      options.language === 'auto' ? detectLanguage(spokenText, 'ar') : options.language;
    const style = buildTtsStylePrompt(options.toneStyle, detected, options.voiceType);
    const voiceName = options.voiceId || getVoiceCharacter(options.voiceType).voiceId || DEFAULT_VOICE_ID;

    const response = await ttsAi.models.generateContent({
      model: MODELS.tts,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: spokenText,
              speechMetadata: { style },
            },
          ],
        },
      ],
      config: {
        abortSignal: options.signal,
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const inline = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) {
      throw new Error('TTS service returned an empty audio payload.');
    }

    // Unary Gemini 3.8 TTS returns a complete RIFF WAV file (24kHz mono 16-bit LE)
    const audioBuffer = Buffer.from(inline.data, 'base64');
    return {
      audioBuffer,
      mimeType: inline.mimeType || 'audio/wav',
      chars: spokenText.length,
      model: MODELS.tts,
    };
  }

  async transcribe(
    audioBase64: string,
    mimeType: string,
    languageMode: LanguageMode,
  ): Promise<{ text: string; model: string }> {
    if (!ai) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }

    const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';
    const hint =
      languageMode === 'ar'
        ? 'Transcribe the spoken Arabic accurately into clean Arabic text (preserve the speaker meaning without translating or adding commentary). Return only the transcript.'
        : languageMode === 'en'
          ? 'Transcribe the spoken English accurately without adding commentary. Return only the transcript.'
          : 'Detect whether the speaker uses Arabic (any dialect) or English (or another language) and transcribe accurately in the original language. Return only the transcript.';

    const response = await ai.models.generateContent({
      model: MODELS.transcribe,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: audioBase64,
            },
          },
          { text: hint },
        ],
      },
    });

    return {
      text: (response.text ?? '').trim(),
      model: MODELS.transcribe,
    };
  }

  async connectLive(
    options: LiveSessionOptions,
    handlers: {
      onMessage: (message: LiveServerMessage) => void;
      onError: (error: unknown) => void;
      onClose: (reason?: string) => void;
    },
  ): Promise<Session> {
    if (!liveAi) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }

    const systemInstruction = buildCompanionSystemInstruction({
      preferredName: options.preferredName,
      voiceType: options.voiceType,
      languageMode: options.languageMode,
      arabicDialect: options.arabicDialect,
      toneStyle: options.toneStyle,
      isVoiceSession: true,
      memories: options.memories,
      recentMessages: options.recentMessages,
    });

    const resolvedVoiceName =
      options.voiceId || getVoiceCharacter(options.voiceType).voiceId || DEFAULT_VOICE_ID;

    return liveAi.live.connect({
      model: MODELS.live,
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        realtimeInputConfig: {
          automaticActivityDetection: {
            disabled: false,
            startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
            endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
            prefixPaddingMs: 140,
            silenceDurationMs: 520,
          },
          activityHandling:
            options.interruptible !== false
              ? ActivityHandling.START_OF_ACTIVITY_INTERRUPTS
              : ActivityHandling.NO_INTERRUPTION,
        },
        tools: [{ functionDeclarations: [CHANGE_VOICE_TOOL_DECLARATION] }],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: resolvedVoiceName,
            },
          },
        },
        systemInstruction,
      },
      callbacks: {
        onmessage: handlers.onMessage,
        onerror: (err) => handlers.onError(err),
        onclose: (event) => handlers.onClose(event?.reason),
      },
    });
  }
}

export function getVoiceProvider(): VoiceProvider {
  return new GeminiVoiceProvider();
}
