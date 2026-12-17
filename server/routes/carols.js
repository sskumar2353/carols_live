const express = require('express');
const { AppError } = require('../utils/errors');
const { validateBody, schemas, parsePositiveId } = require('../middleware/validate');
const {
  buildPublicSnapshot,
  buildCoordinatorSnapshot,
  buildAdminSnapshot,
  buildSnapshotForUser
} = require('../services/snapshotService');
const { recordActivity, recordAudit } = require('../services/auditService');
const { parsePlannedTimeToMysqlTime } = require('../utils/time');

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createCarolsRouter({ db, config, logger, carolsService, broadcastState, requireRoles }) {
  const router = express.Router();

  // Role-aware snapshot endpoint
  router.get(
    '/state',
    asyncRoute(async (req, res) => {
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json(snapshot);
    })
  );

  // Explicit Public, Coordinator, and Admin snapshots
  router.get(
    '/public-snapshot',
    asyncRoute(async (_req, res) => {
      const snapshot = await buildPublicSnapshot(db, null, config);
      res.json(snapshot);
    })
  );

  router.get(
    '/coordinator-snapshot',
    requireRoles('coordinator', 'admin'),
    asyncRoute(async (req, res) => {
      const snapshot = await buildCoordinatorSnapshot(db, req.user, config);
      res.json(snapshot);
    })
  );

  router.get(
    '/admin-snapshot',
    requireRoles('admin'),
    asyncRoute(async (req, res) => {
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json(snapshot);
    })
  );

  // Track late-joiner participation cleanly
  router.post(
    '/join',
    asyncRoute(async (req, res) => {
      await db.withTransaction(async (conn) => {
        const event = await carolsService.resolveEventId(conn, null);
        if (req.user && !req.user.joinedCarols) {
          await conn.execute('UPDATE users SET joined_carols = 1 WHERE id = ?', [req.user.id]);
          await conn.execute(
            'UPDATE carol_events SET active_participant_count = active_participant_count + 1 WHERE id = ?',
            [event.id]
          );
          await recordAudit(conn, {
            actorId: req.user.id,
            action: 'USER_JOINED_CAROLS',
            entityType: 'CAROL_EVENT',
            entityId: event.id,
            req
          }, logger);
        } else if (!req.user) {
          await conn.execute(
            'UPDATE carol_events SET active_participant_count = LEAST(active_participant_count + 1, 5000) WHERE id = ?',
            [event.id]
          );
        }
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // COORDINATOR & ADMIN: Update Current House or Status (Transactional + Idempotent)
  router.put(
    '/current',
    requireRoles('coordinator', 'admin'),
    validateBody(schemas.currentHouseUpdate),
    asyncRoute(async (req, res) => {
      const idempotencyKey = req.get('x-idempotency-key') || '';
      const result = await carolsService.updateCurrentHouse({
        payload: req.validatedBody,
        actor: req.user,
        req,
        idempotencyKey
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ ...result.payload, snapshot });
    })
  );

  // COORDINATOR & ADMIN: Mark current house completed
  router.post(
    '/mark-completed',
    requireRoles('coordinator', 'admin'),
    asyncRoute(async (req, res) => {
      const idempotencyKey = req.get('x-idempotency-key') || '';
      const eventId = req.body?.event_id ? parsePositiveId(req.body.event_id, 'event_id') : null;
      const result = await carolsService.markCurrentHouseCompleted({
        eventId,
        actor: req.user,
        req,
        idempotencyKey
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ ...result.payload, snapshot });
    })
  );

  // COORDINATOR & ADMIN: Transactional atomic MOVE TO NEXT HOUSE
  router.post(
    '/move-next',
    requireRoles('coordinator', 'admin'),
    asyncRoute(async (req, res) => {
      const idempotencyKey = req.get('x-idempotency-key') || '';
      const eventId = req.body?.event_id ? parsePositiveId(req.body.event_id, 'event_id') : null;
      const result = await carolsService.moveToNextHouse({
        eventId,
        actor: req.user,
        req,
        idempotencyKey
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ ...result.payload, snapshot });
    })
  );

  // COORDINATOR & ADMIN: Exception - Skip House with required reason
  router.post(
    '/schedules/:id/skip',
    requireRoles('coordinator', 'admin'),
    validateBody(schemas.scheduleSkip),
    asyncRoute(async (req, res) => {
      const scheduleId = parsePositiveId(req.params.id, 'schedule ID');
      await carolsService.skipSchedule({
        scheduleId,
        reason: req.validatedBody.reason,
        actor: req.user,
        req
      });
      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // COORDINATOR & ADMIN: Exception - Reschedule House
  router.post(
    '/schedules/:id/reschedule',
    requireRoles('coordinator', 'admin'),
    validateBody(schemas.scheduleReschedule),
    asyncRoute(async (req, res) => {
      const scheduleId = parsePositiveId(req.params.id, 'schedule ID');
      await carolsService.rescheduleSchedule({
        scheduleId,
        newDate: req.validatedBody.newDate,
        newTime: req.validatedBody.newTime,
        reason: req.validatedBody.reason,
        actor: req.user,
        req
      });
      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // COORDINATOR & ADMIN: Add / Edit schedule entries directly from coordinator console
  router.post(
    '/schedules',
    requireRoles('coordinator', 'admin'),
    validateBody(schemas.scheduleCreate),
    asyncRoute(async (req, res) => {
      const { event_id, house_id, date, planned_time, sequence } = req.validatedBody;
      await db.withTransaction(async (conn) => {
        const event = await carolsService.resolveEventId(conn, event_id || null);
        const [hRows] = await conn.execute(
          'SELECT id, name FROM houses WHERE id = ? AND deleted_at IS NULL LIMIT 1',
          [house_id]
        );
        if (!hRows.length) {
          throw new AppError(404, 'HOUSE_NOT_FOUND', 'House not found.');
        }

        const [maxRows] = await conn.execute(
          `SELECT COALESCE(MAX(sequence_number), 0) AS maxSeq
           FROM carol_schedules WHERE event_id = ? AND scheduled_date = ?`,
          [event.id, date]
        );
        const seq = sequence || Number(maxRows[0]?.maxSeq || 0) + 1;

        const mysqlTime = parsePlannedTimeToMysqlTime(planned_time);
        if (!mysqlTime) {
          throw new AppError(400, 'INVALID_TIME', 'Invalid planned time format.');
        }

        const [ins] = await conn.execute(
          `INSERT INTO carol_schedules (event_id, house_id, scheduled_date, planned_start_time, sequence_number, status)
           VALUES (?, ?, ?, ?, ?, 'SCHEDULED')`,
          [event.id, house_id, date, mysqlTime, seq]
        );

        await recordActivity(conn, {
          eventId: event.id,
          userId: req.user.id,
          actorName: req.user.name,
          action: `Scheduled ${hRows[0].name} for ${date}`,
          houseId: house_id,
          houseName: hRows[0].name,
          locationLabel: planned_time,
          status: 'SCHEDULED'
        });

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'SCHEDULE_CREATED',
          entityType: 'SCHEDULE',
          entityId: ins.insertId,
          metadata: { house_id, date, planned_time, seq },
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildSnapshotForUser(db, req.user, config);
      res.status(201).json({ success: true, snapshot });
    })
  );

  return router;
}

module.exports = { createCarolsRouter };
