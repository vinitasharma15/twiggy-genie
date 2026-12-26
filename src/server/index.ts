import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import { getDb } from './db.js';
import { resumeActiveSimulations } from './simulator.js';
import { requireAuth, type AuthedRequest } from './auth.js';
import { apiRouter } from './routes/api.js';
import { handleMcpRequest } from './mcp/server.js';
import { runGenieAgent } from './agent/genieAgent.js';

// Initialize DB & seed idempotently on boot
const db = getDb();
const rCount = (db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number }).c;
const dCount = (db.prepare('SELECT COUNT(*) as c FROM dishes').get() as { c: number }).c;
console.log(`[db] Ready with ${rCount} restaurants and ${dCount} dishes.`);
resumeActiveSimulations();

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Remote Streamable HTTP MCP endpoint (authenticated via per-user Bearer token)
app.all('/mcp', (req, res) => {
  void handleMcpRequest(req, res);
});

// Streaming Genie Agent Chat (SSE over POST)
const chatSchema = z.object({
  message: z.string().min(1).max(1500),
  session_id: z.string().optional(),
});

app.post('/api/chat', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Please provide a non-empty message (max 1500 chars).',
    });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const port = process.env.PORT ?? '3000';
    await runGenieAgent({
      user: req.user!,
      authToken: req.authToken!,
      message: parsed.data.message,
      sessionId: parsed.data.session_id,
      mcpBaseUrl: `http://127.0.0.1:${port}`,
      onEvent: (ev) => send(ev.type, ev.data),
    });
  } catch (err) {
    console.error('[chat] agent error:', err);
    send('error', {
      message: err instanceof Error ? err.message : 'Genie encountered an error.',
    });
  } finally {
    res.end();
  }
});

// REST API
app.use('/api', apiRouter);

// Serve built React SPA in production
const webDist = path.resolve(process.cwd(), 'dist/web');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/mcp')) {
      next();
      return;
    }
    res.sendFile(path.join(webDist, 'index.html'));
  });
}

const PORT = Number(process.env.PORT ?? '3000');
const HOST = process.env.HOST ?? '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`[twiggy-genie] Server listening on http://${HOST}:${PORT}`);
  console.log(`[twiggy-genie] MCP Streamable HTTP endpoint: http://localhost:${PORT}/mcp`);
  console.log(`[twiggy-genie] Eval token endpoint: POST http://localhost:${PORT}/api/eval/token`);
});
