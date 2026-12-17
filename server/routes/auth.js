const express = require('express');
const crypto = require('crypto');
const {
  REFRESH_COOKIE_NAME,
  createAccessToken,
  generateRefreshTokenPair,
  hashRefreshToken,
  hashPasscode,
  verifyPasscode,
  parseCookies,
  setRefreshTokenCookie,
  clearRefreshTokenCookie,
  sanitizeUser,
  normalizeMobile,
  createOtpHook,
  fetchUserByIdWithRole,
  fetchUserByMobileWithRole
} = require('../auth');
const { AppError } = require('../utils/errors');
const { validateBody, schemas } = require('../middleware/validate');
const { recordAudit } = require('../services/auditService');

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function enforceOriginForCookieAuth(req, config) {
  const origin = req.get('origin');
  const requestedWith = req.get('x-requested-with');
  if (!origin) {
    // Non-browser API/test clients may omit Origin, require custom header when using cookie CSRF guard in browsers
    if (req.get('sec-fetch-site') === 'cross-site') {
      throw new AppError(403, 'CSRF_BLOCKED', 'Cross-site cookie refresh is blocked.');
    }
    return;
  }
  const allowed = config.frontendUrl
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const localDevAllowed = !config.isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  if (!allowed.includes(origin) && !localDevAllowed && !requestedWith) {
    throw new AppError(403, 'CSRF_ORIGIN_DENIED', 'Origin is not permitted for cookie authentication.');
  }
}

