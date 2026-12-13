// Netlify Server entry: runs the Express API (/api/*) and the real-time
// voice-call WebSocket bridge (/ws/live). Static files in dist/ are served by
// Netlify's CDN, so only these paths are routed to the server.
import type { Config } from '@netlify/server';
import { attachErrorHandler, createApiServer } from '../../server/app.ts';

const { app, server } = createApiServer();
attachErrorHandler(app);

// Self-started server so WebSocket upgrades (used by the live voice call) work.
server.listen(Number(process.env.PORT || 3000));

export const config: Config = {
  path: ['/api/*', '/ws/*'],
};
