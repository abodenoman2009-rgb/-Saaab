import {
  classifySupportedFile,
  MAX_LIVE_VISION_FRAME_BYTES,
} from '../../packages/shared/multimodal';
import type {
  PendingAttachment,
  UILanguage,
  WireAttachment,
} from '../../packages/shared/types';

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file bytes.'));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image.'));
    img.src = src;
  });
}

function canvasToJpegBase64(
  canvas: HTMLCanvasElement,
  quality: number,
): { base64Data: string; byteLength: number; dataUrl: string } {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const commaIdx = dataUrl.indexOf(',');
  const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const byteLength = Math.floor((base64Data.length * 3) / 4);
  return { base64Data, byteLength, dataUrl };
}

function drawScaledImageToCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDim: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight, 1));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

export async function preparePendingAttachment(
  file: File,
  lang: UILanguage,
  id: string,
): Promise<{ ok: true; attachment: PendingAttachment } | { ok: false; error: string }> {
  const check = classifySupportedFile(file.name, file.type, file.size, lang);
  if (!check.ok || !check.kind || !check.mimeType) {
    return {
      ok: false,
      error:
        check.error ||
        (lang === 'ar' ? 'تعذّر قبول الملف المحدد.' : 'Unable to attach the selected file.'),
    };
  }

  let finalMime = check.mimeType;
  let finalBytes = file.size;
  let base64Data = '';
  let previewUrl: string | undefined;

  if (check.kind === 'image') {
    previewUrl = URL.createObjectURL(file);
    // Keep crisp lossless PNG/JPG when small/medium; downscale very heavy photos cleanly
    if (file.size > 2_000_000 && check.mimeType !== 'image/gif') {
      try {
        const img = await loadHtmlImage(previewUrl);
        const canvas = drawScaledImageToCanvas(
          img,
          img.naturalWidth || 1600,
          img.naturalHeight || 1200,
          1600,
        );
        const encoded = canvasToJpegBase64(canvas, 0.86);
        base64Data = encoded.base64Data;
        finalBytes = encoded.byteLength;
        finalMime = 'image/jpeg';
      } catch {
        base64Data = await readBlobAsBase64(file);
      }
    } else {
      base64Data = await readBlobAsBase64(file);
    }
  } else {
    base64Data = await readBlobAsBase64(file);
  }

  return {
    ok: true,
    attachment: {
      id,
      name: file.name,
      mimeType: finalMime,
      sizeBytes: finalBytes,
      kind: check.kind,
      previewUrl,
      base64Data,
    },
  };
}

export function toWireAttachment(attachment: PendingAttachment): WireAttachment {
  return {
    name: attachment.name,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    kind: attachment.kind,
    base64Data: attachment.base64Data,
  };
}

export async function prepareImageForLiveVision(
  attachment: PendingAttachment,
  maxDim = 1024,
): Promise<{ base64Jpeg: string; byteLength: number }> {
  const src =
    attachment.previewUrl || `data:${attachment.mimeType};base64,${attachment.base64Data}`;
  const img = await loadHtmlImage(src);
  const canvas = drawScaledImageToCanvas(
    img,
    img.naturalWidth || 1024,
    img.naturalHeight || 768,
    maxDim,
  );
  let encoded = canvasToJpegBase64(canvas, 0.8);
  if (encoded.byteLength > MAX_LIVE_VISION_FRAME_BYTES) {
    encoded = canvasToJpegBase64(canvas, 0.62);
  }
  return {
    base64Jpeg: encoded.base64Data,
    byteLength: encoded.byteLength,
  };
}

export function captureCameraFrameAsJpeg(
  videoEl: HTMLVideoElement,
  maxDim = 1024,
  quality = 0.78,
): { base64Data: string; byteLength: number; dataUrl: string } | null {
  if (
    !videoEl ||
    videoEl.readyState < 2 ||
    videoEl.videoWidth <= 0 ||
    videoEl.videoHeight <= 0
  ) {
    return null;
  }
  const canvas = drawScaledImageToCanvas(
    videoEl,
    videoEl.videoWidth,
    videoEl.videoHeight,
    maxDim,
  );
  let encoded = canvasToJpegBase64(canvas, quality);
  if (encoded.byteLength > MAX_LIVE_VISION_FRAME_BYTES) {
    encoded = canvasToJpegBase64(canvas, 0.58);
  }
  return encoded;
}

export function revokePendingAttachmentUrls(attachments: PendingAttachment[]): void {
  for (const att of attachments) {
    if (att.previewUrl) {
      try {
        URL.revokeObjectURL(att.previewUrl);
      } catch {
        // ignore double revoke
      }
    }
  }
}
