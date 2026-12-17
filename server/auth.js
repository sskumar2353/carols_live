const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { AppError } = require('./utils/errors');

const REFRESH_COOKIE_NAME = 'hc_refresh_token';

async function hashPasscode(passcode) {
  return bcrypt.hash(String(passcode), 12);
}

async function verifyPasscode(passcode, storedHash) {
  if (!storedHash || !passcode) return false;
  const rawHash = String(storedHash);

  if (rawHash.startsWith('$2')) {
    return bcrypt.compare(String(passcode), rawHash);
  }

  // Legacy scrypt format (`salt:hexKey`) preserved for migrated JSON records
  const parts = rawHash.split(':');
  if (parts.length === 2) {
    const [salt, hexKey] = parts;
    const derived = crypto.scryptSync(String(passcode), salt, 32);
    const keyBuf = Buffer.from(hexKey, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  }

  return false;
}

function createAccessToken(user, config) {
  return jwt.sign(
    {
      sub: String(user.id),
      role: String(user.roleCode || user.role || 'USER').toUpperCase()
    },
    config.auth.jwtSecret,
    {
      expiresIn: config.auth.jwtExpiresIn,
      issuer: 'home-carols-api',
      audience: 'home-carols-client'
    }
  );
}

function verifyAccessToken(token, config) {
  if (!token || typeof token !== 'string') return null;
  try {
    return jwt.verify(token, config.auth.jwtSecret, {
      issuer: 'home-carols-api',
      audience: 'home-carols-client'
    });
  } catch {
    return null;
  }
}

function hashRefreshToken(rawToken, config) {
  return crypto
    .createHmac('sha256', config.auth.refreshSecret)
    .update(String(rawToken))
    .digest('hex');
}

function generateRefreshTokenPair(config) {
  const rawToken = crypto.randomBytes(48).toString('base64url');
  const tokenHash = hashRefreshToken(rawToken, config);
  return { rawToken, tokenHash };
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function setRefreshTokenCookie(res, rawToken, config) {
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: config.auth.refreshTokenExpiresDays * 24 * 60 * 60 * 1000
  });
}

function clearRefreshTokenCookie(res, config) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    path: '/api/auth'
  });
}

function normalizeMobile(mobile) {
  return String(mobile || '').replace(/[^\d+]/g, '').trim();
}

function sanitizeUser(user) {
  if (!user) return null;
  const roleCode = String(user.roleCode || user.role || 'USER').toUpperCase();
  return {
    id: Number(user.id),
    name: user.name,
    mobile: user.mobile,
    email: user.email || null,
    role: roleCode.toLowerCase(),
    roleCode,
    status: user.status || (user.active ? 'ACTIVE' : 'INACTIVE'),
    active: Boolean(user.is_active ?? user.active),
    joinedCarols: Boolean(user.joined_carols ?? user.joinedCarols),
    last_login_at: user.last_login_at ? new Date(user.last_login_at).toISOString() : null,
    created_at: user.created_at ? new Date(user.created_at).toISOString() : null
  };
}

/**
 * Fail-closed OTP verification adapter.
 * Requires OTP_PROVIDER_URL and OTP_PROVIDER_API_KEY; never bypasses verification.
 */
function createOtpHook(config) {
  const providerUrl = config?.otp?.providerUrl || '';
  const apiKey = config?.otp?.apiKey || '';
  const configured = Boolean(providerUrl && apiKey);

  return {
    provider: configured ? 'sms-webhook' : 'unconfigured',
    otpEnabled: configured,
    async requestOtp(mobile) {
      if (!configured) {
        throw new AppError(
          501,
          'OTP_PROVIDER_NOT_CONFIGURED',
          'OTP verification is not configured on this server. Configure OTP_PROVIDER_URL and OTP_PROVIDER_API_KEY.'
        );
      }
      const resp = await fetch(`${providerUrl}/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({ mobile })
      });
      if (!resp.ok) {
        throw new AppError(502, 'OTP_DELIVERY_FAILED', 'Unable to send OTP verification code.');
      }
      return { sent: true, mode: 'sms-webhook' };
    },
    async verifyOtp(mobile, code) {
      if (!configured) {
        throw new AppError(
          501,
          'OTP_PROVIDER_NOT_CONFIGURED',
          'OTP verification is not configured on this server.'
        );
      }
      if (!code || String(code).trim().length < 4) {
        throw new AppError(400, 'OTP_CODE_INVALID', 'Invalid verification code.');
      }
      const resp = await fetch(`${providerUrl}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({ mobile, code: String(code).trim() })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.verified !== true) {
        throw new AppError(401, 'OTP_VERIFICATION_FAILED', 'OTP verification failed.');
      }
      return { verified: true };
    }
  };
}