function createAuthRouter({ db, config, logger, requireAuth, authLimiter }) {
  const router = express.Router();
  const otpHook = createOtpHook(config);

  async function issueSessionTokens(conn, user, req, existingFamilyId = null) {
    const accessToken = createAccessToken(user, config);
    const { rawToken: refreshToken, tokenHash } = generateRefreshTokenPair(config);
    const familyId = existingFamilyId || crypto.randomUUID();
    const ip = String(req.ip || '').slice(0, 64);
    const ua = String(req.get('user-agent') || '').slice(0, 255);

    await conn.execute(
      `INSERT INTO refresh_tokens (user_id, token_hash, family_id, user_agent, ip_address, expires_at)
       VALUES (?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? DAY))`,
      [user.id, tokenHash, familyId, ua, ip, config.auth.refreshTokenExpiresDays]
    );

    return { accessToken, refreshToken };
  }

  // Simple Registration (Regular User ONLY: Name + Mobile)
  router.post(
    '/register',
    authLimiter,
    validateBody(schemas.register),
    asyncRoute(async (req, res) => {
      const { name, mobile: rawMobile, email } = req.validatedBody;
      const mobile = normalizeMobile(rawMobile);
      if (!mobile || mobile.length < 7 || mobile.length > 15) {
        throw new AppError(400, 'INVALID_MOBILE', 'Please enter a valid mobile number.');
      }

      const result = await db.withTransaction(async (conn) => {
        const [existing] = await conn.execute('SELECT id FROM users WHERE mobile = ? LIMIT 1', [mobile]);
        if (existing.length) {
          throw new AppError(
            409,
            'MOBILE_ALREADY_REGISTERED',
            'This mobile number is already registered. Please sign in instead.'
          );
        }

        const [roleRows] = await conn.execute("SELECT id FROM roles WHERE code = 'USER' LIMIT 1");
        if (!roleRows.length) {
          throw new AppError(500, 'ROLE_MISSING', 'Base USER role is not configured in database.');
        }

        const [ins] = await conn.execute(
          `INSERT INTO users (name, mobile, email, status, is_active, joined_carols, last_login_at)
           VALUES (?, ?, ?, 'ACTIVE', 1, 0, UTC_TIMESTAMP(3))`,
          [name, mobile, email || null]
        );
        const newUserId = ins.insertId;

        await conn.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [
          newUserId,
          roleRows[0].id
        ]);

        const userObj = {
          id: newUserId,
          name,
          mobile,
          email: email || null,
          role: 'user',
          roleCode: 'USER',
          status: 'ACTIVE',
          is_active: 1,
          joined_carols: 0,
          created_at: new Date(),
          last_login_at: new Date()
        };

        const tokens = await issueSessionTokens(conn, userObj, req);
        await recordAudit(
          conn,
          {
            actorId: newUserId,
            action: 'USER_REGISTERED',
            entityType: 'USER',
            entityId: newUserId,
            metadata: { role: 'USER' },
            req
          },
          logger
        );

        return { tokens, user: sanitizeUser(userObj) };
      });

      setRefreshTokenCookie(res, result.tokens.refreshToken, config);
      res.status(201).json({
        success: true,
        token: result.tokens.accessToken,
        user: result.user,
        otpMode: otpHook.provider
      });
    })
  );

  // Login (Regular users by mobile; Coordinators/Admin require passcode with lockout protection)
  router.post(
    '/login',
    authLimiter,
    validateBody(schemas.login),
    asyncRoute(async (req, res) => {
      const mobile = normalizeMobile(req.validatedBody.mobile);
      const passcode = String(req.validatedBody.passcode || '').trim();

      if (!mobile) {
        throw new AppError(400, 'MOBILE_REQUIRED', 'Please enter your mobile number.');
      }

      const found = await fetchUserByMobileWithRole(db, mobile);
      if (!found) {
        throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Mobile number not found. Please register first.');
      }

      if (!found.is_active || found.status !== 'ACTIVE') {
        logger?.security('Inactive user login rejected', { requestId: req.requestId, userId: found.id });
        throw new AppError(
          403,
          'ACCOUNT_INACTIVE',
          'Your account is currently deactivated. Contact the admin.'
        );
      }

      if (found.locked_until && new Date(found.locked_until).getTime() > Date.now()) {
        logger?.security('Locked account login blocked', { requestId: req.requestId, userId: found.id });
        throw new AppError(
          429,
          'ACCOUNT_LOCKED',
          'Too many failed passcode attempts. Please try again in a few minutes.'
        );
      }

      const isStaff = found.roleCode === 'COORDINATOR' || found.roleCode === 'ADMIN';
      if (isStaff) {
        if (!passcode) {
          return res.status(401).json({
            success: false,
            code: 'PASSCODE_REQUIRED',
            requiresPasscode: true,
            message: 'Passcode is required for this authorized account.'
          });
        }

        const valid = await verifyPasscode(passcode, found.password_hash);
        if (!valid) {
          const nextAttempts = Number(found.failed_login_attempts || 0) + 1;
          const lockNow = nextAttempts >= config.auth.maxFailedAttempts;
          await db.query(
            `UPDATE users
             SET failed_login_attempts = ?,
                 locked_until = CASE WHEN ? = 1 THEN DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MINUTE) ELSE locked_until END
             WHERE id = ?`,
            [nextAttempts, lockNow ? 1 : 0, config.auth.lockoutMinutes, found.id]
          );
          await recordAudit(
            db,
            {
              actorId: found.id,
              action: lockNow ? 'LOGIN_LOCKED' : 'LOGIN_FAILED',
              entityType: 'USER',
              entityId: found.id,
              metadata: { attempts: nextAttempts },
              req
            },
            logger
          );

          return res.status(401).json({
            success: false,
            code: lockNow ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS',
            requiresPasscode: true,
            message: lockNow
              ? `Too many failed attempts. Account locked for ${config.auth.lockoutMinutes} minutes.`
              : 'Incorrect passcode for this authorized account.'
          });
        }
      }

      const tokens = await db.withTransaction(async (conn) => {
        await conn.execute(
          `UPDATE users
           SET failed_login_attempts = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP(3)
           WHERE id = ?`,
          [found.id]
        );
        const pair = await issueSessionTokens(conn, found, req);
        await recordAudit(
          conn,
          {
            actorId: found.id,
            action: 'USER_LOGIN',
            entityType: 'USER',
            entityId: found.id,
            metadata: { role: found.roleCode },
            req
          },
          logger
        );
        return pair;
      });

      setRefreshTokenCookie(res, tokens.refreshToken, config);
      res.json({
        success: true,
        token: tokens.accessToken,
        user: sanitizeUser({ ...found, last_login_at: new Date() }),
        otpMode: otpHook.provider
      });
    })
  );

  // Refresh Token Rotation via HttpOnly cookie
  router.post(
    '/refresh',
    authLimiter,
    asyncRoute(async (req, res) => {
      enforceOriginForCookieAuth(req, config);
      const cookies = parseCookies(req.headers.cookie);
      const rawRefresh = cookies[REFRESH_COOKIE_NAME] || '';
      if (!rawRefresh || rawRefresh.length < 16) {
        clearRefreshTokenCookie(res, config);
        throw new AppError(401, 'REFRESH_TOKEN_MISSING', 'Refresh session missing. Please sign in again.');
      }

      const incomingHash = hashRefreshToken(rawRefresh, config);

      const sessionResult = await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT * FROM refresh_tokens WHERE token_hash = ? LIMIT 1 FOR UPDATE`,
          [incomingHash]
        );
        if (!rows.length) {
          throw new AppError(401, 'REFRESH_TOKEN_INVALID', 'Invalid refresh session.');
        }

        const record = rows[0];
        if (record.revoked_at) {
          return { reused: true, familyId: record.family_id, userId: record.user_id };
        }

        if (new Date(record.expires_at).getTime() <= Date.now()) {
          throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Session expired. Please sign in again.');
        }

        await conn.execute(`UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE id = ?`, [
          record.id
        ]);

        const user = await fetchUserByIdWithRole(
          { query: (s, p) => conn.execute(s, p).then((r) => r[0]) },
          record.user_id
        );
        if (!user || !user.is_active || user.status !== 'ACTIVE') {
          throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is deactivated.');
        }

        const pair = await issueSessionTokens(conn, user, req, record.family_id);
        return { reused: false, pair, user: sanitizeUser(user) };
      });

      if (sessionResult.reused) {
        await db.query(
          `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE family_id = ? AND revoked_at IS NULL`,
          [sessionResult.familyId]
        );
        logger?.security('Refresh token reuse detected — family revoked', {
          requestId: req.requestId,
          userId: sessionResult.userId,
          familyId: sessionResult.familyId
        });
        clearRefreshTokenCookie(res, config);
        throw new AppError(401, 'REFRESH_TOKEN_REVOKED', 'Session invalidated. Please sign in again.');
      }

      setRefreshTokenCookie(res, sessionResult.pair.refreshToken, config);
      res.json({
        success: true,
        token: sessionResult.pair.accessToken,
        user: sessionResult.user
      });
    })
  );

  // Secure Logout (revokes HttpOnly refresh cookie token)
  router.post(
    '/logout',
    asyncRoute(async (req, res) => {
      enforceOriginForCookieAuth(req, config);
      const cookies = parseCookies(req.headers.cookie);
      const rawToken = cookies[REFRESH_COOKIE_NAME] || '';

      if (rawToken) {
        const tokenHash = hashRefreshToken(rawToken, config);
        await db.query(
          `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ? AND revoked_at IS NULL`,
          [tokenHash]
        );
      } else if (req.user) {
        await db.query(
          `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL`,
          [req.user.id]
        );
      }

      if (req.user) {
        await recordAudit(
          db,
          {
            actorId: req.user.id,
            action: 'USER_LOGOUT',
            entityType: 'USER',
            entityId: req.user.id,
            req
          },
          logger
        );
      }

      clearRefreshTokenCookie(res, config);
      res.json({ success: true, message: 'Signed out cleanly.' });
    })
  );

  // Staff self-service passcode change
  router.post(
    '/change-passcode',
    authLimiter,
    requireAuth,
    validateBody(schemas.changePasscode),
    asyncRoute(async (req, res) => {
      if (req.user.role === 'user') {
        throw new AppError(400, 'PASSCODE_NOT_APPLICABLE', 'Regular members sign in via mobile number.');
      }
      const { currentPasscode, newPasscode } = req.validatedBody;
      const valid = await verifyPasscode(currentPasscode, req.user.password_hash);
      if (!valid) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Current passcode is incorrect.');
      }
      const nextHash = await hashPasscode(newPasscode);
      await db.withTransaction(async (conn) => {
        await conn.execute('UPDATE users SET password_hash = ? WHERE id = ?', [nextHash, req.user.id]);
        await conn.execute(
          'UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL',
          [req.user.id]
        );
        await recordAudit(
          conn,
          {
            actorId: req.user.id,
            action: 'PASSCODE_CHANGED',
            entityType: 'USER',
            entityId: req.user.id,
            req
          },
          logger
        );
      });
      clearRefreshTokenCookie(res, config);
      res.json({ success: true, message: 'Passcode updated. Please sign in again on all devices.' });
    })
  );

  // Fail-closed OTP verification endpoints (require configured SMS provider)
  router.post(
    '/otp/request',
    authLimiter,
    asyncRoute(async (req, res) => {
      const mobile = normalizeMobile(req.body && req.body.mobile);
      if (!mobile || mobile.length < 7 || mobile.length > 15) {
        throw new AppError(400, 'INVALID_MOBILE', 'Please enter a valid mobile number.');
      }
      const result = await otpHook.requestOtp(mobile);
      res.json({ success: true, ...result });
    })
  );

  router.post(
    '/otp/verify',
    authLimiter,
    asyncRoute(async (req, res) => {
      const mobile = normalizeMobile(req.body && req.body.mobile);
      const code = String((req.body && req.body.code) || '').trim();
      if (!mobile || !code) {
        throw new AppError(400, 'OTP_FIELDS_REQUIRED', 'Mobile number and verification code are required.');
      }
      const result = await otpHook.verifyOtp(mobile, code);
      res.json({ success: true, ...result });
    })
  );

  router.get('/me', requireAuth, (req, res) => {
    res.json({ success: true, user: sanitizeUser(req.user) });
  });

  return router;
}

module.exports = { createAuthRouter };
