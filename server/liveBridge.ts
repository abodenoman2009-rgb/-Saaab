import type { IncomingMessage, Server } from 'node:http';
import type { Session } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { getVoiceProvider } from './providers/voiceProvider.ts';
import { MODELS } from './providers/aiProvider.ts';
import { liveClientMessageSchema, sanitizeApiError } from './validation.ts';
import { LiveTurnCancellationGuard } from '../packages/shared/vad.ts';
import { buildLiveMediaVoiceNotice } from '../packages/shared/multimodal.ts';
import { parseChangeVoiceArgs, VOICE_CHARACTER_TABLE } from '../packages/shared/voiceProfiles.ts';

function isAllowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const reqHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0].trim() || req.headers.host;
    if (reqHost && originHost === reqHost) return true;
    // APP_URL is user-configured; URL / DEPLOY_URL / DEPLOY_PRIME_URL are set by Netlify.
    const allowedUrls = [
      process.env.APP_URL,
      process.env.URL,
      process.env.DEPLOY_URL,
      process.env.DEPLOY_PRIME_URL,
    ];
    for (const candidate of allowedUrls) {
      const value = candidate?.trim();
      if (!value) continue;
      try {
        if (new URL(value).host === originHost) return true;
      } catch {
        // ignore malformed values
      }
    }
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
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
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
    let stoppedByClient = false;
    let startedAt = 0;
    let turnCount = 0;
    let interruptionsCount = 0;
    let audioSeq = 0;
    const turnGuard = new LiveTurnCancellationGuard();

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

      if (msg.type === 'ping') {
        alive = true;
        safeSend(clientWs, { type: 'pong', ts: msg.ts, serverTs: Date.now() });
        return;
      }

      if (msg.type === 'start') {
        closeLiveSession();
        turnGuard.reset();
        stoppedByClient = false;
        startedAt = Date.now();
        turnCount = 0;
        interruptionsCount = 0;
        audioSeq = 0;

        try {
          liveSession = await voiceProvider.connectLive(
            {
              voiceId: msg.voiceId,
              voiceType: msg.voiceType,
              preferredName: msg.preferredName,
              languageMode: msg.languageMode,
              arabicDialect: msg.arabicDialect,
              toneStyle: msg.toneStyle,
              interruptible: msg.interruptible,
              memories: msg.memories,
              recentMessages: msg.recentMessages,
            },
            {
              onMessage: (serverMsg) => {
                if (isClosing || stoppedByClient) return;

                const functionCalls = serverMsg.toolCall?.functionCalls;
                if (functionCalls && functionCalls.length > 0) {
                  for (const call of functionCalls) {
                    if (call.name !== 'change_voice') {
                      try {
                        liveSession?.sendToolResponse({
                          functionResponses: [
                            {
                              id: call.id,
                              name: call.name,
                              response: { success: false, error: `Unknown tool: ${call.name}` },
                            },
                          ],
                        });
                      } catch {
                        // ignore teardown write error
                      }
                      continue;
                    }

                    const requestedType = parseChangeVoiceArgs(call.args);
                    if (!requestedType) {
                      try {
                        liveSession?.sendToolResponse({
                          functionResponses: [
                            {
                              id: call.id,
                              name: call.name,
                              response: {
                                success: false,
                                error: 'Invalid voice_type. Expected one of: male, female, child_boy, child_girl.',
                              },
                            },
                          ],
                        });
                      } catch {
                        // ignore teardown write error
                      }
                      continue;
                    }

                    const targetProfile = VOICE_CHARACTER_TABLE[requestedType];
                    try {
                      liveSession?.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: {
                              success: true,
                              voice_type: targetProfile.type,
                              voice_id: targetProfile.voiceId,
                              message:
                                'Voice switch accepted and queued. Reply with one very short polite phrase (2 to 4 words) to acknowledge the change so the new session opens right away.',
                            },
                          },
                        ],
                      });
                    } catch {
                      // ignore teardown write error
                    }

                    safeSend(clientWs, {
                      type: 'voiceChangeRequested',
                      voiceType: targetProfile.type,
                      voiceId: targetProfile.voiceId,
                      callId: call.id,
                    });
                  }
                }

                const content = serverMsg.serverContent;
                if (!content) return;

                if (content.inputTranscription?.text) {
                  safeSend(clientWs, {
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }

                const hasModelOutput =
                  Boolean(content.outputTranscription?.text) ||
                  Boolean(content.modelTurn?.parts?.some((p) => Boolean(p.inlineData?.data)));

                if (hasModelOutput && turnGuard.shouldForwardModelOutput()) {
                  if (content.outputTranscription?.text) {
                    safeSend(clientWs, {
                      type: 'outputTranscript',
                      text: content.outputTranscription.text,
                    });
                  }

                  for (const part of content.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data) {
                      audioSeq += 1;
                      safeSend(clientWs, {
                        type: 'audio',
                        data: part.inlineData.data,
                        seq: audioSeq,
                        ts: Date.now(),
                      });
                    }
                  }
                }

                if (content.interrupted) {
                  turnGuard.onServerInterrupted();
                  interruptionsCount += 1;
                  safeSend(clientWs, { type: 'interrupted', source: 'server' });
                }

                if (content.turnComplete) {
                  const wasSuppressing = turnGuard.isSuppressing;
                  turnGuard.onServerTurnComplete();
                  if (!wasSuppressing) {
                    turnCount += 1;
                    safeSend(clientWs, { type: 'turnComplete', turnCount });
                  }
                }
              },
              onError: (err) => {
                console.error('Gemini Live upstream error:', err instanceof Error ? err.message : 'unknown');
                const safe = sanitizeApiError(err);
                safeSend(clientWs, { type: 'error', code: safe.code, message: safe.message });
              },
              onClose: (reason) => {
                if (isClosing || stoppedByClient) return;
                liveSession = null;
                const durationSec = startedAt ? Math.max(0, Math.round((Date.now() - startedAt) / 1000)) : 0;
                safeSend(clientWs, {
                  type: 'ended',
                  unexpected: true,
                  reason: reason || 'upstream_closed',
                  durationSec,
                  turnCount,
                  interruptionsCount,
                  model: MODELS.live,
                });
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.close(1012, 'upstream_closed');
                }
              },
            },
          );

          if (isClosing || stoppedByClient) {
            closeLiveSession();
            return;
          }

          safeSend(clientWs, {
            type: 'ready',
            voiceId: msg.voiceId,
            voiceType: msg.voiceType,
            model: MODELS.live,
          });

          if (msg.greetingPrompt) {
            try {
              liveSession.sendRealtimeInput({ text: msg.greetingPrompt });
            } catch {
              // ignore transient greeting send failure
            }
          }
        } catch (err) {
          console.error('Failed to open Gemini Live session:', err instanceof Error ? err.message : 'unknown');
          const safe = sanitizeApiError(err);
          safeSend(clientWs, { type: 'error', code: safe.code, message: safe.message });
        }
        return;
      }

      if (msg.type === 'audio' && liveSession && !stoppedByClient) {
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

      if (msg.type === 'video' && liveSession && !stoppedByClient) {
        try {
          liveSession.sendRealtimeInput({
            video: {
              data: msg.data,
              mimeType: 'image/jpeg',
            },
          });
        } catch {
          // ignore dropped frame during teardown
        }
        return;
      }

      if (msg.type === 'mediaContext' && liveSession && !stoppedByClient) {
        turnGuard.onClientTextTurn();
        try {
          const notice = buildLiveMediaVoiceNotice({
            label: msg.label,
            kind: msg.kind,
            extractedText: msg.extractedText,
            userQuestion: msg.userQuestion,
          });
          liveSession.sendRealtimeInput({ text: notice });
        } catch (err) {
          const safe = sanitizeApiError(err);
          safeSend(clientWs, { type: 'error', code: safe.code, message: safe.message });
        }
        return;
      }

      if (msg.type === 'text' && liveSession && !stoppedByClient) {
        turnGuard.onClientTextTurn();
        try {
          liveSession.sendRealtimeInput({ text: msg.text });
        } catch (err) {
          const safe = sanitizeApiError(err);
          safeSend(clientWs, { type: 'error', code: safe.code, message: safe.message });
        }
        return;
      }

      if (msg.type === 'interrupt') {
        turnGuard.onClientInterrupt();
        interruptionsCount += 1;
        safeSend(clientWs, { type: 'interrupted', source: 'user' });
        return;
      }

      if (msg.type === 'stop') {
        stoppedByClient = true;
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
