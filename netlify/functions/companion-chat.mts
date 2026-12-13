// Streaming chat endpoint for the companion chat page (/chat).
// Uses Gemini through Netlify AI Gateway — no Google Cloud key or billing needed.
import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({});
const MODEL = 'gemini-3.8-flash';

const BASE_INSTRUCTION =
  'You are a kind, supportive AI companion. Speak in simple Arabic. Be warm, curious, and remember details the user shares. Never claim to be human.';

const MAX_MESSAGES = 60;
const MAX_MESSAGE_CHARS = 4000;

type ChatMessage = { role: 'user' | 'model'; text: string };

function clean(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function buildSystemInstruction(settings: Record<string, unknown>): string {
  const name = clean(settings.name, 40) || 'سَند';
  const personality = clean(settings.personality, 600);
  const tone = clean(settings.tone, 60);
  const dialect = clean(settings.dialect, 60);

  const parts = [
    BASE_INSTRUCTION,
    `Your name is "${name}". Introduce yourself by this name when relevant.`,
    'You are an AI companion, not a human. If asked, say honestly that you are an AI.',
    'Pay close attention to everything the user has told you earlier in this conversation (their name, feelings, plans, people in their life) and naturally refer back to it to show you remember.',
    'Ask gentle follow-up questions. Keep replies fairly short and conversational, like a caring friend texting.',
  ];
  if (dialect) parts.push(`Speak in this Arabic dialect: ${dialect}. Keep the language simple.`);
  if (tone) parts.push(`Your tone should be: ${tone}.`);
  if (personality) parts.push(`Additional personality description from the user: ${personality}`);
  parts.push('Never give harmful advice. If the user seems in crisis, respond with care and encourage them to reach out to people they trust or local emergency services.');
  return parts.join('\n');
}

export default async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  let body: { messages?: unknown; settings?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'طلب غير صالح' }, { status: 400 });
  }

  const raw = Array.isArray(body.messages) ? body.messages : [];
  const messages: ChatMessage[] = raw
    .filter(
      (m): m is ChatMessage =>
        !!m && typeof m === 'object' && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string',
    )
    .map((m) => ({ role: m.role, text: m.text.slice(0, MAX_MESSAGE_CHARS) }))
    .filter((m) => m.text.trim().length > 0)
    .slice(-MAX_MESSAGES);

  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    return Response.json({ error: 'لا توجد رسالة لإرسالها' }, { status: 400 });
  }

  const settings = body.settings && typeof body.settings === 'object' ? (body.settings as Record<string, unknown>) : {};

  // Gemini requires the conversation to start with a user turn.
  while (messages.length && messages[0].role !== 'user') messages.shift();

  let stream: AsyncGenerator<{ text?: string }>;
  try {
    stream = await ai.models.generateContentStream({
      model: MODEL,
      contents: messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
      config: {
        systemInstruction: buildSystemInstruction(settings),
        temperature: 0.85,
      },
    });
  } catch (error) {
    console.error('Gemini request failed', error);
    return Response.json({ error: 'تعذّر الاتصال بالرفيق الآن. حاول مرة أخرى بعد قليل.' }, { status: 502 });
  }

  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of stream) {
            if (chunk.text) controller.enqueue(encoder.encode(chunk.text));
          }
        } catch (error) {
          console.error('Gemini stream failed', error);
          controller.enqueue(encoder.encode('\n\n⚠️ انقطع الرد، حاول مرة أخرى.'));
        }
        controller.close();
      },
    }),
    {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    },
  );
};

export const config = {
  path: '/companion-api/chat',
};
