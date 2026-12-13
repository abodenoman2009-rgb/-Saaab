import { GoogleGenAI, ThinkingLevel, Type, type Part } from '@google/genai';
import {
  buildCompanionSystemInstruction,
  containsSensitiveInfo,
  estimateTokensRough,
} from '../../packages/shared/persona.ts';
import type {
  ArabicDialect,
  LanguageMode,
  MemoryCategory,
  MemoryItem,
  Message,
  MultimodalTaskMode,
  ThinkingMode,
  ToneStyle,
  VoiceType,
  WireAttachment,
} from '../../packages/shared/types.ts';
import { buildChatUserParts } from '../multimodal.ts';

export const MODELS = {
  chat: 'gemini-4-hydrogen',
  live: 'gemini-4-live',
  tts: 'gemini-3.8-flash-lite-tts',
  transcribe: 'gemini-3.5-transcribe',
  embedding: 'gemini-embedding-2',
} as const;

export function resolveGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

export function isGeminiConfigured(): boolean {
  return resolveGeminiApiKey().length > 0;
}

const initialKey = resolveGeminiApiKey();

// On Netlify, AI Gateway injects GEMINI_API_KEY together with GOOGLE_GEMINI_BASE_URL when the
// user has not set their own key. Gateway keys only work against the gateway base URL, and the
// gateway does not proxy the Live (WebSocket) API, so live voice + TTS need a user-provided key.
const gatewayBaseUrl = (process.env.GOOGLE_GEMINI_BASE_URL || '').trim();
export const isUsingAiGateway = gatewayBaseUrl.length > 0;
const directKey = isUsingAiGateway ? '' : initialKey;