async function fetchUserByIdWithRole(db, userId) {
  const rows = await db.query(
    `SELECT
       u.id, u.name, u.mobile, u.email, u.password_hash, u.status, u.is_active,
       u.joined_carols, u.failed_login_attempts, u.locked_until, u.last_login_at,
       u.created_at, u.deleted_at,
       COALESCE(MAX(CASE r.code
         WHEN 'ADMIN' THEN 'ADMIN'
         WHEN 'COORDINATOR' THEN 'COORDINATOR'
         ELSE 'USER'
       END), 'USER') AS roleCode
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.id = ? AND u.deleted_at IS NULL
     GROUP BY u.id
     LIMIT 1`,
    [Number(userId)]
  );
  return rows[0] || null;
}

async function fetchUserByMobileWithRole(db, mobile) {
  const rows = await db.query(
    `SELECT
       u.id, u.name, u.mobile, u.email, u.password_hash, u.status, u.is_active,
       u.joined_carols, u.failed_login_attempts, u.locked_until, u.last_login_at,
       u.created_at, u.deleted_at,
       COALESCE(MAX(CASE r.code
         WHEN 'ADMIN' THEN 'ADMIN'
         WHEN 'COORDINATOR' THEN 'COORDINATOR'
         ELSE 'USER'
       END), 'USER') AS roleCode
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.mobile = ? AND u.deleted_at IS NULL
     GROUP BY u.id
     LIMIT 1`,
    [mobile]
  );
  return rows[0] || null;
}

function createAuthMiddleware(db, config, logger) {
  async function attachUser(req, _res, next) {
    try {
      const header = req.get('authorization') || '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (!token) {
        req.user = null;
        return next();
      }
      const claims = verifyAccessToken(token, config);
      if (!claims || !claims.sub) {
        req.user = null;
        req.authFailure = 'TOKEN_INVALID_OR_EXPIRED';
        return next();
      }

      const found = await fetchUserByIdWithRole(db, claims.sub);
      if (!found || !found.is_active || found.status !== 'ACTIVE') {
        req.user = null;
        req.authFailure = found ? 'ACCOUNT_INACTIVE' : 'USER_NOT_FOUND';
        return next();
      }

      req.user = {
        ...found,
        id: Number(found.id),
        role: found.roleCode.toLowerCase(),
        active: true,
        joinedCarols: Boolean(found.joined_carols)
      };
      next();
    } catch (err) {
      logger?.error('Auth middleware lookup failure', { requestId: req.requestId, error: err.message });
      req.user = null;
      next();
    }
  }

  function requireAuth(req, _res, next) {
    if (!req.user) {
      if (req.authFailure === 'ACCOUNT_INACTIVE') {
        return next(new AppError(403, 'ACCOUNT_INACTIVE', 'Your account is currently deactivated. Contact the admin.'));
      }
      if (req.authFailure === 'TOKEN_INVALID_OR_EXPIRED') {
        return next(new AppError(401, 'TOKEN_EXPIRED', 'Your session has expired. Please sign in or refresh.'));
      }
      return next(new AppError(401, 'AUTH_REQUIRED', 'Please sign in to continue.'));
    }
    return next();
  }

  function requireRoles(...allowedRoles) {
    const normalizedAllowed = allowedRoles.map((r) => String(r).toLowerCase());
    return (req, _res, next) => {
      if (!req.user) {
        if (req.authFailure === 'TOKEN_INVALID_OR_EXPIRED') {
          return next(new AppError(401, 'TOKEN_EXPIRED', 'Your session has expired. Please sign in again.'));
        }
        return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication required.'));
      }
      if (!normalizedAllowed.includes(req.user.role)) {
        logger?.security('Unauthorized role access attempt blocked', {
          requestId: req.requestId,
          userId: req.user.id,
          userRole: req.user.roleCode,
          requiredRoles: normalizedAllowed,
          path: req.originalUrl
        });
        return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.'));
      }
      return next();
    };
  }

  return { attachUser, requireAuth, requireRoles };
}

module.exports = {
  REFRESH_COOKIE_NAME,
  hashPasscode,
  verifyPasscode,
  createAccessToken,
  verifyAccessToken,
  hashRefreshToken,
  generateRefreshTokenPair,
  parseCookies,
  setRefreshTokenCookie,
  clearRefreshTokenCookie,
  normalizeMobile,
  sanitizeUser,
  createOtpHook,
  fetchUserByIdWithRole,
  fetchUserByMobileWithRole,
  createAuthMiddleware
};
