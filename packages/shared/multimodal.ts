import type {
  AttachmentKind,
  MultimodalTaskMode,
  UILanguage,
  WireAttachment,
} from './types';

export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024; // 8 MB per file
export const MAX_ATTACHMENTS_PER_MESSAGE = 2;
export const MAX_EXTRACTED_TEXT_CHARS = 32_000;
export const MIN_LIVE_VISION_FRAME_INTERVAL_MS = 1100; // <= ~0.9 FPS (Live API max 1 FPS)
export const MAX_LIVE_VISION_FRAME_BYTES = 750 * 1024; // ~750 KB binary (~1 MB base64)

export const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const SUPPORTED_PDF_MIME_TYPES = new Set(['application/pdf']);

export const SUPPORTED_DOCX_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export const SUPPORTED_TEXT_MIME_TYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/html',
  'text/xml',
  'text/rtf',
  'application/json',
  'application/xml',
  'application/rtf',
]);

const TEXT_EXTENSION_TO_MIME: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/plain',
  json: 'application/json',
  xml: 'text/xml',
  html: 'text/html',
  htm: 'text/html',
  rtf: 'text/rtf',
  log: 'text/plain',
  yaml: 'text/plain',
  yml: 'text/plain',
  ts: 'text/plain',
  tsx: 'text/plain',
  js: 'text/plain',
  jsx: 'text/plain',
  py: 'text/plain',
  css: 'text/plain',
  sql: 'text/plain',
};

const IMAGE_EXTENSION_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

export interface FileClassificationResult {
  ok: boolean;
  kind?: AttachmentKind;
  mimeType?: string;
  extension?: string;
  error?: string;
}

export function extractFileExtension(filename: string): string {
  const clean = filename.trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot < 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).toLowerCase();
}

export function normalizeImageMimeType(mimeType: string): string {
  const lower = mimeType.split(';')[0].trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  return lower;
}

export function classifySupportedFile(
  filename: string,
  rawMimeType: string,
  sizeBytes: number,
  lang: UILanguage = 'ar',
): FileClassificationResult {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      ok: false,
      error: lang === 'ar' ? 'الملف المحدد فارغ أو غير صالح.' : 'The selected file is empty or invalid.',
    };
  }
  if (sizeBytes > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error:
        lang === 'ar'
          ? 'حجم الملف يتجاوز الحد المسموح (8 ميجابايت لكل ملف).'
          : 'File exceeds the 8 MB limit per attachment.',
    };
  }

  const ext = extractFileExtension(filename);
  const mime = normalizeImageMimeType(rawMimeType || '');

  if (SUPPORTED_IMAGE_MIME_TYPES.has(mime) || IMAGE_EXTENSION_TO_MIME[ext]) {
    const resolvedMime = SUPPORTED_IMAGE_MIME_TYPES.has(mime)
      ? mime
      : IMAGE_EXTENSION_TO_MIME[ext];
    return { ok: true, kind: 'image', mimeType: resolvedMime, extension: ext };
  }

  if (SUPPORTED_PDF_MIME_TYPES.has(mime) || ext === 'pdf') {
    return { ok: true, kind: 'pdf', mimeType: 'application/pdf', extension: ext || 'pdf' };
  }

  if (SUPPORTED_DOCX_MIME_TYPES.has(mime) || ext === 'docx') {
    return {
      ok: true,
      kind: 'document',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
    };
  }

  if (SUPPORTED_TEXT_MIME_TYPES.has(mime) || TEXT_EXTENSION_TO_MIME[ext]) {
    const resolvedMime = SUPPORTED_TEXT_MIME_TYPES.has(mime)
      ? mime
      : TEXT_EXTENSION_TO_MIME[ext] || 'text/plain';
    return { ok: true, kind: 'document', mimeType: resolvedMime, extension: ext || 'txt' };
  }

  return {
    ok: false,
    extension: ext,
    error:
      lang === 'ar'
        ? `نوع الملف غير مدعوم (${ext || mime || 'غير معروف'}). الأنواع المدعومة: الصور (PNG, JPG, WEBP, GIF) وملفات PDF وDOCX وTXT وMarkdown وCSV وJSON.`
        : `Unsupported file type (${ext || mime || 'unknown'}). Supported: images (PNG, JPG, WEBP, GIF), PDF, DOCX, TXT, Markdown, CSV, JSON.`,
  };
}

