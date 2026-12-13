import mammoth from 'mammoth';
import { GoogleGenAI, ThinkingLevel, type Part } from '@google/genai';
import {
  buildMultimodalUserDirective,
  classifySupportedFile,
  MAX_ATTACHMENT_BYTES,
  MAX_EXTRACTED_TEXT_CHARS,
} from '../packages/shared/multimodal.ts';
import type {
  AttachmentKind,
  MultimodalTaskMode,
  WireAttachment,
} from '../packages/shared/types.ts';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function decodeBase64Strict(base64Data: string): Buffer {
  const cleaned = base64Data.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Attachment payload is empty.');
  }
  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error('Attachment size is out of allowed range.');
  }
  return buffer;
}

export async function extractDocxTextFromBuffer(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer });
  const text = (result.value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.slice(0, MAX_EXTRACTED_TEXT_CHARS);
}

export function extractUtf8TextFromBuffer(buffer: Buffer): string {
  const decoded = buffer
    .toString('utf8')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  return decoded.slice(0, MAX_EXTRACTED_TEXT_CHARS);
}

export async function extractDocumentText(attachment: WireAttachment): Promise<string> {
  if (!attachment.base64Data) {
    return (attachment.extractedText || '').slice(0, MAX_EXTRACTED_TEXT_CHARS);
  }
  const buffer = decodeBase64Strict(attachment.base64Data);
  const lowerMime = attachment.mimeType.toLowerCase();
  const isDocx =
    lowerMime === DOCX_MIME || attachment.name.toLowerCase().endsWith('.docx');

  if (isDocx) {
    return extractDocxTextFromBuffer(buffer);
  }
  return extractUtf8TextFromBuffer(buffer);
}

export async function buildChatUserParts(params: {
  message: string;
  attachments: WireAttachment[];
  taskMode?: MultimodalTaskMode;
  targetLanguage?: string;
}): Promise<{ parts: Part[]; estimatedTextChars: number }> {
  const parts: Part[] = [];
  let estimatedTextChars = params.message.length;

  for (const attachment of params.attachments) {
    const classification = classifySupportedFile(
      attachment.name,
      attachment.mimeType,
      attachment.sizeBytes,
      'ar',
    );
    if (!classification.ok || !classification.kind || !classification.mimeType) {
      throw new Error(classification.error || 'Unsupported attachment.');
    }

    if (classification.kind === 'image' || classification.kind === 'pdf') {
      if (!attachment.base64Data) {
        throw new Error(`Missing binary data for ${attachment.name}`);
      }
      const cleanBase64 = attachment.base64Data
        .replace(/^data:[^;]+;base64,/i, '')
        .replace(/\s+/g, '');
      parts.push({
        inlineData: {
          mimeType: classification.mimeType,
          data: cleanBase64,
        },
      });
      estimatedTextChars += classification.kind === 'pdf' ? 1200 : 400;
    } else {
      const extracted = await extractDocumentText({
        ...attachment,
        mimeType: classification.mimeType,
      });
      const block = extracted
        ? `[محتوى الملف "${attachment.name}"]:\n${extracted}\n[نهاية محتوى الملف "${attachment.name}"]`
        : `[الملف "${attachment.name}" لا يحتوي على نص مقروء واضح]`;
      parts.push({ text: block });
      estimatedTextChars += block.length;
    }
  }

  const directive = buildMultimodalUserDirective({
    userPrompt: params.message,
    attachments: params.attachments,
    taskMode: params.taskMode,
    targetLanguage: params.targetLanguage,
  });
  parts.push({ text: directive });
  estimatedTextChars += directive.length;

  return { parts, estimatedTextChars };
}

export async function inspectAttachmentForVoice(params: {
  attachment: WireAttachment;
  aiClient: GoogleGenAI | null;
  chatModel: string;
}): Promise<{
  kind: AttachmentKind;
  name: string;
  extractedText: string;
  inputTokens: number;
  outputTokens: number;
}> {
  const { attachment, aiClient, chatModel } = params;
  const check = classifySupportedFile(
    attachment.name,
    attachment.mimeType,
    attachment.sizeBytes,
    'ar',
  );
  if (!check.ok || !check.kind || !check.mimeType) {
    throw new Error(check.error || 'Unsupported attachment.');
  }

  if (check.kind === 'document') {
    const extracted = await extractDocumentText({
      ...attachment,
      mimeType: check.mimeType,
    });
    return {
      kind: 'document',
      name: attachment.name,
      extractedText: extracted || 'الملف فارغ أو لم يُعثر فيه على نص مقروء.',
      inputTokens: 0,
      outputTokens: 0,
    };
  }

  if (!aiClient) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!attachment.base64Data) {
    throw new Error('Missing attachment payload.');
  }

  const cleanBase64 = attachment.base64Data
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');

  const extractPrompt =
    check.kind === 'pdf'
      ? 'اقرأ هذا الملف (PDF) بدقة عالية: استخرج النصوص المهمة وأي عناوين أو أرقام أو جداول (بما في ذلك OCR للصفحات المصورة إن وجدت)، وقدّم ملخصاً مركّزاً ومنظماً باللغة الأصلية + نقاطاً رئيسية جاهزة للإجابة عن أسئلة المستخدم صوتياً. لا تختلق أي معلومات غير موجودة في الملف.'
      : 'صف بدقة محتوى هذه الصورة، واستخرج أي نص ظاهر فيها (OCR)، وحدّد نوعها (مخطط، واجهة تطبيق، مسألة، مستند، أو مشهد) بإيجاز واضح لمساعدة الجلسة الصوتية. لا تختلق تفاصيل غير مرئية.';

  const response = await aiClient.models.generateContent({
    model: chatModel,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: check.mimeType,
            data: cleanBase64,
          },
        },
        { text: extractPrompt },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const extractedText = (response.text || '').trim().slice(0, 12000);
  return {
    kind: check.kind,
    name: attachment.name,
    extractedText:
      extractedText ||
      (check.kind === 'pdf'
        ? 'تم فحص ملف PDF ولكن لم يتم العثور على نص واضح.'
        : 'تم استلام الصورة للعرض في الجلسة الصوتية.'),
    inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
  };
}
