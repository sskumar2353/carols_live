const crypto = require('crypto');

const SENSITIVE_KEYS = new Set([
  'password',
  'passcode',
  'password_hash',
  'passcodehash',
  'token',
  'accesstoken',
  'refreshtoken',
  'token_hash',
  'authorization',
  'cookie',
  'secret',
  'jwt_secret',
  'refresh_token_secret',
  'db_password'
]);

function redactObject(value, depth = 0) {
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => redactObject(item, depth + 1));
  if (typeof value !== 'object') return value;

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = redactObject(val, depth + 1);
    }
  }
  return out;
}

function createLogger({ silent = false } = {}) {
  function emit(level, message, meta = {}) {
    if (silent) return;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...redactObject(meta)
    };
    const line = JSON.stringify(entry);
    if (level === 'ERROR') {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  }

  return {
    info: (msg, meta) => emit('INFO', msg, meta),
    warn: (msg, meta) => emit('WARN', msg, meta),
    error: (msg, meta) => emit('ERROR', msg, meta),
    security: (msg, meta) => emit('SECURITY', msg, meta),
    audit: (msg, meta) => emit('AUDIT', msg, meta)
  };
}

function requestIdMiddleware(req, res, next) {
  const incoming = req.get('x-request-id');
  const id = incoming && incoming.length <= 64 ? incoming : crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

module.exports = {
  createLogger,
  redactObject,
  requestIdMiddleware
};