export function formatFileSize(bytes: number, lang: UILanguage = 'ar'): string {
  if (!Number.isFinite(bytes) || bytes < 1024) {
    return lang === 'ar' ? `${Math.max(0, Math.round(bytes))} بايت` : `${Math.max(0, Math.round(bytes))} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return lang === 'ar' ? `${Math.round(kb)} ك.ب` : `${Math.round(kb)} KB`;
  }
  return lang === 'ar' ? `${(kb / 1024).toFixed(1)} م.ب` : `${(kb / 1024).toFixed(1)} MB`;
}

export function buildMultimodalUserDirective(params: {
  userPrompt: string;
  attachments: Array<Pick<WireAttachment, 'name' | 'kind' | 'mimeType'>>;
  taskMode?: MultimodalTaskMode;
  targetLanguage?: string;
}): string {
  const prompt = params.userPrompt.trim();
  const hasImages = params.attachments.some((a) => a.kind === 'image');
  const hasDocs = params.attachments.some((a) => a.kind === 'pdf' || a.kind === 'document');
  const fileNames = params.attachments.map((a) => a.name).join('، ');
  const mode = params.taskMode ?? 'analyze';
  const targetLang = (params.targetLanguage || 'العربية').trim();

  const taskInstruction = (() => {
    switch (mode) {
      case 'ocr':
        return 'استخرج جميع النصوص الظاهرة بدقة عالية (OCR) وحافظ على التنسيق والترتيب، ثم قدّم ملخصاً مختصراً لمعنى المحتوى.';
      case 'translate':
        return `اقرأ واستخرج النصوص الموجودة بدقة ثم ترجمها كاملة وبصياغة طبيعية وسليمة إلى لغة: (${targetLang}).`;
      case 'solve':
        return 'حلّل المسألة أو السؤال أو المشكلة الظاهرة بدقة واشرح الحل أو الخطوات العملية خطوة بخطوة بشكل واضح ومفهوم.';
      case 'summarize':
        return 'قدّم تلخيصاً منظماً ودقيقاً لأهم النقاط والحقائق والنتائج الواردة في المحتوى المرفق مع إبراز أي أرقام أو ملاحظات مهمة.';
      case 'analyze':
      default:
        return [
          'حلّل المحتوى المرفق بدقة تامة واستند فقط إلى ما تراه وتقرؤه فعلياً في المرفق.',
          hasImages
            ? '- إذا كانت الصورة لمخطط هندسي أو موقع بناء أو مشروع: صف ما تراه بدقة، واقترح الخطوات التنفيذية التالية، والمواد المطلوبة، وأهم ملاحظات الجودة والسلامة.'
            : '',
          hasImages
            ? '- إذا كانت الصورة لواجهة تطبيق أو تصميم برمجي: تعرّف على العناصر والشاشة، واشرح خطوات البناء أو التطوير والتحسين التالية.'
            : '',
          hasImages
            ? '- إذا كانت الصورة تحتوي على نص أو معادلة أو مشكلة: استخرج النص واشرح الحل أو السبب والحلول خطوة بخطوة.'
            : '',
          hasDocs
            ? '- إذا كان المرفق ملف PDF أو مستنداً: اقرأ محتواه بدقة وأجب أو لخّص اعتماداً على نصوصه الفعلية فقط.'
            : '',
        ]
          .filter(Boolean)
          .join('\n');
    }
  })();

  const header =
    params.attachments.length > 0
      ? `[مرفقات مرسلة من المستخدم للتحليل المباشر: ${fileNames}]`
      : '';

  if (!prompt) {
    return `${header}\n${taskInstruction}`.trim();
  }

  return `${header}\n[تعليمات مهمة للمرفقات:\n${taskInstruction}]\n\nطلب المستخدم:\n${prompt}`.trim();
}

export function buildLiveMediaVoiceNotice(params: {
  label: string;
  kind: AttachmentKind;
  extractedText?: string;
  userQuestion?: string;
}): string {
  const header =
    params.kind === 'image'
      ? `شارك المستخدم الآن صورة معك باسم "${params.label}". اعتمد على إطارات الصورة الحقيقية المرسلة إليك.`
      : `شارك المستخدم الآن مستنداً معك باسم "${params.label}". إليك محتواه الفعلي المستخرج للرجوع إليه والإجابة منه صوتياً:`;

  const body = params.extractedText?.trim()
    ? `\n---\n${params.extractedText.trim().slice(0, 12000)}\n---`
    : '';
  const question = params.userQuestion?.trim()
    ? `\n\nسؤال المستخدم الحالي: ${params.userQuestion.trim()}`
    : '\n\nأكد للمستخدم باختصار أنك استلمت المرفق وأنت مستعد للإجابة صوتياً عن أي سؤال حوله.';

  return `${header}${body}${question}`.trim();
}

export class LiveVisionRateLimiter {
  private lastSentAtMs = 0;
  private readonly minIntervalMs: number;

  constructor(minIntervalMs = MIN_LIVE_VISION_FRAME_INTERVAL_MS) {
    this.minIntervalMs = Math.max(1000, minIntervalMs);
  }

  reset(): void {
    this.lastSentAtMs = 0;
  }

  shouldSend(nowMs: number, byteLength: number, force = false): boolean {
    if (!Number.isFinite(byteLength) || byteLength <= 0 || byteLength > MAX_LIVE_VISION_FRAME_BYTES) {
      return false;
    }
    if (!force && this.lastSentAtMs > 0 && nowMs - this.lastSentAtMs < this.minIntervalMs) {
      return false;
    }
    this.lastSentAtMs = nowMs;
    return true;
  }
}
