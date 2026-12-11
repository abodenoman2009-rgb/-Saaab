import type { IncomingMessage, Server } from 'node:http';
import type { Session } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { getVoiceProvider } from './providers/voiceProvider.ts';
import { MODELS } from './providers/aiProvider.ts';
import { liveClientMessageSchema, sanitizeApiError } from './validation.ts';

function isAllowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const reqHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0].trim() || req.headers.host;
    if (reqHost && originHost === reqHost) return true;
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && new URL(appUrl).host === originHost) return true;
    if (process.env.NODE_ENV !== 'production' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(originHost)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachLiveVoiceBridge(server: Server): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  const voiceProvider = getVoiceProvider();

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/ws/live') {
      return;
    }
    if (!isAllowedOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs) => {
    let liveSession: Session | null = null;
    let isClosing = false;
    let startedAt = 0;
    let turnCount = 0;
    let interruptionsCount = 0;

    // Heartbeat to prune stalled mobile sockets cleanly
    let alive = true;
    const heartbeat = setInterval(() => {
      if (!alive) {
        clientWs.terminate();
        return;
      }
      alive = false;
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.ping();
      }
    }, 25_000);

    clientWs.on('pong', () => {
      alive = true;
    });

    const closeLiveSession = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore cleanup close error
        }
        liveSession = null;
      }
    };

    clientWs.on('message', async (raw) => {
      let json: unknown;
      try {
        json = JSON.parse(raw.toString());
      } catch {
        safeSend(clientWs, { type: 'error', message: 'صيغة رسالة غير صالحة.' });
        return;
      }

      const parsed = liveClientMessageSchema.safeParse(json);
      if (!parsed.success) {
        safeSend(clientWs, { type: 'error', message: 'بيانات الجلسة الصوتية غير مكتملة.' });
        return;
      }

      const msg = parsed.data;

      if (msg.type === 'start') {
        closeLiveSession();
        startedAt = Date.now();
        turnCount = 0;
        interruptionsCount = 0;

        try {
          liveSession = await voiceProvider.connectLive(
            {
              voiceId: msg.voiceId,
              preferredName: msg.preferredName,
              languageMode: msg.languageMode,
              arabicDialect: msg.arabicDialect,
              toneStyle: msg.toneStyle,
              memories: msg.memories,
              recentMessages: msg.recentMessages,
            },
            {
              onMessage: (serverMsg) => {
                if (isClosing) return;
                const content = serverMsg.serverContent;
                if (!content) return;

                if (content.inputTranscription?.text) {
                  safeSend(clientWs, {
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }

                if (content.outputTranscription?.text) {
                  safeSend(clientWs, {
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend(clientWs, {
                      type: 'audio',
                      data: part.inlineData.data,
                    });
                  }
                }

                if (content.interrupted) {
                  interruptionsCount += 1;
                  safeSend(clientWs, { type: 'interrupted' });
                }

                if (content.turnComplete) {
                  turnCount += 1;
                  safeSend(clientWs, { type: 'turnComplete', turnCount });
                }
              },
              onError: (err) => {
                console.error('Gemini Live upstream error:', err instanceof Error ? err.message : 'unknown');
                const safe = sanitizeApiError(err);
                safeSend(clientWs, { type: 'error', code: safe.code, message: safe.message });
              },
              onClose: () => {
                if (isClosing) return;
                const durationSec = startedAt ? Math.max(0, Math.round((Date.now() - startedAt) / 1000)) : 0;
                safeSend(clientWs, {
                  type: 'ended',
                  durationSec,
                  turnCount,
                  interruptionsCount,
                  model: MODELS.live,
                });
              },
            },
          );

          if (isClosing) {
            closeLiveSession();
            return;
          }

          safeSend(clientWs, { type: 'ready', voiceId: msg.voiceId, model: MODELS.live });
        } catch (err) {
          console.error('Failed to open Gemini Live session:', err instanceof Error ? err.message : 'unknown');
          const safe = sanitizeApiError(err);
          safeSend(clientWs, { type: 'error', code: safe.code, message: safe.message });
        }
        return;
      }

      if (msg.type === 'audio' && liveSession) {
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // ignore dropped frame during teardown
        }
        return;
      }

      if (msg.type === 'text' && liveSession) {
        try {
          liveSession.sendRealtimeInput({ text: msg.text });
        } catch (err) {
          const safe = sanitizeApiError(err);
          safeSend(clientWs, { type: 'error', code: safe.code, message: safe.message });
        }
        return;
      }

      if (msg.type === 'interrupt') {
        interruptionsCount += 1;
        safeSend(clientWs, { type: 'interrupted' });
        return;
      }

      if (msg.type === 'stop') {
        const durationSec = startedAt ? Math.max(0, Math.round((Date.now() - startedAt) / 1000)) : 0;
        closeLiveSession();
        safeSend(clientWs, {
          type: 'ended',
          durationSec,
          turnCount,
          interruptionsCount,
          model: MODELS.live,
        });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      clearInterval(heartbeat);
      closeLiveSession();
    });

    clientWs.on('error', () => {
      isClosing = true;
      clearInterval(heartbeat);
      closeLiveSession();
    });
  });
}
