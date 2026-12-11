import { z } from 'zod';

export const languageModeSchema = z.enum(['auto', 'ar', 'en']);
export const arabicDialectSchema = z.enum([
  'ar-MSA',
  'ar-Gulf',
  'ar-Levantine',
  'ar-Egyptian',
  'ar-Maghrebi',
]);
export const toneStyleSchema = z.enum(['balanced', 'friendly', 'focused']);
export const thinkingModeSchema = z.enum(['fast', 'deep']);

export const historyMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(16000),
  mode: z.enum(['text', 'voice']).default('text'),
});

export const memoryContextSchema = z.object({
  id: z.string().max(128).optional().default(''),
  userId: z.string().max(128).optional().default(''),
  category: z.enum(['identity', 'preference', 'goal', 'project', 'fact']),
  content: z.string().min(1).max(600),
  source: z.enum(['manual', 'assistant', 'conversation']).optional().default('manual'),
  pinned: z.boolean().optional().default(false),
  keywords: z.array(z.string().max(40)).max(12).optional().default([]),
  createdAt: z.string().optional().default(''),
  updatedAt: z.string().optional().default(''),
});

export const chatStreamRequestSchema = z.object({
  message: z.string().trim().min(1, 'Message is required').max(12000),
  history: z.array(historyMessageSchema).max(40).default([]),
  memories: z.array(memoryContextSchema).max(20).default([]),
  preferredName: z.string().trim().max(80).optional().default(''),
  languageMode: languageModeSchema.default('auto'),
  arabicDialect: arabicDialectSchema.default('ar-MSA'),
  toneStyle: toneStyleSchema.default('balanced'),
  thinkingMode: thinkingModeSchema.default('fast'),
});

export const ttsRequestSchema = z.object({
  text: z.string().trim().min(1, 'Text is required').max(4000),
  voiceId: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_\-]+$/).default('Charon'),
  toneStyle: toneStyleSchema.default('balanced'),
  language: z.enum(['auto', 'ar', 'en']).default('auto'),
});

export const transcribeRequestSchema = z.object({
  audioBase64: z.string().min(16).max(12_000_000),
  mimeType: z
    .string()
    .trim()
    .regex(/^audio\/[a-zA-Z0-9.+-]+(?:;\s*codecs=[a-zA-Z0-9.,_-]+)?$/)
    .default('audio/webm'),
  languageMode: languageModeSchema.default('auto'),
});

export const memoryExtractRequestSchema = z.object({
  messages: z.array(historyMessageSchema).min(1).max(24),
  existingMemories: z.array(z.string().max(600)).max(40).default([]),
});

export const memorySearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(400),
  memories: z.array(memoryContextSchema).max(100),
  limit: z.number().int().min(1).max(20).default(10),
});

export const liveStartMessageSchema = z.object({
  type: z.literal('start'),
  voiceId: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_\-]+$/).default('Charon'),
  preferredName: z.string().trim().max(80).optional().default(''),
  languageMode: languageModeSchema.default('auto'),
  arabicDialect: arabicDialectSchema.default('ar-MSA'),
  toneStyle: toneStyleSchema.default('balanced'),
  memories: z.array(memoryContextSchema).max(12).default([]),
  recentMessages: z.array(historyMessageSchema).max(10).default([]),
});

export const liveClientMessageSchema = z.discriminatedUnion('type', [
  liveStartMessageSchema,
  z.object({
    type: z.literal('audio'),
    data: z.string().min(4).max(262_144),
  }),
  z.object({
    type: z.literal('text'),
    text: z.string().trim().min(1).max(4000),
  }),
  z.object({
    type: z.literal('interrupt'),
  }),
  z.object({
    type: z.literal('stop'),
  }),
]);

export function sanitizeApiError(error: unknown): { status: number; message: string; code: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const upper = raw.toUpperCase();

  if (upper.includes('GEMINI_API_KEY') && upper.includes('NOT CONFIGURED')) {
    return {
      status: 503,
      code: 'AI_UNAVAILABLE',
      message: 'خدمة الذكاء الاصطناعي غير مهيأة حالياً على الخادم. يرجى التأكد من إعداد متغير البيئة GEMINI_API_KEY.',
    };
  }
  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403')) {
    return {
      status: 403,
      code: 'AUTH_PROVIDER_ERROR',
      message: 'تعذّر التحقق من صلاحية مفتاح Gemini API على الخادم. يرجى التحقق منه في إعدادات الأسرار.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return {
      status: 429,
      code: 'RATE_LIMITED',
      message: 'تم تجاوز حد الطلبات المؤقت لخدمة الذكاء الاصطناعي. يرجى المحاولة بعد قليل.',
    };
  }
  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return {
      status: 502,
      code: 'MODEL_UNAVAILABLE',
      message: 'تعذّر الوصول إلى نموذج الذكاء الاصطناعي المطلوب مؤقتاً.',
    };
  }
  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'حدث خطأ مؤقت أثناء معالجة الطلب. يرجى المحاولة مرة أخرى.',
  };
}
