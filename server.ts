import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createServer as createViteServer } from 'vite';
import { ai, getAIProvider, isGeminiConfigured, MODELS } from './server/providers/aiProvider.ts';
import { getVoiceProvider } from './server/providers/voiceProvider.ts';
import { attachLiveVoiceBridge } from './server/liveBridge.ts';
import { inspectAttachmentForVoice } from './server/multimodal.ts';
import {
  chatStreamRequestSchema,
  memoryExtractRequestSchema,
  memorySearchRequestSchema,
  multimodalInspectRequestSchema,
  sanitizeApiError,
  transcribeRequestSchema,
  ttsRequestSchema,
} from './server/validation.ts';
import { rankMemories } from './packages/shared/memorySearch.ts';
import { estimateUsageCostUsd } from './packages/shared/persona.ts';
import type { MemoryItem } from './packages/shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  const server = http.createServer(app);
  const aiProvider = getAIProvider();
  const voiceProvider = getVoiceProvider();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
    }),
  );

  app.use(express.json({ limit: '24mb' }));

  const generalLimiter = rateLimit({
    windowMs: 60_000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'طلبات كثيرة جداً خلال دقيقة. يرجى التريّث لحظات.' },
  });

  const aiLimiter = rateLimit({
    windowMs: 60_000,
    max: 45,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'تم تجاوز معدل طلبات المحادثة. يرجى المحاولة بعد قليل.' },
  });

  app.use('/api', generalLimiter);

  // Startup env visibility (never prints actual secret values)
  if (!isGeminiConfigured()) {
    console.warn('[Rafiq AI] Notice: GEMINI_API_KEY is not set. AI chat and voice routes will return HTTP 503 until configured.');
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'rafiq-ai',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      providers: {
        ai: aiProvider.name,
        voice: voiceProvider.name,
        chatModel: MODELS.chat,
        liveModel: MODELS.live,
        ttsModel: MODELS.tts,
        transcribeModel: MODELS.transcribe,
      },
      configured: {
        gemini: isGeminiConfigured(),
        smtp: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
      },
    });
  });

  app.get('/api/voice/voices', async (_req, res) => {
    try {
      const voices = await voiceProvider.listVoices();
      res.json({ provider: voiceProvider.name, voices });
    } catch (error) {
      const safe = sanitizeApiError(error);
      res.status(safe.status).json({ error: safe.message, code: safe.code });
    }
  });

  app.post('/api/chat/stream', aiLimiter, async (req, res) => {
    const parsed = chatStreamRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'بيانات الرسالة غير صالحة.',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      const memoryQuery =
        parsed.data.message ||
        parsed.data.attachments.map((item) => item.name).join(' ') ||
        'تحليل مرفق';
      const relevantMemories = rankMemories(parsed.data.memories, memoryQuery, {
        limit: 10,
        includePinned: true,
      });

      const result = await aiProvider.streamChat(
        {
          message: parsed.data.message,
          attachments: parsed.data.attachments,
          taskMode: parsed.data.taskMode,
          targetLanguage: parsed.data.targetLanguage,
          history: parsed.data.history,
          memories: relevantMemories,
          preferredName: parsed.data.preferredName,
          languageMode: parsed.data.languageMode,
          arabicDialect: parsed.data.arabicDialect,
          toneStyle: parsed.data.toneStyle,
          thinkingMode: parsed.data.thinkingMode,
          voiceType: parsed.data.voiceType,
          signal: abortController.signal,
        },
        (delta) => {
          writeEvent('delta', { text: delta });
        },
      );

      const estimatedCostUsd = estimateUsageCostUsd({
        kind: 'chat',
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
      });

      writeEvent('done', {
        text: result.fullText,
        usage: {
          kind: 'chat',
          model: result.model,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          audioSeconds: 0,
          ttsChars: 0,
          estimatedCostUsd,
        },
      });
    } catch (error) {
      if (!abortController.signal.aborted) {
        console.error('[Rafiq AI] Stream chat error:', error instanceof Error ? error.message : 'unknown');
        const safe = sanitizeApiError(error);
        writeEvent('error', { error: safe.message, code: safe.code });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post('/api/multimodal/inspect', aiLimiter, async (req, res) => {
    const parsed = multimodalInspectRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'تعذّر قراءة بيانات المرفق. يرجى التحقق من نوع الملف وحجمه.',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    try {
      const inspected = await inspectAttachmentForVoice({
        attachment: parsed.data.attachment,
        aiClient: ai,
        chatModel: MODELS.chat,
      });
      const estCost = estimateUsageCostUsd({
        kind: 'chat',
        inputTokens: inspected.inputTokens,
        outputTokens: inspected.outputTokens,
      });
      res.json({
        kind: inspected.kind,
        name: inspected.name,
        extractedText: inspected.extractedText,
        usage:
          inspected.inputTokens > 0 || inspected.outputTokens > 0
            ? {
                kind: 'chat',
                model: MODELS.chat,
                inputTokens: inspected.inputTokens,
                outputTokens: inspected.outputTokens,
                audioSeconds: 0,
                ttsChars: 0,
                estimatedCostUsd: estCost,
              }
            : null,
      });
    } catch (error) {
      console.error('[Rafiq AI] Multimodal inspect error:', error instanceof Error ? error.message : 'unknown');
      const safe = sanitizeApiError(error);
      res.status(safe.status).json({ error: safe.message, code: safe.code });
    }
  });

  app.post('/api/voice/tts', aiLimiter, async (req, res) => {
    const parsed = ttsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات التحويل الصوتي غير صالحة.' });
      return;
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const output = await voiceProvider.synthesize(parsed.data.text, {
        voiceId: parsed.data.voiceId,
        voiceType: parsed.data.voiceType,
        toneStyle: parsed.data.toneStyle,
        language: parsed.data.language,
        signal: abortController.signal,
      });

      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }

      res.setHeader('Content-Type', output.mimeType);
      res.setHeader('Content-Length', String(output.audioBuffer.byteLength));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Rafiq-Tts-Chars', String(output.chars));
      res.setHeader('X-Rafiq-Tts-Model', output.model);
      res.setHeader(
        'X-Rafiq-Est-Cost',
        String(estimateUsageCostUsd({ kind: 'tts', ttsChars: output.chars })),
      );
      res.status(200).send(output.audioBuffer);
    } catch (error) {
      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }
      console.error('[Rafiq AI] TTS error:', error instanceof Error ? error.message : 'unknown');
      const safe = sanitizeApiError(error);
      res.status(safe.status).json({ error: safe.message, code: safe.code });
    }
  });

  app.post('/api/voice/transcribe', aiLimiter, async (req, res) => {
    const parsed = transcribeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'تعذّر قراءة التسجيل الصوتي المرسل.' });
      return;
    }

    try {
      const result = await voiceProvider.transcribe(
        parsed.data.audioBase64,
        parsed.data.mimeType,
        parsed.data.languageMode,
      );
      const approxSeconds = Math.max(1, Math.round((parsed.data.audioBase64.length * 0.75) / 6000));
      res.json({
        text: result.text,
        usage: {
          kind: 'stt',
          model: result.model,
          inputTokens: 0,
          outputTokens: 0,
          audioSeconds: approxSeconds,
          ttsChars: 0,
          estimatedCostUsd: estimateUsageCostUsd({ kind: 'stt', audioSeconds: approxSeconds }),
        },
      });
    } catch (error) {
      console.error('[Rafiq AI] Transcribe error:', error instanceof Error ? error.message : 'unknown');
      const safe = sanitizeApiError(error);
      res.status(safe.status).json({ error: safe.message, code: safe.code });
    }
  });

  app.post('/api/memory/extract', aiLimiter, async (req, res) => {
    const parsed = memoryExtractRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات المحادثة غير صالحة للاستخلاص.' });
      return;
    }

    try {
      const result = await aiProvider.extractMemories(
        parsed.data.messages,
        parsed.data.existingMemories,
      );
      res.json({
        items: result.items,
        usage: {
          kind: 'memory',
          model: MODELS.chat,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          audioSeconds: 0,
          ttsChars: 0,
          estimatedCostUsd: estimateUsageCostUsd({
            kind: 'memory',
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
          }),
        },
      });
    } catch (error) {
      console.error('[Rafiq AI] Memory extract error:', error instanceof Error ? error.message : 'unknown');
      const safe = sanitizeApiError(error);
      res.status(safe.status).json({ error: safe.message, code: safe.code });
    }
  });

  app.post('/api/memory/search', aiLimiter, async (req, res) => {
    const parsed = memorySearchRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'استعلام البحث غير صالح.' });
      return;
    }

    try {
      const { query, memories, limit } = parsed.data;
      let queryEmbedding: number[] | undefined;
      const enriched: MemoryItem[] = [...memories];

      if (isGeminiConfigured() && memories.length > 0 && memories.length <= 24) {
        const qVec = await aiProvider.embedText(query);
        if (qVec) {
          queryEmbedding = qVec;
          const vecs = await Promise.all(memories.map((m) => aiProvider.embedText(m.content)));
          for (let i = 0; i < enriched.length; i++) {
            const v = vecs[i];
            if (v) enriched[i] = { ...enriched[i], embedding: v };
          }
        }
      }

      const ranked = rankMemories(enriched, query, {
        limit,
        queryEmbedding,
        includePinned: false,
      }).map(({ embedding: _drop, ...rest }) => rest);

      res.json({
        results: ranked,
        semantic: Boolean(queryEmbedding),
      });
    } catch (error) {
      const safe = sanitizeApiError(error);
      res.status(safe.status).json({ error: safe.message, code: safe.code });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });

  // Real-time bidirectional voice WebSocket proxy
  attachLiveVoiceBridge(server);

  if (!IS_PROD) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: { server },
        hmr: !hmrDisabled,
        ws: { server, path: '/__vite_hmr' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(503).send('Build output missing. Run npm run build.');
      }
    });
  }

  // Centralized error boundary
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Rafiq AI] Unhandled server error:', err instanceof Error ? err.message : 'unknown');
    if (!res.headersSent) {
      res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم.' });
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Rafiq AI] Server ready on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

bootstrap().catch((err) => {
  console.error('[Rafiq AI] Fatal startup failure:', err);
  process.exit(1);
});
