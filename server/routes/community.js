const express = require('express');
const { AppError } = require('../utils/errors');
const { validateBody, schemas, parsePositiveId } = require('../middleware/validate');
const { buildSnapshotForUser, getActiveEventRow } = require('../services/snapshotService');
const { recordActivity, recordAudit } = require('../services/auditService');

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function normalizePickupTargetStatus(raw) {
  if (raw === 'handled') return 'COMPLETED';
  if (raw === 'pending') return 'REQUESTED';
  return raw;
}

function createCommunityRouter({ db, config, logger, broadcastState, requireAuth, requireRoles, writeLimiter }) {
  const router = express.Router();

  // Global Community Feed: Create public post (No 1-on-1 chat)
  router.post(
    '/posts',
    writeLimiter,
    requireAuth,
    validateBody(schemas.postCreate),
    asyncRoute(async (req, res) => {
      const { message, latitude, longitude, is_pickup_tag } = req.validatedBody;
      const hasLocation = latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined;

      const postId = await db.withTransaction(async (conn) => {
        const activeEvent = await getActiveEventRow(db);
        const [ins] = await conn.execute(
          `INSERT INTO community_posts (event_id, user_id, message, latitude, longitude, has_location, is_pickup_tag, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
          [
            activeEvent?.id || null,
            req.user.id,
            message,
            hasLocation ? latitude : null,
            hasLocation ? longitude : null,
            hasLocation ? 1 : 0,
            is_pickup_tag ? 1 : 0
          ]
        );
        return ins.insertId;
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.status(201).json({ success: true, postId, snapshot });
    })
  );

  // Report inappropriate post
  router.post(
    '/posts/:id/report',
    writeLimiter,
    requireAuth,
    validateBody(schemas.postReport),
    asyncRoute(async (req, res) => {
      const postId = parsePositiveId(req.params.id, 'post ID');
      const { reason } = req.validatedBody;

      await db.withTransaction(async (conn) => {
        const [posts] = await conn.execute(
          "SELECT id FROM community_posts WHERE id = ? AND deleted_at IS NULL AND status = 'ACTIVE' LIMIT 1",
          [postId]
        );
        if (!posts.length) {
          throw new AppError(404, 'POST_NOT_FOUND', 'Post not found.');
        }

        try {
          await conn.execute(
            `INSERT INTO community_post_reports (post_id, reported_by, reason, status)
             VALUES (?, ?, ?, 'OPEN')`,
            [postId, req.user.id, reason]
          );
        } catch (err) {
          if (err && err.code === 'ER_DUP_ENTRY') {
            throw new AppError(409, 'ALREADY_REPORTED', 'You have already reported this post.');
          }
          throw err;
        }

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'POST_REPORTED',
          entityType: 'COMMUNITY_POST',
          entityId: postId,
          metadata: { reason },
          req
        }, logger);
      });

      res.status(201).json({ success: true, message: 'Report submitted for coordinator/admin review.' });
    })
  );

  // Delete post: Owner OR Coordinator/Admin (soft delete)
  router.delete(
    '/posts/:id',
    requireAuth,
    asyncRoute(async (req, res) => {
      const postId = parsePositiveId(req.params.id, 'post ID');

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          'SELECT * FROM community_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
          [postId]
        );
        if (!rows.length) {
          throw new AppError(404, 'POST_NOT_FOUND', 'Post not found.');
        }
        const post = rows[0];
        const isOwner = Number(post.user_id) === Number(req.user.id);
        const isModerator = req.user.role === 'coordinator' || req.user.role === 'admin';
        if (!isOwner && !isModerator) {
          throw new AppError(403, 'FORBIDDEN', 'You can only delete your own posts.');
        }

        await conn.execute(
          `UPDATE community_posts
           SET status = 'DELETED', moderated_by = ?, moderated_at = UTC_TIMESTAMP(3), deleted_at = UTC_TIMESTAMP(3)
           WHERE id = ?`,
          [req.user.id, postId]
        );

        await recordAudit(conn, {
          actorId: req.user.id,
          action: isOwner ? 'POST_DELETED_BY_OWNER' : 'POST_MODERATED_DELETE',
          entityType: 'COMMUNITY_POST',
          entityId: postId,
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // Pickup Request: Submit explicit opt-in pickup request (with duplicate/idempotency protection)
  router.post(
    '/pickups',
    writeLimiter,
    requireAuth,
    validateBody(schemas.pickupCreate),
    asyncRoute(async (req, res) => {
      const { message, people_count, latitude, longitude, alsoPostToFeed } = req.validatedBody;
      const hasLocation = latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined;
      const idempotencyKey = String(req.get('x-idempotency-key') || '').trim().slice(0, 128);

      const outcome = await db.withTransaction(async (conn) => {
        if (idempotencyKey) {
          const [dup] = await conn.execute(
            `SELECT response_json FROM idempotency_keys
             WHERE actor_id = ? AND endpoint = 'POST:/api/pickups' AND idempotency_key = ? AND expires_at > UTC_TIMESTAMP(3)
             LIMIT 1`,
            [req.user.id, idempotencyKey]
          );
          if (dup.length) {
            const parsed = typeof dup[0].response_json === 'string'
              ? JSON.parse(dup[0].response_json)
              : dup[0].response_json;
            return { pickupId: parsed.pickupId, replayed: true };
          }
        }

        const activeEvent = await getActiveEventRow(db);
        const [ins] = await conn.execute(
          `INSERT INTO pickup_requests (event_id, requested_by, people_count, message, latitude, longitude, has_location, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'REQUESTED')`,
          [
            activeEvent?.id || null,
            req.user.id,
            people_count,
            message,
            hasLocation ? latitude : null,
            hasLocation ? longitude : null,
            hasLocation ? 1 : 0
          ]
        );

        if (alsoPostToFeed) {
          await conn.execute(
            `INSERT INTO community_posts (event_id, user_id, message, has_location, is_pickup_tag, status)
             VALUES (?, ?, ?, 0, 1, 'ACTIVE')`,
            [
              activeEvent?.id || null,
              req.user.id,
              `Need pickup (${people_count} ${people_count === 1 ? 'person' : 'people'}): ${message}`
            ]
          );
        }

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'PICKUP_REQUESTED',
          entityType: 'PICKUP_REQUEST',
          entityId: ins.insertId,
          metadata: { people_count, hasLocation },
          req
        }, logger);

        if (idempotencyKey) {
          await conn.execute(
            `INSERT INTO idempotency_keys (actor_id, endpoint, idempotency_key, response_status, response_json, expires_at)
             VALUES (?, 'POST:/api/pickups', ?, 201, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 10 MINUTE))`,
            [req.user.id, idempotencyKey, JSON.stringify({ pickupId: ins.insertId })]
          );
        }

        return { pickupId: ins.insertId, replayed: false };
      });

      if (!outcome.replayed) {
        await broadcastState();
      }
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.status(outcome.replayed ? 200 : 201).json({ success: true, pickupId: outcome.pickupId, snapshot });
    })
  );

  // Pickup Request lifecycle update
  router.patch(
    '/pickups/:id',
    requireAuth,
    validateBody(schemas.pickupStatusUpdate),
    asyncRoute(async (req, res) => {
      const pickupId = parsePositiveId(req.params.id, 'pickup request ID');
      const nextStatus = normalizePickupTargetStatus(req.validatedBody.status);

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM pickup_requests WHERE id = ? LIMIT 1 FOR UPDATE', [
          pickupId
        ]);
        if (!rows.length) {
          throw new AppError(404, 'PICKUP_NOT_FOUND', 'Pickup request not found.');
        }
        const pickup = rows[0];
        const isStaff = req.user.role === 'coordinator' || req.user.role === 'admin';
        const isRequester = Number(pickup.requested_by) === Number(req.user.id);

        if (!isStaff && !isRequester) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Only coordinators, admin, or the requester can update this pickup request.'
          );
        }

        if (!isStaff && isRequester && !['CANCELLED', 'REQUESTED'].includes(nextStatus)) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Members can only cancel or reopen their own pickup request.'
          );
        }

        const isCompletedOrCancelled = nextStatus === 'COMPLETED' || nextStatus === 'CANCELLED';
        await conn.execute(
          `UPDATE pickup_requests
           SET status = ?,
               handled_by = CASE WHEN ? IN ('ACCEPTED', 'IN_PROGRESS', 'COMPLETED') THEN ? ELSE NULL END,
               handled_at = CASE WHEN ? = 1 THEN UTC_TIMESTAMP(3) ELSE handled_at END
           WHERE id = ?`,
          [nextStatus, nextStatus, req.user.id, isCompletedOrCancelled ? 1 : 0, pickupId]
        );

        await recordActivity(conn, {
          eventId: pickup.event_id,
          userId: req.user.id,
          actorName: req.user.name,
          action: `Updated pickup request to ${nextStatus}`,
          houseName: 'Pickup Coordination',
          locationLabel: pickup.message.slice(0, 60),
          status: nextStatus
        });

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'PICKUP_STATUS_UPDATED',
          entityType: 'PICKUP_REQUEST',
          entityId: pickupId,
          metadata: { from: pickup.status, to: nextStatus },
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // Announcements: Coordinators & Admin ONLY
  router.post(
    '/announcements',
    requireRoles('coordinator', 'admin'),
    validateBody(schemas.announcementCreate),
    asyncRoute(async (req, res) => {
      const { title, message, priority, status, is_pinned, expires_at } = req.validatedBody;
      const expiresMysql = expires_at ? new Date(expires_at).toISOString().slice(0, 23).replace('T', ' ') : null;

      const annId = await db.withTransaction(async (conn) => {
        const activeEvent = await getActiveEventRow(db);
        const [ins] = await conn.execute(
          `INSERT INTO announcements (event_id, title, message, priority, status, is_pinned, created_by, published_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'PUBLISHED' THEN UTC_TIMESTAMP(3) ELSE NULL END, ?)`,
          [
            activeEvent?.id || null,
            title || null,
            message,
            priority,
            status,
            is_pinned ? 1 : 0,
            req.user.id,
            status,
            expiresMysql
          ]
        );

        if (status === 'PUBLISHED') {
          await recordActivity(conn, {
            eventId: activeEvent?.id || null,
            userId: req.user.id,
            actorName: req.user.name,
            action: is_pinned ? 'Posted pinned announcement' : 'Posted announcement',
            houseName: title || 'Announcement',
            locationLabel: message.slice(0, 65),
            status: 'PUBLISHED'
          });
        }

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'ANNOUNCEMENT_PUBLISHED',
          entityType: 'ANNOUNCEMENT',
          entityId: ins.insertId,
          metadata: { priority, status, is_pinned },
          req
        }, logger);

        return ins.insertId;
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.status(201).json({ success: true, announcementId: annId, snapshot });
    })
  );

  router.patch(
    '/announcements/:id',
    requireRoles('coordinator', 'admin'),
    validateBody(schemas.announcementUpdate),
    asyncRoute(async (req, res) => {
      const annId = parsePositiveId(req.params.id, 'announcement ID');
      const v = req.validatedBody;

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          'SELECT * FROM announcements WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
          [annId]
        );
        if (!rows.length) {
          throw new AppError(404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.');
        }

        const current = rows[0];
        const nextTitle = v.title !== undefined ? v.title || null : current.title;
        const nextMessage = v.message !== undefined ? v.message : current.message;
        const nextPriority = v.priority || current.priority;
        const nextStatus = v.status || current.status;
        const nextPinned = v.is_pinned !== undefined ? (v.is_pinned ? 1 : 0) : current.is_pinned;

        await conn.execute(
          `UPDATE announcements
           SET title = ?, message = ?, priority = ?, status = ?, is_pinned = ?,
               published_at = COALESCE(published_at, CASE WHEN ? = 'PUBLISHED' THEN UTC_TIMESTAMP(3) ELSE NULL END)
           WHERE id = ?`,
          [nextTitle, nextMessage, nextPriority, nextStatus, nextPinned, nextStatus, annId]
        );

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'ANNOUNCEMENT_UPDATED',
          entityType: 'ANNOUNCEMENT',
          entityId: annId,
          metadata: { nextStatus, nextPinned },
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  router.delete(
    '/announcements/:id',
    requireRoles('coordinator', 'admin'),
    asyncRoute(async (req, res) => {
      const annId = parsePositiveId(req.params.id, 'announcement ID');

      await db.withTransaction(async (conn) => {
        const [resUpd] = await conn.execute(
          `UPDATE announcements SET deleted_at = UTC_TIMESTAMP(3), status = 'ARCHIVED'
           WHERE id = ? AND deleted_at IS NULL`,
          [annId]
        );
        if (resUpd.affectedRows === 0) {
          throw new AppError(404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.');
        }
        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'ANNOUNCEMENT_DELETED',
          entityType: 'ANNOUNCEMENT',
          entityId: annId,
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  return router;
}

module.exports = { createCommunityRouter };
