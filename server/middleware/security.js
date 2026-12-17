const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const { AppError } = require('../utils/errors');

function createRateLimiter({ windowMs, max, code, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => Boolean(req.app?.locals?.skipRateLimitForTests),
    handler: (req, res) => {
      req.app?.locals?.logger?.security('Rate limit exceeded', {
        requestId: req.requestId,
        ip: req.ip,
        path: req.originalUrl,
        code
      });
      res.status(429).json({
        success: false,
        message: message || 'Too many requests. Please wait a moment and try again.',
        code: code || 'RATE_LIMIT_EXCEEDED'
      });
    }
  });
}

function createCorsMiddleware(config) {
  const allowedOrigins = config.frontendUrl
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      if (!config.isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        return callback(null, true);
      }
      return callback(new AppError(403, 'CORS_ORIGIN_DENIED', 'Origin is not allowed by CORS policy.'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key', 'X-Request-Id']
  });
}

function createHelmetMiddleware() {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://unpkg.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: [
          "'self'",
          'data:',
          'blob:',
          'https://*.tile.openstreetmap.org',
          'https://unpkg.com'
        ],
        connectSrc: ["'self'", 'ws:', 'wss:', 'https://*.tile.openstreetmap.org'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  });
}

function createRateLimiters() {
  return {
    apiLimiter: createRateLimiter({
      windowMs: 60 * 1000,
      max: 240,
      code: 'API_RATE_LIMIT',
      message: 'Too many requests from this network. Please slow down.'
    }),
    authLimiter: createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 20,
      code: 'AUTH_RATE_LIMIT',
      message: 'Too many sign-in or registration attempts. Please try again in 15 minutes.'
    }),
    writeLimiter: createRateLimiter({
      windowMs: 60 * 1000,
      max: 25,
      code: 'WRITE_RATE_LIMIT',
      message: 'You are submitting updates too quickly. Please wait a moment.'
    }),
    adminLimiter: createRateLimiter({
      windowMs: 60 * 1000,
      max: 90,
      code: 'ADMIN_RATE_LIMIT',
      message: 'Admin rate limit reached. Please pause briefly.'
    })
  };
}

module.exports = {
  createCorsMiddleware,
  createHelmetMiddleware,
  createRateLimiters
};