// Module-scope shared @google/genai clients (never recreated per request)
export const ai = initialKey
  ? new GoogleGenAI({
      apiKey: initialKey,
      httpOptions: {
        ...(isUsingAiGateway ? { baseUrl: gatewayBaseUrl } : {}),
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Dedicated v1beta clients required for Live API (BidiGenerateContent), /voices, and 3.8 TTS speechMetadata
export const ttsAi = directKey
  ? new GoogleGenAI({
      apiKey: directKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

export const liveAi = directKey
  ? new GoogleGenAI({
      apiKey: directKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function requireClient(client: GoogleGenAI | null): GoogleGenAI {
  if (!client) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return client;
}

export interface StreamChatParams {
  message: string;
  attachments?: WireAttachment[];
  taskMode?: MultimodalTaskMode;
  targetLanguage?: string;
  history: Array<Pick<Message, 'role' | 'content' | 'mode'>>;
  memories: MemoryItem[];
  preferredName?: string;
  languageMode: LanguageMode;
  arabicDialect: ArabicDialect;
  toneStyle: ToneStyle;
  thinkingMode: ThinkingMode;
  voiceType?: VoiceType;
  signal?: AbortSignal;
}

export interface StreamChatResult {
  fullText: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
}

export interface ExtractedMemoryCandidate {
  category: MemoryCategory;
  content: string;
}

export interface AIProvider {
  readonly name: string;
  streamChat(params: StreamChatParams, onDelta: (chunk: string) => void): Promise<StreamChatResult>;
  extractMemories(
    messages: Array<Pick<Message, 'role' | 'content'>>,
    existingMemories: string[],
  ): Promise<{ items: ExtractedMemoryCandidate[]; inputTokens: number; outputTokens: number }>;
  embedText(text: string): Promise<number[] | null>;
}

class GeminiAIProvider implements AIProvider {
  readonly name = 'gemini';

  async streamChat(
    params: StreamChatParams,
    onDelta: (chunk: string) => void,
  ): Promise<StreamChatResult> {
    const client = requireClient(ai);
    const systemInstruction = buildCompanionSystemInstruction({
      preferredName: params.preferredName,
      voiceType: params.voiceType,
      languageMode: params.languageMode,
      arabicDialect: params.arabicDialect,
      toneStyle: params.toneStyle,
      isVoiceSession: false,
      memories: params.memories,
    });

    let userParts: Part[] = [{ text: params.message }];
    let estimatedUserChars = params.message.length;
    if (params.attachments && params.attachments.length > 0) {
      const built = await buildChatUserParts({
        message: params.message,
        attachments: params.attachments,
        taskMode: params.taskMode,
        targetLanguage: params.targetLanguage,
      });
      userParts = built.parts;
      estimatedUserChars = built.estimatedTextChars;
    }

    const contents = [
      ...params.history.slice(-30).map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }],
      })),
      {
        role: 'user',
        parts: userParts,
      },
    ];

    const stream = await client.models.generateContentStream({
      model: MODELS.chat,
      contents,
      config: {
        abortSignal: params.signal,
        systemInstruction,
        thinkingConfig: {
          thinkingLevel:
            params.thinkingMode === 'deep' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
        },
      },
    });

    let fullText = '';
    let inputTokens = 0;
    let outputTokens = 0;

    for await (const chunk of stream) {
      if (params.signal?.aborted) break;
      const delta = chunk.text ?? '';
      if (delta) {
        fullText += delta;
        onDelta(delta);
      }
      const usage = chunk.usageMetadata;
      if (usage?.promptTokenCount) inputTokens = usage.promptTokenCount;
      if (usage?.candidatesTokenCount) outputTokens = usage.candidatesTokenCount;
    }

    if (inputTokens === 0) {
      inputTokens =
        estimateTokensRough(systemInstruction) +
        params.history.reduce((sum, item) => sum + estimateTokensRough(item.content), 0) +
        Math.ceil(estimatedUserChars / 3);
    }
    if (outputTokens === 0) {
      outputTokens = estimateTokensRough(fullText);
    }

    return {
      fullText,
      inputTokens,
      outputTokens,
      model: MODELS.chat,
    };
  }

  async extractMemories(
    messages: Array<Pick<Message, 'role' | 'content'>>,
    existingMemories: string[],
  ): Promise<{ items: ExtractedMemoryCandidate[]; inputTokens: number; outputTokens: number }> {
    const client = requireClient(ai);
    const transcript = messages
      .slice(-20)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 600)}`)
      .join('\n');

    const prompt = [
      'Extract up to 3 durable, helpful personal facts about the user from this conversation (such as preferred name, communication preference, ongoing goal, or active project).',
      'Write each item in the same language the user used (short, crisp single sentence, under 180 characters).',
      'STRICT PRIVACY RULE: NEVER extract passwords, secrets, OTP codes, API keys, financial/card numbers, medical diagnoses, home addresses, or ID numbers.',
      'Skip anything already covered in existing memories or anything temporary (like asking the weather). Return [] if nothing durable stands out.',
      existingMemories.length > 0 ? `Existing memories:\n- ${existingMemories.join('\n- ')}` : '',
      `Conversation:\n${transcript}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const response = await client.models.generateContent({
      model: MODELS.chat,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                enum: ['identity', 'preference', 'goal', 'project', 'fact'],
              },
              content: {
                type: Type.STRING,
                description: 'Concise durable user memory written in the user language.',
              },
            },
            required: ['category', 'content'],
          },
        },
      },
    });

    const raw = (response.text ?? '[]').trim();
    let parsed: ExtractedMemoryCandidate[] = [];
    try {
      const json = JSON.parse(raw);
      if (Array.isArray(json)) {
        const allowed = new Set<MemoryCategory>(['identity', 'preference', 'goal', 'project', 'fact']);
        parsed = json
          .filter(
            (entry): entry is ExtractedMemoryCandidate =>
              entry &&
              typeof entry.content === 'string' &&
              entry.content.trim().length >= 3 &&
              entry.content.trim().length <= 500 &&
              allowed.has(entry.category) &&
              !containsSensitiveInfo(entry.content),
          )
          .slice(0, 3)
          .map((entry) => ({
            category: entry.category,
            content: entry.content.trim(),
          }));
      }
    } catch {
      parsed = [];
    }

    return {
      items: parsed,
      inputTokens: response.usageMetadata?.promptTokenCount ?? estimateTokensRough(prompt),
      outputTokens: response.usageMetadata?.candidatesTokenCount ?? estimateTokensRough(raw),
    };
  }

  async embedText(text: string): Promise<number[] | null> {
    if (!ai) return null;
    try {
      const result = await ai.models.embedContent({
        model: MODELS.embedding,
        contents: text.slice(0, 1500),
      });
      const values = result.embeddings?.[0]?.values;
      return Array.isArray(values) && values.length > 0 ? values : null;
    } catch {
      return null;
    }
  }
}

export function getAIProvider(): AIProvider {
  return new GeminiAIProvider();
}
