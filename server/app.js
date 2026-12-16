require('dotenv').config();
const express = require('express');

const { createAuthMiddleware } = require('./auth');
const { getDb, persistDb, buildPublicSnapshot } = require('./db');
const { createAuthRouter } = require('./routes/auth');
const { createCarolsRouter } = require('./routes/carols');
const { createCommunityRouter } = require('./routes/community');
const { createAdminRouter } = require('./routes/admin');

function createExpressApp({ onBroadcast } = {}) {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  const { attachUser, requireAuth, requireRoles } = createAuthMiddleware(getDb);
  app.use(attachUser);

  const broadcastState = () => {
    if (typeof onBroadcast === 'function') {
      onBroadcast();
    }
  };

  app.use('/api/auth', createAuthRouter({ getDb, persistDb, requireAuth }));
  app.use('/api/carols', createCarolsRouter({ getDb, persistDb, broadcastState, requireRoles }));
  app.use(
    '/api',
    createCommunityRouter({ getDb, persistDb, broadcastState, requireAuth, requireRoles })
  );
  app.use('/api/admin', createAdminRouter({ getDb, persistDb, broadcastState, requireRoles }));

  return app;
}

module.exports = { createExpressApp };
