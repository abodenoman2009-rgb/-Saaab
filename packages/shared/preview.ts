import type { UILanguage } from './types';

const PRIVATE_HOST_RE =
  /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|\[::1\]|.*\.local)$/i;

export interface PreviewUrlResult {
  ok: boolean;
  url?: string;
  error?: string;
}

export function validatePreviewUrl(raw: string, lang: UILanguage): PreviewUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: lang === 'ar' ? 'أدخل رابط موقع لمعاينته.' : 'Enter a website URL to preview.',
    };
  }

  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasExplicitScheme ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      error: lang === 'ar' ? 'الرابط غير صالح. مثال: example.com' : 'Invalid URL. Example: example.com',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      error:
        lang === 'ar'
          ? 'يُسمح فقط بروابط HTTPS الآمنة داخل المعاينة.'
          : 'Only secure HTTPS URLs are allowed in preview.',
    };
  }

  if (!parsed.hostname || !parsed.hostname.includes('.') || PRIVATE_HOST_RE.test(parsed.hostname)) {
    return {
      ok: false,
      error:
        lang === 'ar'
          ? 'لا يمكن معاينة العناوين المحلية أو الداخلية.'
          : 'Local or private network addresses cannot be previewed.',
    };
  }

  return { ok: true, url: parsed.toString() };
}
