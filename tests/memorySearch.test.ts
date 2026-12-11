import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cosineSimilarity,
  extractKeywords,
  normalizeSearchText,
  rankMemories,
} from '../packages/shared/memorySearch';
import type { MemoryItem } from '../packages/shared/types';

const sample = (overrides: Partial<MemoryItem>): MemoryItem => ({
  id: 'id-1',
  userId: 'u1',
  category: 'fact',
  content: '',
  source: 'manual',
  pinned: false,
  keywords: [],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...overrides,
});

test('normalizeSearchText unifies Arabic alef variants, teh marbuta, and strips diacritics', () => {
  assert.equal(normalizeSearchText('أَحْمَدُ يَعْمَلُ فِي البَرْمَجَةِ'), 'احمد يعمل في البرمجه');
  assert.equal(normalizeSearchText('إبراهيم وآمنة وعلى'), 'ابراهيم وامنه وعلي');
});

test('extractKeywords strips stop words and deduplicates tokens', () => {
  const keys = extractKeywords('أحب العمل على تطوير التطبيقات وتطوير الصوت');
  assert.ok(keys.includes('تطوير'));
  assert.ok(!keys.includes('على'));
  assert.equal(keys.filter((k) => k === 'تطوير').length, 1);
});

test('cosineSimilarity computes exact vector alignment', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 1000) / 1000, 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([], []), 0);
});

test('rankMemories retrieves matching Arabic memory despite spelling variations and ranks semantic hits first', () => {
  const memories: MemoryItem[] = [
    sample({
      id: 'm1',
      category: 'project',
      content: 'أعمل على منصة تعليمية للأطفال',
      keywords: ['منصه', 'تعليميه'],
      embedding: [0.1, 0.9],
    }),
    sample({
      id: 'm2',
      category: 'preference',
      content: 'أفضل الإجابات المختصرة باللغة العربية',
      keywords: ['اجابات', 'مختصره'],
      embedding: [0.95, 0.05],
    }),
  ];

  const lexical = rankMemories(memories, 'منصة تعليمية', { includePinned: false });
  assert.equal(lexical[0]?.id, 'm1');

  const semantic = rankMemories(memories, 'concise answers', {
    queryEmbedding: [1, 0],
    includePinned: false,
  });
  assert.equal(semantic[0]?.id, 'm2');
});
