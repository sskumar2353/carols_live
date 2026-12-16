const express = require('express');
const crypto = require('crypto');
const { buildPublicSnapshot, addActivityLog } = require('../db');

function parseCoord(val, min, max) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 1e6) / 1e6;
}

function createCommunityRouter({ getDb, persistDb, broadcastState, requireAuth, requireRoles }) {
  const router = express.Router();

  // Global Community Feed: Create public post (No 1-on-1 chat)
  router.post('/posts', requireAuth, (req, res) => {
    const db = getDb();
    const message = String((req.body && req.body.message) || '').trim().slice(0, 400);
    if (!message) {
      return res.status(400).json({ error: 'Please write a message to post.' });
    }

    const lat = parseCoord(req.body && req.body.latitude, -90, 90);
    const lng = parseCoord(req.body && req.body.longitude, -180, 180);
    const hasLocation = lat !== null && lng !== null;

    const post = {
      id: `pst_${crypto.randomUUID().slice(0, 8)}`,
      user_id: req.user.id,
      message,
      latitude: lat,
      longitude: lng,
      has_location: hasLocation,
      is_pickup_tag: Boolean(req.body && req.body.is_pickup_tag),
      created_at: new Date().toISOString()
    };

    db.posts.unshift(post);
    persistDb();
    broadcastState();
    res.status(201).json({ ok: true, post, snapshot: buildPublicSnapshot(req.user) });
  });

  // Delete post: Owner OR Coordinator/Admin
  router.delete('/posts/:id', requireAuth, (req, res) => {
    const db = getDb();
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const isOwner = post.user_id === req.user.id;
    const isModerator = req.user.role === 'coordinator' || req.user.role === 'admin';
    if (!isOwner && !isModerator) {
      return res.status(403).json({ error: 'You can only delete your own posts.' });
    }

    db.posts = db.posts.filter((p) => p.id !== req.params.id);
    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  // Pickup Request: Submit explicit opt-in pickup request
  router.post('/pickups', requireAuth, (req, res) => {
    const db = getDb();
    const message = String((req.body && req.body.message) || '').trim().slice(0, 300);
    const peopleCount = Math.max(1, Math.min(20, Number(req.body && req.body.people_count) || 1));
    const lat = parseCoord(req.body && req.body.latitude, -90, 90);
    const lng = parseCoord(req.body && req.body.longitude, -180, 180);
    const hasLocation = lat !== null && lng !== null;
    const alsoPostToFeed = req.body && req.body.alsoPostToFeed !== false;

    if (!message) {
      return res.status(400).json({ error: 'Please describe your pickup location or message.' });
    }

    const pickup = {
      id: `pck_${crypto.randomUUID().slice(0, 8)}`,
      user_id: req.user.id,
      message,
      latitude: lat,
      longitude: lng,
      has_location: hasLocation,
      people_count: peopleCount,
      status: 'pending',
      handled_by: null,
      created_at: new Date().toISOString()
    };

    db.pickupRequests.unshift(pickup);

    if (alsoPostToFeed) {
      db.posts.unshift({
        id: `pst_${crypto.randomUUID().slice(0, 8)}`,
        user_id: req.user.id,
        message: `Need pickup (${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}): ${message}`,
        latitude: lat,
        longitude: lng,
        has_location: hasLocation,
        is_pickup_tag: true,
        created_at: new Date().toISOString()
      });
    }

    persistDb();
    broadcastState();
    res.status(201).json({ ok: true, pickup, snapshot: buildPublicSnapshot(req.user) });
  });

  // Pickup Request status update (Handled / Reopen)
  router.patch('/pickups/:id', requireAuth, (req, res) => {
    const db = getDb();
    const pickup = db.pickupRequests.find((r) => r.id === req.params.id);
    if (!pickup) {
      return res.status(404).json({ error: 'Pickup request not found.' });
    }

    const isModerator = req.user.role === 'coordinator' || req.user.role === 'admin';
    const isRequester = pickup.user_id === req.user.id;
    if (!isModerator && !isRequester) {
      return res.status(403).json({ error: 'Only coordinators, admin, or the requester can update this.' });
    }

    const nextStatus = req.body && req.body.status === 'pending' ? 'pending' : 'handled';
    pickup.status = nextStatus;
    pickup.handled_by = nextStatus === 'handled' ? req.user.id : null;

    if (isModerator) {
      addActivityLog({
        userId: req.user.id,
        coordinatorName: req.user.name,
        action: `Marked pickup request as ${nextStatus}`,
        houseId: null,
        houseName: 'Pickup Coordination',
        locationLabel: pickup.message.slice(0, 60),
        status: nextStatus
      });
    }

    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  // Announcements: Coordinators & Admin ONLY
  router.post('/announcements', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const message = String((req.body && req.body.message) || '').trim().slice(0, 400);
    if (!message) {
      return res.status(400).json({ error: 'Announcement message cannot be empty.' });
    }

    const announcement = {
      id: `ann_${crypto.randomUUID().slice(0, 8)}`,
      created_by: req.user.id,
      message,
      is_pinned: Boolean(req.body && req.body.is_pinned),
      created_at: new Date().toISOString()
    };

    db.announcements.unshift(announcement);

    addActivityLog({
      userId: req.user.id,
      coordinatorName: req.user.name,
      action: announcement.is_pinned ? 'Posted pinned announcement' : 'Posted announcement',
      houseId: null,
      houseName: 'Announcement',
      locationLabel: message.slice(0, 65),
      status: 'Published'
    });

    persistDb();
    broadcastState();
    res.status(201).json({ ok: true, announcement, snapshot: buildPublicSnapshot(req.user) });
  });

  router.patch('/announcements/:id', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const ann = db.announcements.find((a) => a.id === req.params.id);
    if (!ann) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    if (req.body && req.body.message !== undefined) {
      const msg = String(req.body.message).trim().slice(0, 400);
      if (msg) ann.message = msg;
    }
    if (req.body && req.body.is_pinned !== undefined) {
      ann.is_pinned = Boolean(req.body.is_pinned);
    }

    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  router.delete('/announcements/:id', requireRoles('coordinator', 'admin'), (req, res) => {
    const db = getDb();
    const before = db.announcements.length;
    db.announcements = db.announcements.filter((a) => a.id !== req.params.id);
    if (db.announcements.length === before) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }
    persistDb();
    broadcastState();
    res.json({ ok: true, snapshot: buildPublicSnapshot(req.user) });
  });

  return router;
}

module.exports = { createCommunityRouter };
