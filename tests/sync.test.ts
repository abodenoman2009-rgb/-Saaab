import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureSafeFirestoreId,
  isCustomizedSettings,
  mergeMessagesByIdAsc,
  mergeRecordsByIdDesc,
  selectGuestItemsToUpload,
} from '../packages/shared/sync.ts';
import {
  createDefaultSettings,
  type Conversation,
  type MemoryItem,
  type Message,
} from '../packages/shared/types.ts';

test('ensureSafeFirestoreId keeps valid IDs and replaces unsafe characters', () => {
  assert.equal(ensureSafeFirestoreId('conv_123-abc', 'fallback-1'), 'conv_123-abc');
  assert.equal(ensureSafeFirestoreId('bad/path..id', 'fallback-1'), 'fallback-1');
  assert.equal(ensureSafeFirestoreId('   ', 'fallback-2'), 'fallback-2');
});

test('mergeRecordsByIdDesc deduplicates by ID keeping the newest timestamp first', () => {
  const cloud = [
    { id: 'c1', title: 'Old title', updatedAt: '2026-12-11T10:00:00.000Z' },
    { id: 'c2', title: 'Cloud only', updatedAt: '2026-12-11T12:00:00.000Z' },
  ];
  const local = [
    { id: 'c1', title: 'Newer title', updatedAt: '2026-12-11T13:00:00.000Z' },
    { id: 'c3', title: 'Local only', updatedAt: '2026-12-11T11:00:00.000Z' },
  ];
  const merged = mergeRecordsByIdDesc(cloud, local, (item) => item.updatedAt, 10);
  assert.deepEqual(
    merged.map((m) => [m.id, m.title]),
    [
      ['c1', 'Newer title'],
      ['c2', 'Cloud only'],
      ['c3', 'Local only'],
    ],
  );
});

test('mergeMessagesByIdAsc sorts chronologically and prefers authoritative cloud copies', () => {
  const local: Message[] = [
    {
      id: 'm1',
      userId: 'u1',
      conversationId: 'c1',
      role: 'user',
      content: 'مرحباً',
      mode: 'text',
      language: 'ar',
      tokenCount: 2,
      createdAt: '2026-12-11T10:00:00.000Z',
    },
    {
      id: 'm2',
      userId: 'u1',
      conversationId: 'c1',
      role: 'assistant',
      content: 'أهلاً...',
      mode: 'text',
      language: 'ar',
      tokenCount: 2,
      createdAt: '2026-12-11T10:00:02.000Z',
      streaming: true,
    },
  ];
  const cloud: Message[] = [
    {
      ...local[1],
      content: 'أهلاً بك يا كريم!',
      streaming: false,
    },
  ];
  const merged = mergeMessagesByIdAsc(cloud, local, 50);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'm1');
  assert.equal(merged[1].content, 'أهلاً بك يا كريم!');
  assert.equal(merged[1].streaming, false);
});

test('isCustomizedSettings detects deviations from defaults', () => {
  const defaults = createDefaultSettings('guest');
  assert.equal(isCustomizedSettings(defaults), false);
  assert.equal(isCustomizedSettings({ ...defaults, voiceId: 'Orus' }), true);
  assert.equal(isCustomizedSettings({ ...defaults, speechRate: 1.2 }), true);
});

test('selectGuestItemsToUpload remaps unsafe IDs, strips sensitive memories, and skips duplicates', () => {
  let seq = 0;
  const idFactory = () => `safe-${++seq}`;
  const localConversations: Conversation[] = [
    {
      id: 'bad/conv',
      userId: 'guest',
      title: 'جلسة محلية',
      lastMessagePreview: 'سلام',
      lastMode: 'text',
      messageCount: 1,
      archived: false,
      createdAt: '2026-12-11T09:00:00.000Z',
      updatedAt: '2026-12-11T09:01:00.000Z',
    },
    {
      id: 'existing-conv',
      userId: 'guest',
      title: 'موجودة',
      lastMessagePreview: 'قديم',
      lastMode: 'text',
      messageCount: 1,
      archived: false,
      createdAt: '2026-12-11T08:00:00.000Z',
      updatedAt: '2026-12-11T08:01:00.000Z',
    },
  ];
  const localMessagesByConv: Record<string, Message[]> = {
    'bad/conv': [
      {
        id: 'bad/msg',
        userId: 'guest',
        conversationId: 'bad/conv',
        role: 'user',
        content: 'السلام عليكم',
        mode: 'text',
        language: 'ar',
        tokenCount: 3,
        createdAt: '2026-12-11T09:00:00.000Z',
      },
      {
        id: 'empty-msg',
        userId: 'guest',
        conversationId: 'bad/conv',
        role: 'assistant',
        content: '   ',
        mode: 'text',
        language: 'ar',
        tokenCount: 0,
        createdAt: '2026-12-11T09:00:05.000Z',
      },
    ],
  };
  const localMemories: MemoryItem[] = [
    {
      id: 'mem-1',
      userId: 'guest',
      category: 'preference',
      content: 'يفضّل الملخصات القصيرة',
      source: 'manual',
      pinned: false,
      keywords: [],
      createdAt: '2026-12-11T09:00:00.000Z',
      updatedAt: '2026-12-11T09:00:00.000Z',
    },
    {
      id: 'mem-secret',
      userId: 'guest',
      category: 'fact',
      content: 'كلمة المرور الخاصة بي هي Secret12345',
      source: 'manual',
      pinned: false,
      keywords: [],
      createdAt: '2026-12-11T09:00:00.000Z',
      updatedAt: '2026-12-11T09:00:00.000Z',
    },
    {
      id: 'mem-dup',
      userId: 'guest',
      category: 'fact',
      content: 'اسمه كريم',
      source: 'manual',
      pinned: false,
      keywords: [],
      createdAt: '2026-12-11T09:00:00.000Z',
      updatedAt: '2026-12-11T09:00:00.000Z',
    },
  ];
  const cloudMemories: MemoryItem[] = [
    { ...localMemories[2], id: 'cloud-mem-1', userId: 'uid-9' },
  ];

  const plan = selectGuestItemsToUpload({
    uid: 'uid-9',
    localConversations,
    localMessagesByConv,
    localMemories,
    localUsage: [],
    cloudConversations: [{ ...localConversations[1], userId: 'uid-9' }],
    cloudMemories,
    cloudUsage: [],
    idFactory,
  });

  assert.equal(plan.conversations.length, 1);
  assert.equal(plan.conversations[0].id, 'safe-1');
  assert.equal(plan.conversations[0].userId, 'uid-9');
  assert.equal(plan.messages.length, 1);
  assert.equal(plan.messages[0].conversationId, 'safe-1');
  assert.equal(plan.messages[0].id, 'safe-2');
  assert.equal(plan.memories.length, 1);
  assert.equal(plan.memories[0].id, 'mem-1');
});
