require('dotenv').config();
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');

const { createExpressApp } = require('./app');
const { buildPublicSnapshot } = require('./db');

const PORT = Number(process.env.PORT) || 3001;
const sseClients = new Set();
let wss = null;

function broadcastState() {
  const snapshot = buildPublicSnapshot(null);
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
}

const app = createExpressApp({ onBroadcast: broadcastState });
const server = http.createServer(app);
wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'STATE_UPDATED', snapshot: buildPublicSnapshot(null) }));
});

app.get('/api/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write(`event: state\ndata: ${JSON.stringify(buildPublicSnapshot(null))}\n\n`);
  sseClients.add(res);
  const hb = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => {
    clearInterval(hb);
    sseClients.delete(res);
  });
});

const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).send('API running. Run "npm run build" to build the React frontend into dist/.');
  });
}

server.listen(PORT, () => {
  console.log(`Christmas Carols Live Dashboard running at http://localhost:${PORT}`);
});
