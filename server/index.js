require('dotenv').config();
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');

const { loadConfig } = require('./config/env');
const { createLogger } = require('./utils/logger');
const { createDatabasePool } = require('./db/pool');
const { createExpressApp } = require('./app');
const { buildPublicSnapshot } = require('./services/snapshotService');
const { runRetentionCleanup } = require('./services/retentionService');
const { createErrorHandler } = require('./utils/errors');

const config = loadConfig(process.env);
const logger = createLogger();
const db = createDatabasePool(config, logger);

const sseClients = new Set();
let wss = null;
let heartbeatTimer = null;
let retentionTimer = null;
let isShuttingDown = false;

async function broadcastState() {
  if (isShuttingDown) return;
  try {
    const snapshot = await buildPublicSnapshot(db, null, config);
    const wsPayload = JSON.stringify({ type: 'STATE_UPDATED', snapshot });

    if (wss) {
      for (const client of wss.clients) {
        if (client.readyState === 1) {
          client.send(wsPayload);
        }
      }
    }

    const ssePayload = `event: state\ndata: ${JSON.stringify(snapshot)}\n\n`;
    for (const res of sseClients) {
      res.write(ssePayload);
    }
  } catch (err) {
    logger.error('Failed to broadcast realtime snapshot', { error: err.message });
  }
}

const app = createExpressApp({
  db,
  config,
  logger,
  onBroadcast: broadcastState,
  getRealtimeStats: () => ({
    mode: 'websocket+sse',
    websocketClients: wss ? wss.clients.size : 0,
    sseClients: sseClients.size
  })
});

// SSE realtime fallback stream (hydrated from MySQL on connect)
app.get('/api/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    const snapshot = await buildPublicSnapshot(db, null, config);
    res.write(`event: state\ndata: ${JSON.stringify(snapshot)}\n\n`);
  } catch (err) {
    logger.error('SSE initial snapshot failed', { error: err.message });
  }

  sseClients.add(res);
  const hb = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(hb);
    sseClients.delete(res);
  });
});

// Serve built production frontend from dist/ (never legacy public/)
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { maxAge: '1d', index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).send('API running. Run "npm run build" to build the React frontend into dist/.');
  });
}

app.use(createErrorHandler(logger));

const server = http.createServer(app);
wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', async (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  ws.on('error', (err) => {
    logger.warn('WebSocket client error', { error: err.message });
  });

  try {
    const snapshot = await buildPublicSnapshot(db, null, config);
    if (ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'STATE_UPDATED', snapshot }));
    }
  } catch (err) {
    logger.error('WebSocket initial MySQL hydration failed', { error: err.message });
  }
});

// Stale WebSocket connection detection (terminate unresponsive sockets)
heartbeatTimer = setInterval(() => {
  if (!wss) return;
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

retentionTimer = setInterval(() => {
  runRetentionCleanup(db, config, logger);
}, 6 * 60 * 60 * 1000);

async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info(`Received ${signal}. Starting graceful shutdown...`);

  clearInterval(heartbeatTimer);
  clearInterval(retentionTimer);

  for (const res of sseClients) {
    try {
      res.end();
    } catch {
      // Ignore SSE close errors
    }
  }
  sseClients.clear();

  if (wss) {
    for (const ws of wss.clients) {
      try {
        ws.close(1001, 'Server shutting down');
      } catch {
        ws.terminate();
      }
    }
    wss.close();
  }

  server.close(async () => {
    try {
      await db.close();
      logger.info('MySQL connection pool closed cleanly.');
      process.exit(0);
    } catch (err) {
      logger.error('Error closing MySQL pool during shutdown', { error: err.message });
      process.exit(1);
    }
  });

  setTimeout(() => {
    logger.warn('Forced exit after shutdown timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

server.listen(config.port, () => {
  logger.info('Home Carols production server listening', {
    port: config.port,
    nodeEnv: config.nodeEnv,
    timezone: config.timezone
  });
});
