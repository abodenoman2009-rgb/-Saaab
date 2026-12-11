import { type LiveServerMessage, Modality, type Session } from '@google/genai';
import {
  buildCompanionSystemInstruction,
  buildTtsStylePrompt,
  detectLanguage,
  stripMarkdownForSpeech,
} from '../../packages/shared/persona.ts';
import {
  CURATED_MALE_VOICES,
  DEFAULT_VOICE_ID,
  type ArabicDialect,
  type LanguageMode,
  type MemoryItem,
  type Message,
  type ToneStyle,
  type VoicePreset,
} from '../../packages/shared/types.ts';
import { ai, liveAi, MODELS, ttsAi } from './aiProvider.ts';

export interface SynthesizeOptions {
  voiceId: string;
  toneStyle: ToneStyle;
  language: LanguageMode;
}

export interface LiveSessionOptions {
  voiceId: string;
  preferredName?: string;
  languageMode: LanguageMode;
  arabicDialect: ArabicDialect;
  toneStyle: ToneStyle;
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
    for (const preset of CURATED_MALE_VOICES) {
      merged.set(preset.id.toLowerCase(), preset);
    }

    if (liveAi && typeof liveAi.voices?.list === 'function') {
      try {
        const res = await liveAi.voices.list({
          type: ['prebuilt'],
          gender: ['male'],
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
            gender: 'male',
            toneAr: v.description || 'صوت ذكوري طبيعي متاح عبر مزود Gemini.',
            toneEn: v.description || 'Natural male prebuilt voice provided by Gemini.',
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
    const style = buildTtsStylePrompt(options.toneStyle, detected);
    const voiceName = options.voiceId || DEFAULT_VOICE_ID;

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
      languageMode: options.languageMode,
      arabicDialect: options.arabicDialect,
      toneStyle: options.toneStyle,
      isVoiceSession: true,
      memories: options.memories,
      recentMessages: options.recentMessages,
    });

    return liveAi.live.connect({
      model: MODELS.live,
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: options.voiceId || DEFAULT_VOICE_ID,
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
