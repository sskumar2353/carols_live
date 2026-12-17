const express = require('express');
const { AppError } = require('../utils/errors');
const { validateBody, schemas, parsePositiveId } = require('../middleware/validate');
const { buildSnapshotForUser } = require('../services/snapshotService');
const { recordActivity, recordAudit } = require('../services/auditService');

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createEventsRouter({ db, config, logger, broadcastState, requireRoles }) {
  const router = express.Router();

  // ADMIN: List all carol events
  router.get(
    '/',
    requireRoles('coordinator', 'admin'),
    asyncRoute(async (_req, res) => {
      const rows = await db.query('SELECT * FROM carol_events ORDER BY event_date DESC, id DESC LIMIT 30');
      res.json({ success: true, events: rows });
    })
  );

  // ADMIN: Create a new Carol Event
  router.post(
    '/',
    requireRoles('admin'),
    validateBody(schemas.eventCreate),
    asyncRoute(async (req, res) => {
      const { name, description, area_label, event_date, start_time, timezone } = req.validatedBody;
      const eventId = await db.withTransaction(async (conn) => {
        const [ins] = await conn.execute(
          `INSERT INTO carol_events (name, description, area_label, event_date, start_time, timezone, status, created_by)
           VALUES (?, ?, ?, ?, ?, ?, 'UPCOMING', ?)`,
          [
            name,
            description || '',
            area_label || config.churchArea,
            event_date,
            start_time || '18:30:00',
            timezone || config.timezone,
            req.user.id
          ]
        );
        await conn.execute(
          `INSERT INTO current_location (event_id, live_status, note, updated_by)
           VALUES (?, 'STARTING SOON', 'Event created. Schedule houses to begin.', ?)`,
          [ins.insertId, req.user.id]
        );
        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'EVENT_CREATED',
          entityType: 'CAROL_EVENT',
          entityId: ins.insertId,
          metadata: { name, event_date },
          req
        }, logger);
        return ins.insertId;
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.status(201).json({ success: true, eventId, snapshot });
    })
  );

  // COORDINATOR & ADMIN: Pause Event
  router.post(
    '/:id/pause',
    requireRoles('coordinator', 'admin'),
    validateBody(schemas.eventReason),
    asyncRoute(async (req, res) => {
      const eventId = parsePositiveId(req.params.id, 'event ID');
      const { reason } = req.validatedBody;

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM carol_events WHERE id = ? FOR UPDATE', [eventId]);
        if (!rows.length) throw new AppError(404, 'EVENT_NOT_FOUND', 'Carol event not found.');
        if (rows[0].status === 'CANCELLED') {
          throw new AppError(409, 'EVENT_CANCELLED', 'Cancelled events cannot be paused.');
        }

        await conn.execute(
          `UPDATE carol_events
           SET status = 'PAUSED', pause_reason = ?, paused_by = ?, paused_at = UTC_TIMESTAMP(3)
           WHERE id = ?`,
          [reason, req.user.id, eventId]
        );

        await conn.execute(
          `UPDATE current_location
           SET live_status = 'BREAK', note = ?, updated_by = ?, updated_at = UTC_TIMESTAMP(3)
           WHERE event_id = ?`,
          [reason, req.user.id, eventId]
        );

        await recordActivity(conn, {
          eventId,
          userId: req.user.id,
          actorName: req.user.name,
          action: 'Carols temporarily paused',
          houseName: rows[0].name,
          locationLabel: reason,
          status: 'PAUSED'
        });

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'EVENT_PAUSED',
          entityType: 'CAROL_EVENT',
          entityId: eventId,
          metadata: { reason },
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // COORDINATOR & ADMIN: Resume Event
  router.post(
    '/:id/resume',
    requireRoles('coordinator', 'admin'),
    asyncRoute(async (req, res) => {
      const eventId = parsePositiveId(req.params.id, 'event ID');

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM carol_events WHERE id = ? FOR UPDATE', [eventId]);
        if (!rows.length) throw new AppError(404, 'EVENT_NOT_FOUND', 'Carol event not found.');
        if (rows[0].status === 'CANCELLED') {
          throw new AppError(409, 'EVENT_CANCELLED', 'Cancelled events cannot be resumed directly.');
        }

        const [curRows] = await conn.execute(
          `SELECT * FROM carol_schedules WHERE event_id = ? AND status = 'CURRENT' LIMIT 1 FOR UPDATE`,
          [eventId]
        );
        const nextStatus = curRows.length ? 'LIVE' : 'UPCOMING';
        const nextLiveStatus = curRows.length ? 'AT HOUSE' : 'STARTING SOON';

        await conn.execute(
          `UPDATE carol_events SET status = ?, pause_reason = NULL WHERE id = ?`,
          [nextStatus, eventId]
        );

        await conn.execute(
          `UPDATE current_location
           SET live_status = ?, note = 'Carols resumed! Join the group now.', updated_by = ?, updated_at = UTC_TIMESTAMP(3)
           WHERE event_id = ?`,
          [nextLiveStatus, req.user.id, eventId]
        );

        await recordActivity(conn, {
          eventId,
          userId: req.user.id,
          actorName: req.user.name,
          action: 'Carols resumed',
          houseName: rows[0].name,
          status: nextLiveStatus
        });

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'EVENT_RESUMED',
          entityType: 'CAROL_EVENT',
          entityId: eventId,
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // ADMIN ONLY: Cancel Event
  router.post(
    '/:id/cancel',
    requireRoles('admin'),
    validateBody(schemas.eventReason),
    asyncRoute(async (req, res) => {
      const eventId = parsePositiveId(req.params.id, 'event ID');
      const { reason } = req.validatedBody;

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM carol_events WHERE id = ? FOR UPDATE', [eventId]);
        if (!rows.length) throw new AppError(404, 'EVENT_NOT_FOUND', 'Carol event not found.');

        await conn.execute(
          `UPDATE carol_events
           SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = UTC_TIMESTAMP(3)
           WHERE id = ?`,
          [reason, req.user.id, eventId]
        );

        await conn.execute(
          `UPDATE carol_schedules SET status = 'SCHEDULED' WHERE event_id = ? AND status = 'CURRENT'`,
          [eventId]
        );

        await conn.execute(
          `UPDATE current_location
           SET schedule_id = NULL, live_status = 'COMPLETED FOR TODAY', note = ?, updated_by = ?, updated_at = UTC_TIMESTAMP(3)
           WHERE event_id = ?`,
          [`Event cancelled: ${reason}`, req.user.id, eventId]
        );

        await recordActivity(conn, {
          eventId,
          userId: req.user.id,
          actorName: req.user.name,
          action: 'Cancelled carol event',
          houseName: rows[0].name,
          locationLabel: reason,
          status: 'CANCELLED'
        });

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'EVENT_CANCELLED',
          entityType: 'CAROL_EVENT',
          entityId: eventId,
          metadata: { reason },
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // ADMIN ONLY: Transactional Reset Event (requires explicit RESET EVENT confirmation phrase)
  router.post(
    '/:id/reset',
    requireRoles('admin'),
    validateBody(schemas.eventReset),
    asyncRoute(async (req, res) => {
      const eventId = parsePositiveId(req.params.id, 'event ID');

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM carol_events WHERE id = ? FOR UPDATE', [eventId]);
        if (!rows.length) throw new AppError(404, 'EVENT_NOT_FOUND', 'Carol event not found.');

        await conn.execute(
          `UPDATE carol_events
           SET status = 'UPCOMING', pause_reason = NULL, paused_by = NULL, paused_at = NULL,
               cancel_reason = NULL, cancelled_by = NULL, cancelled_at = NULL,
               active_participant_count = 0
           WHERE id = ?`,
          [eventId]
        );

        await conn.execute(
          `UPDATE carol_schedules
           SET status = 'SCHEDULED', completed_at = NULL, completed_by = NULL,
               skip_reason = NULL, skipped_by = NULL, skipped_at = NULL,
               reschedule_reason = NULL, rescheduled_by = NULL, rescheduled_at = NULL
           WHERE event_id = ?`,
          [eventId]
        );

        await conn.execute(
          `INSERT INTO current_location (event_id, schedule_id, house_id, latitude, longitude, live_status, note, updated_by, updated_at)
           VALUES (?, NULL, NULL, NULL, NULL, 'STARTING SOON', 'Event reset by Admin. Ready for fresh carol start.', ?, UTC_TIMESTAMP(3))
           ON DUPLICATE KEY UPDATE
             schedule_id = NULL, house_id = NULL, latitude = NULL, longitude = NULL,
             live_status = 'STARTING SOON',
             note = 'Event reset by Admin. Ready for fresh carol start.',
             updated_by = VALUES(updated_by),
             updated_at = UTC_TIMESTAMP(3)`,
          [eventId, req.user.id]
        );

        await recordActivity(conn, {
          eventId,
          userId: req.user.id,
          actorName: req.user.name,
          action: 'Reset carol event progress',
          houseName: rows[0].name,
          status: 'STARTING SOON'
        });

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'EVENT_RESET',
          entityType: 'CAROL_EVENT',
          entityId: eventId,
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

module.exports = { createEventsRouter };
