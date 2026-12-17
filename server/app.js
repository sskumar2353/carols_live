require('dotenv').config();
const express = require('express');

const { loadConfig } = require('./config/env');
const { createLogger, requestIdMiddleware } = require('./utils/logger');
const { createErrorHandler, notFoundHandler } = require('./utils/errors');
const { createDatabasePool } = require('./db/pool');
const {
  createCorsMiddleware,
  createHelmetMiddleware,
  createRateLimiters
} = require('./middleware/security');
const { createAuthMiddleware } = require('./auth');
const { createCarolsService } = require('./services/carolsService');
const { createAuthRouter } = require('./routes/auth');
const { createCarolsRouter } = require('./routes/carols');
const { createEventsRouter } = require('./routes/events');
const { createCommunityRouter } = require('./routes/community');
const { createAdminRouter } = require('./routes/admin');

function createExpressApp({
  db: injectedDb = null,
  config: injectedConfig = null,
  logger: injectedLogger = null,
  onBroadcast = null,
  getRealtimeStats = null,
  skipRateLimitForTests = false
} = {}) {
  const config = injectedConfig || loadConfig(process.env);
  const logger = injectedLogger || createLogger({ silent: config.isTest });
  const db = injectedDb || createDatabasePool(config, logger);

  if (config.auth.usingEphemeralJwt || config.auth.usingEphemeralRefresh) {
    logger.warn(
      'Using ephemeral per-process JWT/Refresh secrets because JWT_SECRET/REFRESH_TOKEN_SECRET are not configured in .env.'
    );
  }

  const app = express();
  app.locals.db = db;
  app.locals.config = config;
  app.locals.logger = logger;
  app.locals.skipRateLimitForTests = skipRateLimitForTests;

  if (config.trustProxy > 0) {
    app.set('trust proxy', config.trustProxy);
  }

  const limiters = createRateLimiters();

  app.use(requestIdMiddleware);
  app.use(createHelmetMiddleware());
  app.use(createCorsMiddleware(config));
  app.use(express.json({ limit: '512kb' }));
  app.use('/api', limiters.apiLimiter);

  const { attachUser, requireAuth, requireRoles } = createAuthMiddleware(db, config, logger);
  app.use('/api', attachUser);

  const broadcastState = async () => {
    if (typeof onBroadcast === 'function') {
      await onBroadcast();
    }
  };

  // Health Check (API + MySQL + Realtime)
  app.get('/api/health', async (_req, res) => {
    let dbOk = false;
    let dbError = null;
    try {
      dbOk = await db.checkHealth();
    } catch (err) {
      dbError = err.message;
    }
    const realtime = typeof getRealtimeStats === 'function'
      ? getRealtimeStats()
      : { websocketClients: 0, sseClients: 0, mode: 'http-only' };

    const status = dbOk ? 'ok' : 'degraded';
    res.status(dbOk ? 200 : 503).json({
      success: dbOk,
      status,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      timezone: config.timezone,
      checks: {
        api: 'up',
        database: dbOk ? 'up' : 'down',
        ...(dbError && !config.isProd ? { databaseError: dbError } : {}),
        realtime
      }
    });
  });

  const carolsService = createCarolsService({ db, config, logger });

  app.use(
    '/api/auth',
    createAuthRouter({
      db,
      config,
      logger,
      requireAuth,
      authLimiter: limiters.authLimiter
    })
  );
  app.use(
    '/api/carols',
    createCarolsRouter({
      db,
      config,
      logger,
      carolsService,
      broadcastState,
      requireRoles
    })
  );
  app.use(
    '/api/events',
    createEventsRouter({
      db,
      config,
      logger,
      broadcastState,
      requireRoles
    })
  );
  app.use(
    '/api',
    createCommunityRouter({
      db,
      config,
      logger,
      broadcastState,
      requireAuth,
      requireRoles,
      writeLimiter: limiters.writeLimiter
    })
  );
  app.use(
    '/api/admin',
    createAdminRouter({
      db,
      config,
      logger,
      carolsService,
      broadcastState,
      requireRoles,
      adminLimiter: limiters.adminLimiter
    })
  );

  // Unknown API routes return structured JSON 404 before global error middleware
  app.use('/api', notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}

module.exports = { createExpressApp };
