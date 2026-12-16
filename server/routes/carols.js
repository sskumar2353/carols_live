const express = require('express');
const crypto = require('crypto');
const {
  CURRENT_STATUSES,
  localDateOffset,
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

function createCarolsRouter({ getDb, persistDb, broadcastState, requireRoles }) {
  const router = express.Router();

  // Public dashboard state
  router.get('/state', (req, res) => {
    res.json(buildPublicSnapshot(req.user));
  });

  // Join Carols CTA action
  router.post('/join', (req, res) => {
    const db = getDb();
    if (req.user) {
      if (!req.user.joinedCarols) {
        req.user.joinedCarols = true;
        db.settings.participantCount = (db.settings.participantCount || 0) + 1;
        persistDb();
        broadcastState();
      }
    }
    const snapshot = buildPublicSnapshot(req.user);
    res.json({
      ok: true,
      currentLocation: snapshot.currentLocation,
      nextHouse: snapshot.todaySchedules.find((s) => s.status === 'Scheduled') || null,
      participantCount: snapshot.settings.activeParticipantCount,
      snapshot
    });
  });

  // Coordinator/Admin: Update Current House Location
  router.put('/current', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const body = req.body || {};
    const status = CURRENT_STATUSES.includes(body.status) ? body.status : 'AT HOUSE';
    const note = String(body.note || '').trim().slice(0, 280);
    const today = localDateOffset(0);

    let house = null;

    if (body.house_id) {
      house = db.houses.find((h) => h.id === body.house_id);
      if (!house) {
        return res.status(404).json({ error: 'Selected house not found.' });
      }
      if (body.address && String(body.address).trim()) {
        house.address = String(body.address).trim().slice(0, 260);
      }
      const nextLat = parseCoord(body.latitude, -90, 90);
      const nextLng = parseCoord(body.longitude, -180, 180);
      if (nextLat !== null && nextLng !== null) {
        house.latitude = nextLat;
        house.longitude = nextLng;
      }
    } else {
      const name = String(body.houseName || '').trim().slice(0, 120);
      const address = String(body.address || '').trim().slice(0, 260);
      if (!name) {
        return res.status(400).json({ error: 'Please select a house or enter a house name.' });
      }
      house = {
        id: `hs_${crypto.randomUUID().slice(0, 8)}`,
        name,
        hostName: String(body.hostName || name).trim().slice(0, 120),
        address: address || 'Address shared via live GPS',
        latitude: parseCoord(body.latitude, -90, 90) ?? db.currentLocation.latitude,
        longitude: parseCoord(body.longitude, -180, 180) ?? db.currentLocation.longitude,
        mapsUrl: sanitizeHttpUrl(body.mapsUrl),
        contact: String(body.contact || '').trim().slice(0, 40)
      };
      db.houses.push(house);

      // Add to today's schedule if not already present
      const todayItems = db.schedules.filter((s) => s.date === today);
      const maxSeq = todayItems.reduce((m, s) => Math.max(m, Number(s.sequence) || 0), 0);
      db.schedules.push({
        id: `sch_${crypto.randomUUID().slice(0, 8)}`,
        house_id: house.id,
        date: today,
        planned_time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
        sequence: maxSeq + 1,
        status: 'Current',
        completed_at: null
      });
    }

    // Update schedule items for today: previous 'Current' becomes 'Completed' if switching houses
    const prevHouseId = db.currentLocation.house_id;
    if (prevHouseId && prevHouseId !== house.id) {
      db.schedules.forEach((s) => {
        if (s.date === today && s.house_id === prevHouseId && s.status === 'Current') {
          s.status = 'Completed';
          s.completed_at = new Date().toISOString();
        }
      });
    }

    const matchingToday = db.schedules.find((s) => s.date === today && s.house_id === house.id);
    if (matchingToday) {
      matchingToday.status = status === 'COMPLETED FOR TODAY' ? 'Completed' : 'Current';
      if (status === 'COMPLETED FOR TODAY') {
        matchingToday.completed_at = new Date().toISOString();
      }
    }

    const finalLat = parseCoord(body.latitude, -90, 90) ?? house.latitude;
    const finalLng = parseCoord(body.longitude, -180, 180) ?? house.longitude;

    db.currentLocation = {
      id: 'cur_1',
      house_id: house.id,
      coordinator_id: req.user.id,
      latitude: finalLat,
      longitude: finalLng,
      status,
      note,
      updated_at: new Date().toISOString()
    };

    addActivityLog({
      userId: req.user.id,
      coordinatorName: req.user.name,
      action: `Updated current location (${status})`,
      houseId: house.id,
      houseName: house.name,
      locationLabel: house.address,
      status
    });

    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  // Coordinator/Admin: Mark current house as Completed
  router.post('/mark-completed', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const today = localDateOffset(0);
    const curHouse = db.houses.find((h) => h.id === db.currentLocation.house_id);

    if (!curHouse) {
      return res.status(400).json({ error: 'No active house selected.' });
    }

    db.schedules.forEach((s) => {
      if (s.date === today && s.house_id === curHouse.id) {
        s.status = 'Completed';
        s.completed_at = new Date().toISOString();
      }
    });

    db.currentLocation.coordinator_id = req.user.id;
    db.currentLocation.status = 'MOVING';
    db.currentLocation.note = `Completed at ${curHouse.name}. Preparing to move to next home.`;
    db.currentLocation.updated_at = new Date().toISOString();

    addActivityLog({
      userId: req.user.id,
      coordinatorName: req.user.name,
      action: 'Marked house as Completed',
      houseId: curHouse.id,
      houseName: curHouse.name,
      locationLabel: curHouse.address,
      status: 'Completed'
    });

    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  // Coordinator/Admin: Move to Next Scheduled House in one tap
  router.post('/move-next', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const today = localDateOffset(0);
    const status = CURRENT_STATUSES.includes(req.body && req.body.status)
      ? req.body.status
      : 'MOVING';

    const curHouseId = db.currentLocation.house_id;
    const prevHouse = db.houses.find((h) => h.id === curHouseId);

    // Mark current as completed
    db.schedules.forEach((s) => {
      if (s.date === today && s.house_id === curHouseId && s.status === 'Current') {
        s.status = 'Completed';
        s.completed_at = new Date().toISOString();
      }
    });

    const nextSchedule = db.schedules
      .filter((s) => s.date === today && s.status === 'Scheduled')
      .sort((a, b) => Number(a.sequence) - Number(b.sequence))[0];

    if (!nextSchedule) {
      db.currentLocation.status = 'COMPLETED FOR TODAY';
      db.currentLocation.coordinator_id = req.user.id;
      db.currentLocation.note = "All of today's scheduled homes are complete. Thank you for caroling!";
      db.currentLocation.updated_at = new Date().toISOString();

      addActivityLog({
        userId: req.user.id,
        coordinatorName: req.user.name,
        action: 'Completed all scheduled homes for today',
        houseId: prevHouse ? prevHouse.id : null,
        houseName: prevHouse ? prevHouse.name : 'Final Stop',
        locationLabel: prevHouse ? prevHouse.address : '',
        status: 'COMPLETED FOR TODAY'
      });

      persistDb();
      broadcastState();
      return res.json({ ok: true, completedDay: true, snapshot: buildPublicSnapshot(req.user) });
    }

    const nextHouse = db.houses.find((h) => h.id === nextSchedule.house_id);
    nextSchedule.status = 'Current';

    db.currentLocation = {
      id: 'cur_1',
      house_id: nextHouse.id,
      coordinator_id: req.user.id,
      latitude: nextHouse.latitude,
      longitude: nextHouse.longitude,
      status,
      note:
        status === 'MOVING'
          ? `Heading to ${nextHouse.name} now!`
          : `Arrived at ${nextHouse.name}!`,
      updated_at: new Date().toISOString()
    };

    if (prevHouse) {
      addActivityLog({
        userId: req.user.id,
        coordinatorName: req.user.name,
        action: 'Marked house as Completed',
        houseId: prevHouse.id,
        houseName: prevHouse.name,
        locationLabel: prevHouse.address,
        status: 'Completed'
      });
    }

    addActivityLog({
      userId: req.user.id,
      coordinatorName: req.user.name,
      action: `Moved group to ${nextHouse.name}`,
      houseId: nextHouse.id,
      houseName: nextHouse.name,
      locationLabel: nextHouse.address,
      status
    });

    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  return router;
}

module.exports = { createCarolsRouter };
