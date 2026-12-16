const express = require('express');
const crypto = require('crypto');
const { hashPasscode, sanitizeUser, normalizeMobile } = require('../auth');
const {
  MAX_COORDINATORS,
  SCHEDULE_STATUSES,
  buildPublicSnapshot,
  addActivityLog
} = require('../db');

function parseCoord(val, min, max) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 1e6) / 1e6;
}

function sanitizeHttpUrl(val) {
  const raw = String(val || '').trim().slice(0, 500);
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function createAdminRouter({ getDb, persistDb, broadcastState, requireRoles }) {
  const router = express.Router();

  // Admin: List & search users + coordinators
  router.get('/users', requireRoles('admin'), (req, res) => {
    const db = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const list = db.users
      .filter((u) => {
        if (!q) return true;
        return u.name.toLowerCase().includes(q) || u.mobile.includes(q) || u.role.includes(q);
      })
      .map(sanitizeUser);
    res.json({
      users: list,
      activeCoordinatorCount: db.users.filter((u) => u.role === 'coordinator' && u.active).length,
      maxCoordinators: MAX_COORDINATORS
    });
  });

  // Admin: Add new authorized coordinator (enforces EXACTLY 5 max active coordinators)
  router.post('/coordinators', requireRoles('admin'), (req, res) => {
    const db = getDb();
    const name = String((req.body && req.body.name) || '').trim().slice(0, 80);
    const mobile = normalizeMobile(req.body && req.body.mobile);
    const passcode = String((req.body && req.body.passcode) || '').trim();

    if (!name || !mobile || !passcode || passcode.length < 4) {
      return res.status(400).json({
        error: 'Name, valid mobile, and passcode (at least 4 characters) are required.'
      });
    }

    const activeCoords = db.users.filter((u) => u.role === 'coordinator' && u.active);
    if (activeCoords.length >= MAX_COORDINATORS) {
      return res.status(400).json({
        error: `Maximum of ${MAX_COORDINATORS} active coordinators reached. Demote or deactivate one first.`
      });
    }

    const existing = db.users.find((u) => u.mobile === mobile);
    if (existing) {
      if (existing.role === 'admin') {
        return res.status(400).json({ error: 'Cannot reassign the Super Admin account.' });
      }
      existing.name = name;
      existing.role = 'coordinator';
      existing.passcodeHash = hashPasscode(passcode);
      existing.active = true;
      persistDb();
      broadcastState();
      return res.json({ ok: true, user: sanitizeUser(existing) });
    }

    const coord = {
      id: `usr_coord_${crypto.randomUUID().slice(0, 6)}`,
      name,
      mobile,
      role: 'coordinator',
      passcodeHash: hashPasscode(passcode),
      active: true,
      joinedCarols: true,
      created_at: new Date().toISOString()
    };

    db.users.push(coord);
    persistDb();
    broadcastState();
    res.status(201).json({ ok: true, user: sanitizeUser(coord) });
  });

  // Admin: Activate/Deactivate user or promote/demote role
  router.patch('/users/:id', requireRoles('admin'), (req, res) => {
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (target.role === 'admin') {
      return res.status(400).json({ error: 'Super Admin cannot be deactivated or demoted here.' });
    }

    const body = req.body || {};
    const nextRole = body.role !== undefined ? body.role : target.role;
    const nextActive = body.active !== undefined ? Boolean(body.active) : target.active;

    if (nextRole !== 'user' && nextRole !== 'coordinator') {
      return res.status(400).json({ error: 'Invalid role assignment.' });
    }

    // Enforce max 5 active coordinators
    const willBeActiveCoord = nextRole === 'coordinator' && nextActive;
    const isAlreadyActiveCoord = target.role === 'coordinator' && target.active;
    if (willBeActiveCoord && !isAlreadyActiveCoord) {
      const currentCount = db.users.filter((u) => u.role === 'coordinator' && u.active).length;
      if (currentCount >= MAX_COORDINATORS) {
        return res.status(400).json({
          error: `Only ${MAX_COORDINATORS} active coordinators are allowed.`
        });
      }
    }

    if (willBeActiveCoord && !target.passcodeHash && !body.passcode) {
      return res.status(400).json({
        error: 'Please provide a passcode when assigning coordinator access.'
      });
    }

    target.role = nextRole;
    target.active = nextActive;
    if (body.passcode && String(body.passcode).trim().length >= 4) {
      target.passcodeHash = hashPasscode(String(body.passcode).trim());
    }

    persistDb();
    broadcastState();
    res.json({ ok: true, user: sanitizeUser(target) });
  });

  // Admin: Houses CRUD
  router.post('/houses', requireRoles('admin'), (req, res) => {
    const db = getDb();
    const body = req.body || {};
    const name = String(body.name || '').trim().slice(0, 120);
    const address = String(body.address || '').trim().slice(0, 260);
    if (!name || !address) {
      return res.status(400).json({ error: 'House name and address are required.' });
    }

    const house = {
      id: `hs_${crypto.randomUUID().slice(0, 8)}`,
      name,
      hostName: String(body.hostName || name).trim().slice(0, 120),
      address,
      latitude: parseCoord(body.latitude, -90, 90) ?? 17.4892,
      longitude: parseCoord(body.longitude, -180, 180) ?? 78.3929,
      mapsUrl: sanitizeHttpUrl(body.mapsUrl),
      contact: String(body.contact || '').trim().slice(0, 40)
    };

    db.houses.push(house);
    persistDb();
    broadcastState();
    res.status(201).json({ ok: true, house, snapshot: buildPublicSnapshot(req.user) });
  });

  router.put('/houses/:id', requireRoles('admin'), (req, res) => {
    const db = getDb();
    const house = db.houses.find((h) => h.id === req.params.id);
    if (!house) {
      return res.status(404).json({ error: 'House not found.' });
    }

    const body = req.body || {};
    if (body.name) house.name = String(body.name).trim().slice(0, 120);
    if (body.hostName !== undefined) house.hostName = String(body.hostName).trim().slice(0, 120);
    if (body.address) house.address = String(body.address).trim().slice(0, 260);
    if (body.contact !== undefined) house.contact = String(body.contact).trim().slice(0, 40);
    const lat = parseCoord(body.latitude, -90, 90);
    const lng = parseCoord(body.longitude, -180, 180);
    if (lat !== null && lng !== null) {
      house.latitude = lat;
      house.longitude = lng;
    }

    persistDb();
    broadcastState();
    res.json({ ok: true, house, snapshot: buildPublicSnapshot(req.user) });
  });

  router.delete('/houses/:id', requireRoles('admin'), (req, res) => {
    const db = getDb();
    if (db.currentLocation.house_id === req.params.id) {
      return res.status(400).json({ error: 'Cannot delete the currently active house.' });
    }
    const before = db.houses.length;
    db.houses = db.houses.filter((h) => h.id !== req.params.id);
    if (db.houses.length === before) {
      return res.status(404).json({ error: 'House not found.' });
    }
    db.schedules = db.schedules.filter((s) => s.house_id !== req.params.id);
    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  // Schedule CRUD (Coordinator + Admin can add/edit; Admin can delete/reorder)
  router.post('/schedules', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const body = req.body || {};
    const house = db.houses.find((h) => h.id === body.house_id);
    if (!house) {
      return res.status(400).json({ error: 'Please select a valid house.' });
    }
    const date = String(body.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Valid YYYY-MM-DD date is required.' });
    }

    const dayItems = db.schedules.filter((s) => s.date === date);
    const maxSeq = dayItems.reduce((m, s) => Math.max(m, Number(s.sequence) || 0), 0);

    const item = {
      id: `sch_${crypto.randomUUID().slice(0, 8)}`,
      house_id: house.id,
      date,
      planned_time: String(body.planned_time || '7:30 PM').trim().slice(0, 40),
      sequence: Number(body.sequence) || maxSeq + 1,
      status: SCHEDULE_STATUSES.includes(body.status) ? body.status : 'Scheduled',
      completed_at: body.status === 'Completed' ? new Date().toISOString() : null
    };

    db.schedules.push(item);
    addActivityLog({
      userId: req.user.id,
      coordinatorName: req.user.name,
      action: `Scheduled ${house.name} for ${date}`,
      houseId: house.id,
      houseName: house.name,
      locationLabel: house.address,
      status: item.status
    });

    persistDb();
    broadcastState();
    res.status(201).json({ ok: true, schedule: item, snapshot: buildPublicSnapshot(req.user) });
  });

  router.put('/schedules/:id', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const item = db.schedules.find((s) => s.id === req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Schedule entry not found.' });
    }
    const body = req.body || {};
    if (body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) item.date = body.date;
    if (body.planned_time) item.planned_time = String(body.planned_time).trim().slice(0, 40);
    if (body.sequence !== undefined && Number.isFinite(Number(body.sequence))) {
      item.sequence = Number(body.sequence);
    }
    if (body.status && SCHEDULE_STATUSES.includes(body.status)) {
      item.status = body.status;
      item.completed_at = body.status === 'Completed' ? new Date().toISOString() : null;
    }

    persistDb();
    broadcastState();
    res.json({ ok: true, schedule: item, snapshot: buildPublicSnapshot(req.user) });
  });

  router.post('/schedules/reorder', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const orderedIds = Array.isArray(req.body && req.body.orderedIds) ? req.body.orderedIds : [];
    orderedIds.forEach((id, index) => {
      const found = db.schedules.find((s) => s.id === id);
      if (found) found.sequence = index + 1;
    });
    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  router.delete('/schedules/:id', requireRoles('admin'), (req, res) => {
    const db = getDb();
    const before = db.schedules.length;
    db.schedules = db.schedules.filter((s) => s.id !== req.params.id);
    if (db.schedules.length === before) {
      return res.status(404).json({ error: 'Schedule entry not found.' });
    }
    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  // Admin: App settings
  router.put('/settings', requireRoles('admin'), (req, res) => {
    const db = getDb();
    const body = req.body || {};
    if (body.churchName) db.settings.churchName = String(body.churchName).trim().slice(0, 80);
    if (body.groupName) db.settings.groupName = String(body.groupName).trim().slice(0, 80);
    if (body.participantCount !== undefined && Number.isFinite(Number(body.participantCount))) {
      db.settings.participantCount = Math.max(0, Number(body.participantCount));
    }
    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  return router;
}

module.exports = { createAdminRouter };
