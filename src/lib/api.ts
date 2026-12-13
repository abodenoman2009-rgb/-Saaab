import type {
  ApiUsageEntry,
  ArabicDialect,
  AttachmentKind,
  LanguageMode,
  MemoryCategory,
  MemoryItem,
  Message,
  MultimodalTaskMode,
  ThinkingMode,
  ToneStyle,
  VoicePreset,
  VoiceType,
  WireAttachment,
} from '../../packages/shared/types';
import { auth } from './firebase';

async function buildHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extra,
  };
  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // proceed without bearer header when unauthenticated
  }
  return headers;
}

export type UsagePayload = Omit<ApiUsageEntry, 'id' | 'userId' | 'createdAt'>;

export async function fetchVoiceCatalog(): Promise<VoicePreset[]> {
  const res = await fetch('/api/voice/voices');
  if (!res.ok) {
    throw new Error('Failed to load voice catalog.');
  }
  const data = (await res.json()) as { voices: VoicePreset[] };
  return data.voices;
}

export async function streamChatReply(params: {
  message: string;
  attachments?: WireAttachment[];
  taskMode?: MultimodalTaskMode;
  targetLanguage?: string;
  history: Array<Pick<Message, 'role' | 'content' | 'mode'>>;
  memories: MemoryItem[];
  preferredName: string;
  languageMode: LanguageMode;
  arabicDialect: ArabicDialect;
  toneStyle: ToneStyle;
  thinkingMode: ThinkingMode;
  voiceType?: VoiceType;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}): Promise<{ text: string; usage?: UsagePayload }> {
  const headers = await buildHeaders({ Accept: 'text/event-stream' });
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      message: params.message,
      attachments: params.attachments ?? [],
      taskMode: params.taskMode ?? 'analyze',
      targetLanguage: params.targetLanguage ?? '',
      history: params.history
        .filter((m) => typeof m.content === 'string' && m.content.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.content, mode: m.mode })),
      memories: params.memories.map(({ embedding: _e, ...rest }) => rest),
      preferredName: params.preferredName,
      languageMode: params.languageMode,
      arabicDialect: params.arabicDialect,
      toneStyle: params.toneStyle,
      thinkingMode: params.thinkingMode,
      voiceType: params.voiceType,
    }),
  });

  if (!res.ok) {
    let message = 'تعذّر الاتصال بخدمة المحادثة.';
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson.error) message = errJson.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Streaming response body is unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let finalUsage: UsagePayload | undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      let eventType = 'message';
      let dataLine = '';
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      const payload = JSON.parse(dataLine) as {
        text?: string;
        error?: string;
        usage?: UsagePayload;
      };
      if (eventType === 'delta' && payload.text) {
        fullText += payload.text;
        params.onDelta(payload.text);
      } else if (eventType === 'done') {
        if (payload.text) fullText = payload.text;
        finalUsage = payload.usage;
      } else if (eventType === 'error') {
        throw new Error(payload.error || 'حدث خطأ أثناء توليد الرد.');
      }
    }
  }

  return { text: fullText, usage: finalUsage };
}

export async function synthesizeSpeech(params: {
  text: string;
  voiceId: string;
  voiceType?: VoiceType;
  toneStyle: ToneStyle;
  language: LanguageMode;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; usage: UsagePayload }> {
  const headers = await buildHeaders();
  const res = await fetch('/api/voice/tts', {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    let message = 'تعذّر تحويل النص إلى صوت.';
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson.error) message = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const chars = Number(res.headers.get('X-Rafiq-Tts-Chars') ?? params.text.length);
  const model = res.headers.get('X-Rafiq-Tts-Model') ?? 'gemini-3.8-flash-lite-tts';
  const estimatedCostUsd = Number(res.headers.get('X-Rafiq-Est-Cost') ?? 0);

  return {
    blob,
    usage: {
      kind: 'tts',
      model,
      inputTokens: 0,
      outputTokens: 0,
      audioSeconds: 0,
      ttsChars: chars,
      estimatedCostUsd,
    },
  };
}

export async function transcribeAudioBlob(
  audioBase64: string,
  mimeType: string,
  languageMode: LanguageMode,
): Promise<{ text: string; usage?: UsagePayload }> {
  const headers = await buildHeaders();
  const res = await fetch('/api/voice/transcribe', {
    method: 'POST',
    headers,
    body: JSON.stringify({ audioBase64, mimeType, languageMode }),
  });
  if (!res.ok) {
    let message = 'تعذّر تحويل الصوت إلى نص.';
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson.error) message = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return (await res.json()) as { text: string; usage?: UsagePayload };
}

export async function extractMemoriesFromChat(
  messages: Array<Pick<Message, 'role' | 'content' | 'mode'>>,
  existingMemories: string[],
): Promise<{ items: Array<{ category: MemoryCategory; content: string }>; usage?: UsagePayload }> {
  const headers = await buildHeaders();
  const res = await fetch('/api/memory/extract', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      messages: messages.map((m) => ({ role: m.role, content: m.content, mode: m.mode })),
      existingMemories,
    }),
  });
  if (!res.ok) {
    throw new Error('تعذّر تحليل المحادثة لاستخلاص الذكريات.');
  }
  return (await res.json()) as {
    items: Array<{ category: MemoryCategory; content: string }>;
    usage?: UsagePayload;
  };
}

export async function searchMemoriesSemantic(
  query: string,
  memories: MemoryItem[],
): Promise<{ results: MemoryItem[]; semantic: boolean }> {
  const headers = await buildHeaders();
  const res = await fetch('/api/memory/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query,
      memories: memories.map(({ embedding: _e, ...rest }) => rest),
      limit: 15,
    }),
  });
  if (!res.ok) {
    throw new Error('Semantic search failed.');
  }
  return (await res.json()) as { results: MemoryItem[]; semantic: boolean };
}

export async function inspectMultimodalForVoice(attachment: WireAttachment): Promise<{
  kind: AttachmentKind;
  name: string;
  extractedText: string;
  usage: UsagePayload | null;
}> {
  const headers = await buildHeaders();
  const res = await fetch('/api/multimodal/inspect', {
    method: 'POST',
    headers,
    body: JSON.stringify({ attachment }),
  });
  if (!res.ok) {
    let message = 'تعذّر قراءة المرفق للجلسة الصوتية.';
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson.error) message = errJson.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await res.json()) as {
    kind: AttachmentKind;
    name: string;
    extractedText: string;
    usage: UsagePayload | null;
  };
}
