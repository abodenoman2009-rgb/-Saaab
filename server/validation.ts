import { z } from 'zod';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
} from '../packages/shared/multimodal.ts';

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
export const voiceTypeSchema = z.enum(['male', 'female', 'child_boy', 'child_girl']);
export const multimodalTaskModeSchema = z.enum([
  'analyze',
  'ocr',
  'translate',
  'solve',
  'summarize',
]);

export const wireAttachmentSchema = z.object({
  name: z.string().trim().min(1).max(180),
  mimeType: z.string().trim().min(3).max(140),
  sizeBytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
  kind: z.enum(['image', 'pdf', 'document']),
  base64Data: z.string().min(4).max(12_000_000),
});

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

export const chatStreamRequestSchema = z
  .object({
    message: z.string().trim().max(12000).default(''),
    attachments: z.array(wireAttachmentSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).default([]),
    taskMode: multimodalTaskModeSchema.default('analyze'),
    targetLanguage: z.string().trim().max(48).optional().default(''),
    history: z.array(historyMessageSchema).max(40).default([]),
    memories: z.array(memoryContextSchema).max(20).default([]),
    preferredName: z.string().trim().max(80).optional().default(''),
    languageMode: languageModeSchema.default('auto'),
    arabicDialect: arabicDialectSchema.default('ar-MSA'),
    toneStyle: toneStyleSchema.default('balanced'),
    thinkingMode: thinkingModeSchema.default('fast'),
    voiceType: voiceTypeSchema.default('female'),
  })
  .refine((data) => data.message.length > 0 || data.attachments.length > 0, {
    message: 'Message or attachment is required',
  });

export const multimodalInspectRequestSchema = z.object({
  attachment: wireAttachmentSchema,
});

export const ttsRequestSchema = z.object({
  text: z.string().trim().min(1, 'Text is required').max(4000),
  voiceId: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_\-]+$/).default('Aoede'),
  voiceType: voiceTypeSchema.optional(),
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
  voiceId: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_\-]+$/).default('Aoede'),
  voiceType: voiceTypeSchema.default('female'),
  preferredName: z.string().trim().max(80).optional().default(''),
  languageMode: languageModeSchema.default('auto'),
  arabicDialect: arabicDialectSchema.default('ar-MSA'),
  toneStyle: toneStyleSchema.default('balanced'),
  interruptible: z.boolean().default(true),
  visionEnabled: z.boolean().optional().default(false),
  memories: z.array(memoryContextSchema).max(12).default([]),
  recentMessages: z.array(historyMessageSchema).max(12).default([]),
  greetingPrompt: z.string().trim().max(600).optional(),
});

export const liveClientMessageSchema = z.discriminatedUnion('type', [
  liveStartMessageSchema,
  z.object({
    type: z.literal('audio'),
    data: z.string().min(4).max(262_144),
  }),
  z.object({
    type: z.literal('video'),
    data: z.string().min(16).max(1_200_000),
    mimeType: z.literal('image/jpeg').default('image/jpeg'),
    source: z.enum(['camera', 'image']).optional().default('camera'),
  }),
  z.object({
    type: z.literal('mediaContext'),
    label: z.string().trim().min(1).max(180),
    kind: z.enum(['image', 'pdf', 'document']),
    extractedText: z.string().max(14_000).optional().default(''),
    userQuestion: z.string().trim().max(2000).optional().default(''),
  }),
  z.object({
    type: z.literal('text'),
    text: z.string().trim().min(1).max(4000),
  }),
  z.object({
    type: z.literal('interrupt'),
  }),
  z.object({
    type: z.literal('ping'),
    ts: z.number().finite().nonnegative(),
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
