const express = require('express');
const crypto = require('crypto');
const {
  createToken,
  verifyPasscode,
  sanitizeUser,
  normalizeMobile,
  createOtpHook
} = require('../auth');

function createAuthRouter({ getDb, persistDb, requireAuth }) {
  const router = express.Router();
  const otpHook = createOtpHook();

  // Simple Registration (Regular User ONLY: Name + Mobile)
  router.post('/register', (req, res) => {
    const db = getDb();
    const name = String((req.body && req.body.name) || '').trim().slice(0, 80);
    const mobile = normalizeMobile(req.body && req.body.mobile);

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!mobile || mobile.length < 7 || mobile.length > 15) {
      return res.status(400).json({ error: 'Please enter a valid mobile number.' });
    }

    const existing = db.users.find((u) => u.mobile === mobile);
    if (existing) {
      return res.status(409).json({
        error: 'This mobile number is already registered. Please sign in instead.'
      });
    }

    // Security: Always assign 'user' role on public registration
    const newUser = {
      id: `usr_${crypto.randomUUID().slice(0, 8)}`,
      name,
      mobile,
      role: 'user',
      passcodeHash: null,
      active: true,
      joinedCarols: false,
      created_at: new Date().toISOString()
    };

    db.users.push(newUser);
    persistDb();

    const token = createToken(newUser);
    res.status(201).json({
      token,
      user: sanitizeUser(newUser),
      otpMode: otpHook.provider
    });
  });

  // Login (Regular users by mobile; Coordinators/Admin require passcode)
  router.post('/login', (req, res) => {
    const db = getDb();
    const mobile = normalizeMobile(req.body && req.body.mobile);
    const passcode = String((req.body && req.body.passcode) || '').trim();

    if (!mobile) {
      return res.status(400).json({ error: 'Please enter your mobile number.' });
    }

    const user = db.users.find((u) => u.mobile === mobile);
    if (!user) {
      return res.status(404).json({
        error: 'Mobile number not found. Please register first.'
      });
    }

    if (!user.active) {
      return res.status(403).json({
        error: 'Your account is currently deactivated. Contact the admin.'
      });
    }

    if (user.role === 'coordinator' || user.role === 'admin') {
      if (!passcode) {
        return res.status(401).json({
          requiresPasscode: true,
          role: user.role,
          error: 'Coordinator/Admin passcode is required.'
        });
      }
      if (!verifyPasscode(passcode, user.passcodeHash)) {
        return res.status(401).json({
          requiresPasscode: true,
          error: 'Incorrect passcode for this authorized account.'
        });
      }
    }

    const token = createToken(user);
    res.json({
      token,
      user: sanitizeUser(user),
      otpMode: otpHook.provider
    });
  });

  // Future OTP hook endpoints
  router.post('/otp/request', async (req, res) => {
    const mobile = normalizeMobile(req.body && req.body.mobile);
    const result = await otpHook.requestOtp(mobile);
    res.json(result);
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: sanitizeUser(req.user) });
  });

  return router;
}

module.exports = { createAuthRouter };
