import type { MemoryItem } from './types';

const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const STOP_WORDS = new Set([
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'هو', 'هي', 'هم', 'أنا', 'انا',
  'أنت', 'انت', 'نحن', 'أن', 'ان', 'إن', 'كان', 'كانت', 'يكون', 'لا', 'ما', 'لم', 'لن', 'قد', 'أو', 'او', 'ثم',
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'your', 'are', 'was', 'were', 'have', 'has', 'had', 'not',
  'but', 'what', 'when', 'where', 'how', 'who', 'can', 'could', 'would', 'should', 'from', 'about', 'into',
]);

export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .replace(ARABIC_DIACRITICS, '')
    .replace(/ـ/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractKeywords(text: string, maxKeywords = 10): string[] {
  const normalized = normalizeSearchText(text);
  if (!normalized) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of normalized.split(' ')) {
    if (token.length < 2 || STOP_WORDS.has(token)) continue;
    if (token.length > 40) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    result.push(token);
    if (result.length >= maxKeywords) break;
  }
  return result;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function rankMemories(
  memories: MemoryItem[],
  query: string,
  options: { limit?: number; queryEmbedding?: number[]; includePinned?: boolean } = {},
): MemoryItem[] {
  const maxItems = options.limit ?? 8;
  const includePinned = options.includePinned ?? true;
  if (memories.length === 0) return [];

  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery && !options.queryEmbedding) {
    return [...memories]
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, maxItems);
  }

  const queryTokens = extractKeywords(query, 20);
  const scored = memories.map((item) => {
    const normalizedContent = normalizeSearchText(item.content);
    const normalizedKeys = item.keywords.map(normalizeSearchText);

    let lexicalScore = 0;
    if (normalizedQuery && normalizedContent.includes(normalizedQuery)) {
      lexicalScore += 1.0;
    }
    if (queryTokens.length > 0) {
      let matched = 0;
      for (const qt of queryTokens) {
        if (normalizedContent.includes(qt) || normalizedKeys.some((k) => k.includes(qt) || qt.includes(k))) {
          matched += 1;
        }
      }
      lexicalScore += matched / queryTokens.length;
    }

    let semanticScore = 0;
    if (options.queryEmbedding && item.embedding && item.embedding.length === options.queryEmbedding.length) {
      semanticScore = Math.max(0, cosineSimilarity(options.queryEmbedding, item.embedding));
    }

    const identityBoost = item.category === 'identity' ? 0.25 : 0;
    const pinnedBoost = includePinned && item.pinned ? 0.35 : 0;
    const total = semanticScore * 1.4 + lexicalScore + identityBoost + pinnedBoost;

    return { item, total, directHit: lexicalScore > 0 || semanticScore >= 0.45 };
  });

  return scored
    .filter((entry) => entry.directHit || (includePinned && (entry.item.pinned || entry.item.category === 'identity')))
    .sort((a, b) => b.total - a.total)
    .slice(0, maxItems)
    .map((entry) => entry.item);
}
