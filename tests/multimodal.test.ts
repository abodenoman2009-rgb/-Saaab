import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveMediaVoiceNotice,
  buildMultimodalUserDirective,
  classifySupportedFile,
  formatFileSize,
  LiveVisionRateLimiter,
  MAX_ATTACHMENT_BYTES,
  MAX_LIVE_VISION_FRAME_BYTES,
} from '../packages/shared/multimodal';
import { buildChatUserParts, extractUtf8TextFromBuffer } from '../server/multimodal';

test('classifySupportedFile accepts supported images, PDFs, DOCX, and text files', () => {
  const png = classifySupportedFile('diagram.PNG', 'image/png', 1024, 'ar');
  assert.equal(png.ok, true);
  assert.equal(png.kind, 'image');
  assert.equal(png.mimeType, 'image/png');

  const jpg = classifySupportedFile('site.jpg', 'image/jpg', 2048, 'en');
  assert.equal(jpg.ok, true);
  assert.equal(jpg.kind, 'image');
  assert.equal(jpg.mimeType, 'image/jpeg');

  const pdf = classifySupportedFile('contract.pdf', 'application/pdf', 4096, 'ar');
  assert.equal(pdf.ok, true);
  assert.equal(pdf.kind, 'pdf');

  const docx = classifySupportedFile(
    'specs.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    8192,
    'ar',
  );
  assert.equal(docx.ok, true);
  assert.equal(docx.kind, 'document');

  const md = classifySupportedFile('notes.md', '', 512, 'ar');
  assert.equal(md.ok, true);
  assert.equal(md.kind, 'document');
  assert.equal(md.mimeType, 'text/markdown');
});

test('classifySupportedFile rejects empty, oversized, and unsupported executable files', () => {
  const empty = classifySupportedFile('empty.txt', 'text/plain', 0, 'ar');
  assert.equal(empty.ok, false);

  const huge = classifySupportedFile('big.pdf', 'application/pdf', MAX_ATTACHMENT_BYTES + 1, 'en');
  assert.equal(huge.ok, false);
  assert.match(huge.error || '', /8 MB/);

  const exe = classifySupportedFile('malware.exe', 'application/octet-stream', 1024, 'ar');
  assert.equal(exe.ok, false);
  assert.match(exe.error || '', /غير مدعوم/);
});

test('buildMultimodalUserDirective creates task-specific OCR, translation, and step-by-step prompts', () => {
  const ocr = buildMultimodalUserDirective({
    userPrompt: '',
    attachments: [{ name: 'receipt.png', kind: 'image', mimeType: 'image/png' }],
    taskMode: 'ocr',
  });
  assert.match(ocr, /OCR/);
  assert.match(ocr, /receipt\.png/);

  const translate = buildMultimodalUserDirective({
    userPrompt: 'ترجم الفاتورة',
    attachments: [{ name: 'invoice.pdf', kind: 'pdf', mimeType: 'application/pdf' }],
    taskMode: 'translate',
    targetLanguage: 'English',
  });
  assert.match(translate, /English/);
  assert.match(translate, /ترجم الفاتورة/);

  const solve = buildMultimodalUserDirective({
    userPrompt: '',
    attachments: [{ name: 'math.jpg', kind: 'image', mimeType: 'image/jpeg' }],
    taskMode: 'solve',
  });
  assert.match(solve, /خطوة بخطوة/);
});

test('LiveVisionRateLimiter enforces <= 1 FPS cadence and frame byte budget', () => {
  const limiter = new LiveVisionRateLimiter(1100);
  assert.equal(limiter.shouldSend(1000, 120_000), true);
  assert.equal(limiter.shouldSend(1500, 120_000), false); // too soon (500ms)
  assert.equal(limiter.shouldSend(2150, 120_000), true); // >= 1100ms elapsed
  assert.equal(limiter.shouldSend(4000, MAX_LIVE_VISION_FRAME_BYTES + 10), false); // too large
  assert.equal(limiter.shouldSend(2300, 90_000, true), true); // forced snap bypasses interval
});

test('buildLiveMediaVoiceNotice and extractUtf8TextFromBuffer format clean document context', async () => {
  const rawBuf = Buffer.from('Line 1\r\n\u0000Line 2 Arabic مرحباً', 'utf8');
  const cleaned = extractUtf8TextFromBuffer(rawBuf);
  assert.equal(cleaned, 'Line 1\nLine 2 Arabic مرحباً');

  const notice = buildLiveMediaVoiceNotice({
    label: 'blueprint.txt',
    kind: 'document',
    extractedText: cleaned,
    userQuestion: 'ما هي الخطوة التالية؟',
  });
  assert.match(notice, /blueprint\.txt/);
  assert.match(notice, /ما هي الخطوة التالية؟/);

  const built = await buildChatUserParts({
    message: 'لخص هذا الملف',
    attachments: [
      {
        name: 'notes.txt',
        mimeType: 'text/plain',
        sizeBytes: rawBuf.byteLength,
        kind: 'document',
        base64Data: rawBuf.toString('base64'),
      },
    ],
    taskMode: 'summarize',
  });
  assert.equal(built.parts.length, 2);
  assert.match(built.parts[0].text || '', /Line 2 Arabic مرحباً/);
  assert.equal(formatFileSize(2048, 'en'), '2 KB');
});
