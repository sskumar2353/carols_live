const express = require('express');
const { hashPasscode, normalizeMobile, sanitizeUser } = require('../auth');
const { AppError } = require('../utils/errors');
const { validateBody, schemas, parsePositiveId } = require('../middleware/validate');
const {
  buildAdminSnapshot,
  getActiveEventRow
} = require('../services/snapshotService');
const { recordActivity, recordAudit } = require('../services/auditService');
const { parsePlannedTimeToMysqlTime } = require('../utils/time');

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createAdminRouter({ db, config, logger, carolsService, broadcastState, requireRoles, adminLimiter }) {
  const router = express.Router();
  router.use(requireRoles('admin'));
  router.use(adminLimiter);

  // List / Search Users (Admin only)
  router.get(
    '/users',
    asyncRoute(async (req, res) => {
      const q = String(req.query.q || '').trim().toLowerCase();
      const rows = await db.query(
        `SELECT
           u.id, u.name, u.mobile, u.email, u.status, u.is_active, u.joined_carols,
           u.last_login_at, u.created_at,
           COALESCE(MAX(CASE r.code
             WHEN 'ADMIN' THEN 'ADMIN'
             WHEN 'COORDINATOR' THEN 'COORDINATOR'
             ELSE 'USER'
           END), 'USER') AS roleCode
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         WHERE u.deleted_at IS NULL
         GROUP BY u.id
         ORDER BY FIELD(roleCode, 'ADMIN', 'COORDINATOR', 'USER'), u.created_at DESC`
      );

      let users = rows.map(sanitizeUser);
      if (q) {
        users = users.filter(
          (u) =>
            u.name.toLowerCase().includes(q) ||
            u.mobile.toLowerCase().includes(q) ||
            u.role.toLowerCase().includes(q)
        );
      }

      const coordinators = users.filter((u) => u.role === 'coordinator' && u.active);
      res.json({
        success: true,
        users,
        coordinatorCount: coordinators.length,
        maxCoordinators: 5
      });
    })
  );

  // Add / Promote Carol Coordinator (enforces strict limit of 5 active coordinators)
  router.post(
    '/coordinators',
    validateBody(schemas.coordinatorCreate),
    asyncRoute(async (req, res) => {
      const { name, mobile: rawMobile, passcode } = req.validatedBody;
      const mobile = normalizeMobile(rawMobile);
      if (!mobile || mobile.length < 7 || mobile.length > 15) {
        throw new AppError(400, 'INVALID_MOBILE', 'Invalid coordinator mobile number.');
      }

      const passwordHash = await hashPasscode(passcode);

      const userId = await db.withTransaction(async (conn) => {
        const [roleRows] = await conn.execute("SELECT id FROM roles WHERE code = 'COORDINATOR' LIMIT 1");
        const coordRoleId = roleRows[0].id;

        const [existing] = await conn.execute(
          'SELECT id FROM users WHERE mobile = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
          [mobile]
        );

        const [countRows] = await conn.execute(
          `SELECT COUNT(DISTINCT u.id) AS cnt
           FROM users u
           INNER JOIN user_roles ur ON ur.user_id = u.id
           INNER JOIN roles r ON r.id = ur.role_id
           WHERE r.code = 'COORDINATOR' AND u.deleted_at IS NULL AND u.is_active = 1 AND u.status = 'ACTIVE'`
        );
        const activeCount = Number(countRows[0]?.cnt || 0);

        let targetId;
        if (existing.length) {
          targetId = existing[0].id;
          const [hasCoord] = await conn.execute(
            'SELECT 1 FROM user_roles WHERE user_id = ? AND role_id = ? LIMIT 1',
            [targetId, coordRoleId]
          );
          if (!hasCoord.length && activeCount >= 5) {
            throw new AppError(
              409,
              'COORDINATOR_LIMIT_REACHED',
              'Maximum of 5 authorized Carol Coordinators already exists. Demote or deactivate one first.'
            );
          }
          await conn.execute(
            `UPDATE users SET name = ?, password_hash = ?, status = 'ACTIVE', is_active = 1 WHERE id = ?`,
            [name, passwordHash, targetId]
          );
        } else {
          if (activeCount >= 5) {
            throw new AppError(
              409,
              'COORDINATOR_LIMIT_REACHED',
              'Maximum of 5 authorized Carol Coordinators already exists.'
            );
          }
          const [ins] = await conn.execute(
            `INSERT INTO users (name, mobile, password_hash, status, is_active)
             VALUES (?, ?, ?, 'ACTIVE', 1)`,
            [name, mobile, passwordHash]
          );
          targetId = ins.insertId;
        }

        await conn.execute('DELETE FROM user_roles WHERE user_id = ?', [targetId]);
        await conn.execute('INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES (?, ?, ?)', [
          targetId,
          coordRoleId,
          req.user.id
        ]);

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'COORDINATOR_ASSIGNED',
          entityType: 'USER',
          entityId: targetId,
          metadata: { name, mobile },
          req
        }, logger);

        return targetId;
      });

      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.status(201).json({ success: true, coordinatorId: userId, snapshot });
    })
  );

  // Activate / Deactivate / Change Role / Reset Passcode
  router.patch(
    '/users/:id',
    validateBody(schemas.userAdminPatch),
    asyncRoute(async (req, res) => {
      const targetId = parsePositiveId(req.params.id, 'user ID');
      const v = req.validatedBody;
      const newHash = v.passcode ? await hashPasscode(v.passcode) : null;

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT u.*, COALESCE(MAX(r.code), 'USER') AS roleCode
           FROM users u
           LEFT JOIN user_roles ur ON ur.user_id = u.id
           LEFT JOIN roles r ON r.id = ur.role_id
           WHERE u.id = ? AND u.deleted_at IS NULL
           GROUP BY u.id
           FOR UPDATE`,
          [targetId]
        );
        if (!rows.length) {
          throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
        }
        const target = rows[0];

        if (Number(target.id) === Number(req.user.id) && (v.active === false || v.status === 'INACTIVE')) {
          throw new AppError(400, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own Super Admin account.');
        }

        const nextActive =
          v.active !== undefined ? v.active : v.status ? v.status === 'ACTIVE' : Boolean(target.is_active);
        const nextStatus = v.status || (nextActive ? 'ACTIVE' : 'INACTIVE');

        if (v.role !== undefined) {
          const nextRoleCode = String(v.role).toUpperCase();
          if (target.roleCode === 'ADMIN' && nextRoleCode !== 'ADMIN') {
            throw new AppError(400, 'CANNOT_DEMOTE_ADMIN', 'Super Admin role cannot be removed here.');
          }
          if (nextRoleCode === 'COORDINATOR' && target.roleCode !== 'COORDINATOR') {
            const [countRows] = await conn.execute(
              `SELECT COUNT(DISTINCT u.id) AS cnt
               FROM users u
               INNER JOIN user_roles ur ON ur.user_id = u.id
               INNER JOIN roles r ON r.id = ur.role_id
               WHERE r.code = 'COORDINATOR' AND u.deleted_at IS NULL AND u.is_active = 1`
            );
            if (Number(countRows[0]?.cnt || 0) >= 5) {
              throw new AppError(
                409,
                'COORDINATOR_LIMIT_REACHED',
                'Cannot exceed 5 authorized Carol Coordinators.'
              );
            }
          }
          const [rRows] = await conn.execute('SELECT id FROM roles WHERE code = ? LIMIT 1', [nextRoleCode]);
          await conn.execute('DELETE FROM user_roles WHERE user_id = ?', [targetId]);
          await conn.execute('INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES (?, ?, ?)', [
            targetId,
            rRows[0].id,
            req.user.id
          ]);
        }

        await conn.execute(
          `UPDATE users
           SET name = COALESCE(?, name),
               status = ?,
               is_active = ?,
               password_hash = COALESCE(?, password_hash)
           WHERE id = ?`,
          [v.name || null, nextStatus, nextActive ? 1 : 0, newHash, targetId]
        );

        if (!nextActive) {
          await conn.execute(
            'UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL',
            [targetId]
          );
        }

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'USER_UPDATED_BY_ADMIN',
          entityType: 'USER',
          entityId: targetId,
          metadata: { status: nextStatus, role: v.role || target.roleCode, passcodeReset: Boolean(newHash) },
          req
        }, logger);
      });

      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // Houses CRUD
  router.post(
    '/houses',
    validateBody(schemas.house),
    asyncRoute(async (req, res) => {
      const v = req.validatedBody;
      const houseId = await db.withTransaction(async (conn) => {
        const activeEvent = await getActiveEventRow(db, v.event_id);
        const [ins] = await conn.execute(
          `INSERT INTO houses (event_id, name, host_name, address, contact_number, latitude, longitude, google_maps_url, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            activeEvent?.id || null,
            v.name,
            v.hostName || v.name,
            v.address,
            v.contact || null,
            v.latitude ?? null,
            v.longitude ?? null,
            v.mapsUrl || null,
            v.notes || null
          ]
        );
        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'HOUSE_CREATED',
          entityType: 'HOUSE',
          entityId: ins.insertId,
          metadata: { name: v.name },
          req
        }, logger);
        return ins.insertId;
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.status(201).json({ success: true, houseId, snapshot });
    })
  );

  router.put(
    '/houses/:id',
    validateBody(schemas.houseUpdate),
    asyncRoute(async (req, res) => {
      const houseId = parsePositiveId(req.params.id, 'house ID');
      const v = req.validatedBody;

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          'SELECT * FROM houses WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
          [houseId]
        );
        if (!rows.length) {
          throw new AppError(404, 'HOUSE_NOT_FOUND', 'House not found.');
        }
        const cur = rows[0];
        const nextLat = v.latitude !== undefined ? v.latitude : cur.latitude;
        const nextLng = v.longitude !== undefined ? v.longitude : cur.longitude;

        await conn.execute(
          `UPDATE houses
           SET name = ?, host_name = ?, address = ?, contact_number = ?,
               latitude = ?, longitude = ?, google_maps_url = ?, notes = ?
           WHERE id = ?`,
          [
            v.name ?? cur.name,
            v.hostName ?? cur.host_name,
            v.address ?? cur.address,
            v.contact !== undefined ? v.contact || null : cur.contact_number,
            nextLat,
            nextLng,
            v.mapsUrl !== undefined ? v.mapsUrl || null : cur.google_maps_url,
            v.notes !== undefined ? v.notes || null : cur.notes,
            houseId
          ]
        );

        await conn.execute(
          `UPDATE current_location SET latitude = ?, longitude = ? WHERE house_id = ?`,
          [nextLat, nextLng, houseId]
        );

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'HOUSE_UPDATED',
          entityType: 'HOUSE',
          entityId: houseId,
          metadata: { name: v.name ?? cur.name },
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // Soft delete house
  router.delete(
    '/houses/:id',
    asyncRoute(async (req, res) => {
      const houseId = parsePositiveId(req.params.id, 'house ID');

      await db.withTransaction(async (conn) => {
        const [activeSchedules] = await conn.execute(
          `SELECT id FROM carol_schedules WHERE house_id = ? AND status = 'CURRENT' LIMIT 1`,
          [houseId]
        );
        if (activeSchedules.length) {
          throw new AppError(
            409,
            'HOUSE_CURRENTLY_ACTIVE',
            'Cannot archive a house that is currently marked CURRENT. Move or complete it first.'
          );
        }

        const [upd] = await conn.execute(
          `UPDATE houses SET status = 'ARCHIVED', deleted_at = UTC_TIMESTAMP(3)
           WHERE id = ? AND deleted_at IS NULL`,
          [houseId]
        );
        if (upd.affectedRows === 0) {
          throw new AppError(404, 'HOUSE_NOT_FOUND', 'House not found.');
        }

        await conn.execute(
          `DELETE FROM carol_schedules WHERE house_id = ? AND status IN ('SCHEDULED', 'RESCHEDULED')`,
          [houseId]
        );

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'HOUSE_DELETED',
          entityType: 'HOUSE',
          entityId: houseId,
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // Restore soft-deleted house
  router.post(
    '/houses/:id/restore',
    asyncRoute(async (req, res) => {
      const houseId = parsePositiveId(req.params.id, 'house ID');

      await db.withTransaction(async (conn) => {
        const [upd] = await conn.execute(
          `UPDATE houses SET status = 'ACTIVE', deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL`,
          [houseId]
        );
        if (upd.affectedRows === 0) {
          throw new AppError(404, 'ARCHIVED_HOUSE_NOT_FOUND', 'Archived house not found.');
        }

        await recordAudit(
          conn,
          {
            actorId: req.user.id,
            action: 'HOUSE_RESTORED',
            entityType: 'HOUSE',
            entityId: houseId,
            req
          },
          logger
        );
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // Schedule CRUD & Reorder
  router.post(
    '/schedules',
    validateBody(schemas.scheduleCreate),
    asyncRoute(async (req, res) => {
      const { event_id, house_id, date, planned_time, sequence } = req.validatedBody;
      const mysqlTime = parsePlannedTimeToMysqlTime(planned_time);
      if (!mysqlTime) {
        throw new AppError(400, 'INVALID_TIME', 'Invalid planned time format.');
      }

      await db.withTransaction(async (conn) => {
        const event = await carolsService.resolveEventId(conn, event_id || null);
        if (event.status === 'CANCELLED') {
          throw new AppError(409, 'EVENT_CANCELLED', 'Cannot schedule houses on a cancelled event.');
        }
        const [hRows] = await conn.execute(
          "SELECT id, name FROM houses WHERE id = ? AND deleted_at IS NULL AND status = 'ACTIVE' LIMIT 1",
          [house_id]
        );
        if (!hRows.length) {
          throw new AppError(404, 'HOUSE_NOT_FOUND', 'Active house not found.');
        }

        const [maxRows] = await conn.execute(
          `SELECT COALESCE(MAX(sequence_number), 0) AS maxSeq
           FROM carol_schedules WHERE event_id = ? AND scheduled_date = ?`,
          [event.id, date]
        );
        const seq = sequence || Number(maxRows[0]?.maxSeq || 0) + 1;

        const [ins] = await conn.execute(
          `INSERT INTO carol_schedules (event_id, house_id, scheduled_date, planned_start_time, sequence_number, status)
           VALUES (?, ?, ?, ?, ?, 'SCHEDULED')`,
          [event.id, house_id, date, mysqlTime, seq]
        );

        await recordAudit(
          conn,
          {
            actorId: req.user.id,
            action: 'SCHEDULE_CREATED',
            entityType: 'SCHEDULE',
            entityId: ins.insertId,
            metadata: { house_id, date, planned_time: mysqlTime, seq },
            req
          },
          logger
        );
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.status(201).json({ success: true, snapshot });
    })
  );

  router.put(
    '/schedules/:id',
    validateBody(schemas.scheduleUpdate),
    asyncRoute(async (req, res) => {
      const scheduleId = parsePositiveId(req.params.id, 'schedule ID');
      const v = req.validatedBody;

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT cs.*, h.name AS house_name, h.latitude AS house_lat, h.longitude AS house_lng
           FROM carol_schedules cs
           INNER JOIN houses h ON h.id = cs.house_id
           WHERE cs.id = ? LIMIT 1 FOR UPDATE`,
          [scheduleId]
        );
        if (!rows.length) {
          throw new AppError(404, 'SCHEDULE_NOT_FOUND', 'Schedule entry not found.');
        }
        const sch = rows[0];

        if (v.status === 'CURRENT') {
          await conn.execute(
            `UPDATE carol_schedules
             SET status = 'COMPLETED', completed_at = COALESCE(completed_at, UTC_TIMESTAMP(3)), completed_by = ?
             WHERE event_id = ? AND status = 'CURRENT' AND id <> ?`,
            [req.user.id, sch.event_id, scheduleId]
          );
          await conn.execute(
            `UPDATE carol_events SET status = 'LIVE', pause_reason = NULL WHERE id = ?`,
            [sch.event_id]
          );
          await conn.execute(
            `INSERT INTO current_location (event_id, schedule_id, house_id, latitude, longitude, live_status, note, updated_by, updated_at)
             VALUES (?, ?, ?, ?, ?, 'AT HOUSE', ?, ?, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE
               schedule_id = VALUES(schedule_id),
               house_id = VALUES(house_id),
               latitude = VALUES(latitude),
               longitude = VALUES(longitude),
               live_status = 'AT HOUSE',
               note = VALUES(note),
               updated_by = VALUES(updated_by),
               updated_at = UTC_TIMESTAMP(3)`,
            [
              sch.event_id,
              scheduleId,
              sch.house_id,
              sch.house_lat ?? null,
              sch.house_lng ?? null,
              `Now caroling at ${sch.house_name}`,
              req.user.id
            ]
          );
        }

        const nextStatus = v.status || sch.status;
        const nextMysqlTime = v.planned_time ? parsePlannedTimeToMysqlTime(v.planned_time) : null;
        await conn.execute(
          `UPDATE carol_schedules
           SET scheduled_date = COALESCE(?, scheduled_date),
               planned_start_time = COALESCE(?, planned_start_time),
               sequence_number = COALESCE(?, sequence_number),
               status = ?,
               completed_at = CASE WHEN ? = 'COMPLETED' AND completed_at IS NULL THEN UTC_TIMESTAMP(3) ELSE completed_at END
           WHERE id = ?`,
          [v.date || null, nextMysqlTime, v.sequence || null, nextStatus, nextStatus, scheduleId]
        );

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'SCHEDULE_UPDATED',
          entityType: 'SCHEDULE',
          entityId: scheduleId,
          metadata: v,
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  router.post(
    '/schedules/reorder',
    validateBody(schemas.scheduleReorder),
    asyncRoute(async (req, res) => {
      const { event_id, date, orderedIds } = req.validatedBody;
      await db.withTransaction(async (conn) => {
        const event = await carolsService.resolveEventId(conn, event_id || null);
        for (let i = 0; i < orderedIds.length; i += 1) {
          await conn.execute(
            `UPDATE carol_schedules SET sequence_number = ?
             WHERE id = ? AND event_id = ? AND scheduled_date = ?`,
            [i + 1, orderedIds[i], event.id, date]
          );
        }
        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'SCHEDULE_REORDERED',
          entityType: 'CAROL_EVENT',
          entityId: event.id,
          metadata: { date, orderedIds },
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  router.delete(
    '/schedules/:id',
    asyncRoute(async (req, res) => {
      const scheduleId = parsePositiveId(req.params.id, 'schedule ID');
      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM carol_schedules WHERE id = ? LIMIT 1 FOR UPDATE', [
          scheduleId
        ]);
        if (!rows.length) {
          throw new AppError(404, 'SCHEDULE_NOT_FOUND', 'Schedule entry not found.');
        }
        if (rows[0].status === 'CURRENT') {
          await conn.execute(
            `UPDATE current_location SET schedule_id = NULL WHERE event_id = ? AND schedule_id = ?`,
            [rows[0].event_id, scheduleId]
          );
        }
        await conn.execute('DELETE FROM carol_schedules WHERE id = ?', [scheduleId]);
        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'SCHEDULE_DELETED',
          entityType: 'SCHEDULE',
          entityId: scheduleId,
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // Moderate Community Posts & Reports (Hide / Restore / Delete / Review)
  router.patch(
    '/posts/:id/moderate',
    validateBody(schemas.postModerate),
    asyncRoute(async (req, res) => {
      const postId = parsePositiveId(req.params.id, 'post ID');
      const { status, moderation_note } = req.validatedBody;

      await db.withTransaction(async (conn) => {
        const [rows] = await conn.execute('SELECT id FROM community_posts WHERE id = ? LIMIT 1 FOR UPDATE', [
          postId
        ]);
        if (!rows.length) {
          throw new AppError(404, 'POST_NOT_FOUND', 'Community post not found.');
        }

        await conn.execute(
          `UPDATE community_posts
           SET status = ?, moderated_by = ?, moderation_note = ?, moderated_at = UTC_TIMESTAMP(3),
               deleted_at = CASE WHEN ? = 'DELETED' THEN UTC_TIMESTAMP(3) ELSE NULL END
           WHERE id = ?`,
          [status, req.user.id, moderation_note || null, status, postId]
        );

        await conn.execute(
          `UPDATE community_post_reports
           SET status = 'REVIEWED', reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(3)
           WHERE post_id = ? AND status = 'OPEN'`,
          [req.user.id, postId]
        );

        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'POST_MODERATED',
          entityType: 'COMMUNITY_POST',
          entityId: postId,
          metadata: { status, moderation_note },
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  router.patch(
    '/reports/:id/dismiss',
    asyncRoute(async (req, res) => {
      const reportId = parsePositiveId(req.params.id, 'report ID');
      await db.query(
        `UPDATE community_post_reports
         SET status = 'DISMISSED', reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(3)
         WHERE id = ?`,
        [req.user.id, reportId]
      );
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  // Admin Settings Update
  router.put(
    '/settings',
    validateBody(schemas.settingsUpdate),
    asyncRoute(async (req, res) => {
      const v = req.validatedBody;
      await db.withTransaction(async (conn) => {
        const upserts = [
          ['church_name', v.churchName],
          ['carol_group_name', v.carolGroupName],
          ['area_label', v.area],
          ['timezone', v.timezone]
        ];
        for (const [key, val] of upserts) {
          if (val !== undefined) {
            await conn.execute(
              `INSERT INTO settings (setting_key, setting_value, updated_by)
               VALUES (?, ?, ?)
               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
              [key, val, req.user.id]
            );
          }
        }
        if (v.activeParticipantCount !== undefined) {
          const event = await carolsService.resolveEventId(conn, null);
          await conn.execute(
            'UPDATE carol_events SET active_participant_count = ? WHERE id = ?',
            [v.activeParticipantCount, event.id]
          );
        }
        await recordAudit(conn, {
          actorId: req.user.id,
          action: 'SETTINGS_UPDATED',
          entityType: 'SETTINGS',
          entityId: 'global',
          metadata: v,
          req
        }, logger);
      });

      await broadcastState();
      const snapshot = await buildAdminSnapshot(db, req.user, config);
      res.json({ success: true, snapshot });
    })
  );

  return router;
}

module.exports = { createAdminRouter };
