const crypto = require('crypto');

// Ephemeral fallback secrets for local development/testing ONLY (never static hardcoded literals)
let ephemeralJwtSecret = null;
let ephemeralRefreshSecret = null;

function getEphemeralJwtSecret() {
  if (!ephemeralJwtSecret) {
    ephemeralJwtSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralJwtSecret;
}

function getEphemeralRefreshSecret() {
  if (!ephemeralRefreshSecret) {
    ephemeralRefreshSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralRefreshSecret;
}

function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  const jwtSecret = (env.JWT_SECRET || '').trim();
  const refreshSecret = (env.REFRESH_TOKEN_SECRET || '').trim();

  if (isProd) {
    if (!jwtSecret || jwtSecret.length < 16) {
      throw new Error('Production startup aborted: JWT_SECRET (min 16 chars) must be set.');
    }
    if (!refreshSecret || refreshSecret.length < 16) {
      throw new Error('Production startup aborted: REFRESH_TOKEN_SECRET (min 16 chars) must be set.');
    }
    if (!env.FRONTEND_URL) {
      throw new Error('Production startup aborted: FRONTEND_URL must be explicitly configured.');
    }
    if (!env.DATABASE_URL && (!env.DB_HOST || !env.DB_NAME || !env.DB_USER)) {
      throw new Error('Production startup aborted: MySQL DATABASE_URL or DB_HOST/DB_NAME/DB_USER must be set.');
    }
  }

  return {
    nodeEnv,
    isProd,
    isTest: nodeEnv === 'test',
    port: Number(env.PORT) || 3001,
    trustProxy: Number(env.TRUST_PROXY || 0),
    frontendUrl: (env.FRONTEND_URL || 'http://localhost:5173').trim(),
    timezone: (env.TIMEZONE || 'Asia/Kolkata').trim(),
    churchName: (env.CHURCH_NAME || "The Potter's Church").trim(),
    carolGroupName: (env.CAROL_GROUP_NAME || 'Christmas Carols Live').trim(),
    churchArea: (env.CHURCH_AREA || 'Laxmi Arcade, ICICI Building, 5th Phase KPHB, Hyderabad').trim(),
    db: {
      url: (env.DATABASE_URL || '').trim(),
      host: (env.DB_HOST || '127.0.0.1').trim(),
      port: Number(env.DB_PORT) || 3306,
      database: (env.DB_NAME || 'home_carols').trim(),
      user: (env.DB_USER || 'root').trim(),
      password: env.DB_PASSWORD !== undefined ? String(env.DB_PASSWORD) : '',
      connectionLimit: Math.max(2, Number(env.DB_CONNECTION_LIMIT) || 15),
      idleTimeoutMs: Math.max(5000, Number(env.DB_IDLE_TIMEOUT_MS) || 60000),
      ssl: String(env.DB_SSL || '').toLowerCase() === 'true'
    },
    auth: {
      jwtSecret: jwtSecret || getEphemeralJwtSecret(),
      usingEphemeralJwt: !jwtSecret,
      jwtExpiresIn: (env.JWT_EXPIRES_IN || '15m').trim(),
      refreshSecret: refreshSecret || getEphemeralRefreshSecret(),
      usingEphemeralRefresh: !refreshSecret,
      refreshTokenExpiresDays: Math.max(1, Number(env.REFRESH_TOKEN_EXPIRES_DAYS) || 14),
      maxFailedAttempts: 5,
      lockoutMinutes: 15
    },
    retention: {
      gpsDays: Math.max(1, Number(env.GPS_RETENTION_DAYS) || 7),
      pickupDays: Math.max(1, Number(env.PICKUP_RETENTION_DAYS) || 30),
      expiredAnnouncementDays: Math.max(1, Number(env.EXPIRED_ANNOUNCEMENT_DAYS) || 14),
      refreshTokenDays: Math.max(1, Number(env.REFRESH_TOKEN_CLEANUP_DAYS) || 30)
    },
    otp: {
      providerUrl: (env.OTP_PROVIDER_URL || '').trim(),
      apiKey: (env.OTP_PROVIDER_API_KEY || '').trim()
    }
  };
}

module.exports = { loadConfig };
