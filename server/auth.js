const crypto = require('crypto');

const AUTH_SECRET = process.env.AUTH_SECRET || 'christmas-carols-dev-secret-change-me';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function hashPasscode(passcode) {
  const salt = crypto.randomBytes(12).toString('hex');
  const derived = crypto.scryptSync(String(passcode), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscode(passcode, storedHash) {
  if (!storedHash || !passcode) return false;
  const parts = String(storedHash).split(':');
  if (parts.length !== 2) return false;
  const [salt, hexKey] = parts;
  const derived = crypto.scryptSync(String(passcode), salt, 32);
  const keyBuf = Buffer.from(hexKey, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signPayload(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function createToken(user) {
  return signPayload({
    sub: user.id,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS
  });
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    mobile: user.mobile,
    role: user.role,
    active: Boolean(user.active),
    joinedCarols: Boolean(user.joinedCarols),
    created_at: user.created_at
  };
}

function normalizeMobile(mobile) {
  return String(mobile || '').replace(/[^\d+]/g, '').trim();
}

/**
 * OTP Verification Hook (MVP stub — ready for SMS provider integration later)
 */
function createOtpHook() {
  return {
    provider: 'mvp-direct',
    otpEnabled: false,
    async requestOtp(_mobile) {
      return { sent: true, mode: 'mvp-skip' };
    },
    async verifyOtp(_mobile, _code) {
      return { verified: true };
    }
  };
}

function createAuthMiddleware(getDb) {
  function attachUser(req, _res, next) {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      req.user = null;
      return next();
    }
    const claims = verifyToken(token);
    if (!claims) {
      req.user = null;
      return next();
    }
    const db = getDb();
    const found = db.users.find((u) => u.id === claims.sub);
    if (!found || !found.active) {
      req.user = null;
      return next();
    }
    req.user = found;
    next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Please sign in to continue.' });
    }
    if (!req.user.active) {
      return res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
    }
    next();
  }

  function requireRoles(...roles) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (!roles.includes(req.user.role)) {
        return res.status(403).json({ error: 'You do not have permission to perform this action.' });
      }
      next();
    };
  }

  return { attachUser, requireAuth, requireRoles };
}

module.exports = {
  hashPasscode,
  verifyPasscode,
  createToken,
  verifyToken,
  sanitizeUser,
  normalizeMobile,
  createOtpHook,
  createAuthMiddleware
};
