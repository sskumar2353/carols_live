const { AppError } = require('../utils/errors');
const { recordActivity, recordAudit } = require('./auditService');
const { getDateKeysInTimezone } = require('./snapshotService');
const { parsePlannedTimeToMysqlTime } = require('../utils/time');

async function resolveEventId(conn, explicitEventId = null, timezone = 'Asia/Kolkata') {
  if (explicitEventId) {
    const [rows] = await conn.execute('SELECT * FROM carol_events WHERE id = ? FOR UPDATE', [
      Number(explicitEventId)
    ]);
    if (!rows.length) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Carol event not found.');
    }
    return rows[0];
  }
  const { today } = getDateKeysInTimezone(timezone);
  const [rows] = await conn.execute(
    `SELECT * FROM carol_events
     ORDER BY
       CASE status WHEN 'LIVE' THEN 1 WHEN 'PAUSED' THEN 2 ELSE 3 END ASC,
       CASE WHEN event_date = ? THEN 1 WHEN event_date > ? THEN 2 ELSE 3 END ASC,
       CASE WHEN event_date > ? THEN event_date ELSE NULL END ASC,
       CASE WHEN event_date < ? THEN event_date ELSE NULL END DESC,
       id DESC
     LIMIT 1
     FOR UPDATE`,
    [today, today, today, today]
  );
  if (!rows.length) {
    throw new AppError(404, 'NO_ACTIVE_EVENT', 'No Carol Event configured.');
  }
  return rows[0];
}

async function executeWithIdempotency(conn, { actorId, endpoint, idempotencyKey }, workFn) {
  const cleanKey = String(idempotencyKey || '').trim().slice(0, 128);
  if (!cleanKey) {
    return { replayed: false, status: 200, payload: await workFn() };
  }

  const [existing] = await conn.execute(
    `SELECT response_status, response_json
     FROM idempotency_keys
     WHERE actor_id = ? AND endpoint = ? AND idempotency_key = ? AND expires_at > UTC_TIMESTAMP(3)
     LIMIT 1`,
    [actorId, endpoint, cleanKey]
  );

  if (existing.length) {
    const cached =
      typeof existing[0].response_json === 'string'
        ? JSON.parse(existing[0].response_json)
        : existing[0].response_json;
    return { replayed: true, status: existing[0].response_status, payload: cached };
  }

  const payload = await workFn();
  await conn.execute(
    `INSERT INTO idempotency_keys (actor_id, endpoint, idempotency_key, response_status, response_json, expires_at)
     VALUES (?, ?, ?, 200, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 10 MINUTE))
     ON DUPLICATE KEY UPDATE
       response_status = VALUES(response_status),
       response_json = VALUES(response_json),
       expires_at = VALUES(expires_at)`,
    [actorId, endpoint, cleanKey, JSON.stringify(payload)]
  );
  return { replayed: false, status: 200, payload };
}

function createCarolsService({ db, config, logger }) {
  async function updateCurrentHouse({ payload, actor, req, idempotencyKey }) {
    return db.withTransaction(async (conn) => {
      const event = await resolveEventId(conn, payload.event_id);
      if (event.status === 'CANCELLED') {
        throw new AppError(409, 'EVENT_CANCELLED', 'Cannot update current house while event is cancelled.');
      }

      return executeWithIdempotency(
        conn,
        { actorId: actor.id, endpoint: 'PUT:/api/carols/current', idempotencyKey },
        async () => {
          const { today } = getDateKeysInTimezone(event.timezone || config.timezone);
          let targetHouseId = payload.house_id ? Number(payload.house_id) : null;

          if (payload.newHouse && payload.newHouse.name && payload.newHouse.address) {
            const [insHouse] = await conn.execute(
              `INSERT INTO houses (event_id, name, host_name, address, contact_number, latitude, longitude, google_maps_url)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                event.id,
                payload.newHouse.name,
                payload.newHouse.hostName || payload.newHouse.name,
                payload.newHouse.address,
                payload.newHouse.contact || null,
                payload.newHouse.latitude ?? null,
                payload.newHouse.longitude ?? null,
                payload.newHouse.mapsUrl || null
              ]
            );
            targetHouseId = insHouse.insertId;
            await recordAudit(conn, {
              actorId: actor.id,
              action: 'HOUSE_CREATED',
              entityType: 'HOUSE',
              entityId: targetHouseId,
              metadata: { name: payload.newHouse.name, inline: true },
              req
            }, logger);
          }

          let houseRow = null;
          if (targetHouseId) {
            const [hRows] = await conn.execute(
              'SELECT * FROM houses WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
              [targetHouseId]
            );
            if (!hRows.length) {
              throw new AppError(404, 'HOUSE_NOT_FOUND', 'Selected house could not be found.');
            }
            houseRow = hRows[0];

            if (payload.latitude !== null && payload.latitude !== undefined && payload.longitude !== null && payload.longitude !== undefined) {
              await conn.execute('UPDATE houses SET latitude = ?, longitude = ? WHERE id = ?', [
                payload.latitude,
                payload.longitude,
                houseRow.id
              ]);
              houseRow.latitude = payload.latitude;
              houseRow.longitude = payload.longitude;
            }
          } else {
            const [curRows] = await conn.execute(
              'SELECT house_id FROM current_location WHERE event_id = ? FOR UPDATE',
              [event.id]
            );
            if (curRows[0]?.house_id) {
              const [hRows] = await conn.execute(
                'SELECT * FROM houses WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
                [curRows[0].house_id]
              );
              houseRow = hRows[0] || null;
            }
          }

          const liveStatus = payload.status || 'AT HOUSE';
          const effectiveLat = payload.latitude ?? houseRow?.latitude ?? null;
          const effectiveLng = payload.longitude ?? houseRow?.longitude ?? null;

          // Lock and reconcile current schedule for this event (unique constraint guarantees <=1 CURRENT)
          const [activeSchedules] = await conn.execute(
            `SELECT * FROM carol_schedules WHERE event_id = ? AND status = 'CURRENT' FOR UPDATE`,
            [event.id]
          );
          const currentActiveSchedule = activeSchedules[0] || null;

          let activeScheduleId = null;
          if (houseRow) {
            if (liveStatus === 'COMPLETED FOR TODAY') {
              if (currentActiveSchedule) {
                await conn.execute(
                  `UPDATE carol_schedules
                   SET status = 'COMPLETED', completed_at = UTC_TIMESTAMP(3), completed_by = ?
                   WHERE id = ?`,
                  [actor.id, currentActiveSchedule.id]
                );
              }
            } else if (currentActiveSchedule && Number(currentActiveSchedule.house_id) === Number(houseRow.id)) {
              activeScheduleId = Number(currentActiveSchedule.id);
            } else {
              if (currentActiveSchedule) {
                await conn.execute(
                  `UPDATE carol_schedules
                   SET status = 'COMPLETED', completed_at = UTC_TIMESTAMP(3), completed_by = ?
                   WHERE id = ?`,
                  [actor.id, currentActiveSchedule.id]
                );
              }
              const targetDate = payload.date || today;
              const [matchingSchedules] = await conn.execute(
                `SELECT * FROM carol_schedules
                 WHERE event_id = ? AND house_id = ? AND status IN ('SCHEDULED', 'RESCHEDULED')
                 ORDER BY scheduled_date ASC, sequence_number ASC
                 LIMIT 1 FOR UPDATE`,
                [event.id, houseRow.id]
              );
              if (matchingSchedules.length) {
                activeScheduleId = Number(matchingSchedules[0].id);
                await conn.execute(
                  `UPDATE carol_schedules SET status = 'CURRENT' WHERE id = ?`,
                  [activeScheduleId]
                );
              } else {
                const [maxSeqRows] = await conn.execute(
                  `SELECT COALESCE(MAX(sequence_number), 0) AS maxSeq
                   FROM carol_schedules WHERE event_id = ? AND scheduled_date = ?`,
                  [event.id, targetDate]
                );
                const nextSeq = Number(maxSeqRows[0]?.maxSeq || 0) + 1;
                const planned =
                  parsePlannedTimeToMysqlTime(
                    new Date().toLocaleTimeString('en-US', {
                      timeZone: event.timezone || config.timezone,
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false
                    })
                  ) || '19:00:00';
                const [insSch] = await conn.execute(
                  `INSERT INTO carol_schedules (event_id, house_id, scheduled_date, planned_start_time, sequence_number, status)
                   VALUES (?, ?, ?, ?, ?, 'CURRENT')`,
                  [event.id, houseRow.id, targetDate, planned, nextSeq]
                );
                activeScheduleId = insSch.insertId;
              }
            }
          }

          let nextEventStatus = event.status;
          if (liveStatus === 'COMPLETED FOR TODAY') {
            nextEventStatus = 'COMPLETED';
          } else if (liveStatus === 'STARTING SOON') {
            nextEventStatus = 'UPCOMING';
          } else if (liveStatus === 'BREAK') {
            nextEventStatus = 'PAUSED';
          } else if (houseRow) {
            nextEventStatus = 'LIVE';
          }

          await conn.execute(
            `UPDATE carol_events
             SET status = ?,
                 pause_reason = CASE WHEN ? = 'PAUSED' THEN COALESCE(NULLIF(?, ''), 'Short break') ELSE NULL END
             WHERE id = ?`,
            [nextEventStatus, nextEventStatus, payload.note || '', event.id]
          );

          await conn.execute(
            `INSERT INTO current_location (event_id, schedule_id, house_id, latitude, longitude, live_status, note, updated_by, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE
               schedule_id = VALUES(schedule_id),
               house_id = VALUES(house_id),
               latitude = VALUES(latitude),
               longitude = VALUES(longitude),
               live_status = VALUES(live_status),
               note = VALUES(note),
               updated_by = VALUES(updated_by),
               updated_at = UTC_TIMESTAMP(3)`,
            [
              event.id,
              activeScheduleId,
              houseRow ? houseRow.id : null,
              effectiveLat,
              effectiveLng,
              liveStatus,
              payload.note || '',
              actor.id
            ]
          );

          const actionDesc =
            liveStatus === 'COMPLETED FOR TODAY'
              ? 'Carols completed for today'
              : houseRow
              ? `Currently at ${houseRow.name}`
              : `Updated status to ${liveStatus}`;

          await recordActivity(conn, {
            eventId: event.id,
            userId: actor.id,
            actorName: actor.name,
            action: actionDesc,
            houseId: houseRow?.id || null,
            houseName: houseRow?.name || 'Carol Group',
            locationLabel: houseRow?.address || payload.note || '',
            status: liveStatus
          });

          await recordAudit(conn, {
            actorId: actor.id,
            action: 'CURRENT_HOUSE_UPDATED',
            entityType: 'CURRENT_LOCATION',
            entityId: event.id,
            metadata: {
              houseId: houseRow?.id || null,
              houseName: houseRow?.name || null,
              liveStatus,
              eventStatus: nextEventStatus
            },
            req
          }, logger);

          return { ok: true, houseId: houseRow?.id || null, liveStatus, eventStatus: nextEventStatus };
        }
      );
    });
  }

  async function markCurrentHouseCompleted({ eventId, actor, req, idempotencyKey }) {
    return db.withTransaction(async (conn) => {
      const event = await resolveEventId(conn, eventId);
      if (event.status === 'CANCELLED') {
        throw new AppError(409, 'EVENT_CANCELLED', 'Event is cancelled.');
      }

      return executeWithIdempotency(
        conn,
        { actorId: actor.id, endpoint: 'POST:/api/carols/mark-completed', idempotencyKey },
        async () => {
          const [curSchRows] = await conn.execute(
            `SELECT cs.*, h.name AS house_name, h.address AS house_address
             FROM carol_schedules cs
             INNER JOIN houses h ON h.id = cs.house_id
             WHERE cs.event_id = ? AND cs.status = 'CURRENT'
             LIMIT 1 FOR UPDATE`,
            [event.id]
          );

          if (!curSchRows.length) {
            throw new AppError(409, 'NO_CURRENT_HOUSE', 'No house is currently marked as CURRENT.');
          }

          const currentSch = curSchRows[0];

          await conn.execute(
            `UPDATE carol_schedules
             SET status = 'COMPLETED', completed_at = UTC_TIMESTAMP(3), completed_by = ?
             WHERE id = ?`,
            [actor.id, currentSch.id]
          );

          await conn.execute(
            `UPDATE current_location
             SET schedule_id = NULL, live_status = 'MOVING',
                 note = 'Completed house! Moving to the next scheduled home.',
                 updated_by = ?, updated_at = UTC_TIMESTAMP(3)
             WHERE event_id = ?`,
            [actor.id, event.id]
          );

          await recordActivity(conn, {
            eventId: event.id,
            userId: actor.id,
            actorName: actor.name,
            action: `Carols completed at ${currentSch.house_name}`,
            houseId: currentSch.house_id,
            houseName: currentSch.house_name,
            locationLabel: currentSch.house_address,
            status: 'COMPLETED'
          });

          await recordAudit(conn, {
            actorId: actor.id,
            action: 'HOUSE_COMPLETED',
            entityType: 'SCHEDULE',
            entityId: currentSch.id,
            metadata: { houseId: currentSch.house_id, houseName: currentSch.house_name },
            req
          }, logger);

          return { ok: true, completedScheduleId: Number(currentSch.id), houseName: currentSch.house_name };
        }
      );
    });
  }

  async function moveToNextHouse({ eventId, actor, req, idempotencyKey }) {
    return db.withTransaction(async (conn) => {
      const event = await resolveEventId(conn, eventId);
      if (event.status === 'CANCELLED') {
        throw new AppError(409, 'EVENT_CANCELLED', 'Cannot advance schedule for a cancelled event.');
      }
      if (event.status === 'PAUSED') {
        throw new AppError(409, 'EVENT_PAUSED', 'Event is currently paused. Resume the event before moving to the next house.');
      }

      return executeWithIdempotency(
        conn,
        { actorId: actor.id, endpoint: 'POST:/api/carols/move-next', idempotencyKey },
        async () => {
          const { today } = getDateKeysInTimezone(event.timezone || config.timezone);

          // 1. Mark current schedule completed if one exists
          const [curSchRows] = await conn.execute(
            `SELECT cs.*, h.name AS house_name, h.address AS house_address
             FROM carol_schedules cs
             INNER JOIN houses h ON h.id = cs.house_id
             WHERE cs.event_id = ? AND cs.status = 'CURRENT'
             LIMIT 1 FOR UPDATE`,
            [event.id]
          );

          if (curSchRows.length) {
            const curSch = curSchRows[0];
            await conn.execute(
              `UPDATE carol_schedules
               SET status = 'COMPLETED', completed_at = UTC_TIMESTAMP(3), completed_by = ?
               WHERE id = ?`,
              [actor.id, curSch.id]
            );
            await recordActivity(conn, {
              eventId: event.id,
              userId: actor.id,
              actorName: actor.name,
              action: `Carols completed at ${curSch.house_name}`,
              houseId: curSch.house_id,
              houseName: curSch.house_name,
              locationLabel: curSch.house_address,
              status: 'COMPLETED'
            });
          }

          // 2. Find next valid scheduled (or rescheduled) house for today (or next scheduled date)
          const [nextRows] = await conn.execute(
            `SELECT cs.*, h.name AS house_name, h.address AS house_address,
                    h.latitude AS house_lat, h.longitude AS house_lng
             FROM carol_schedules cs
             INNER JOIN houses h ON h.id = cs.house_id AND h.deleted_at IS NULL
             WHERE cs.event_id = ?
               AND cs.scheduled_date >= ?
               AND cs.status IN ('SCHEDULED', 'RESCHEDULED')
             ORDER BY cs.scheduled_date ASC, cs.sequence_number ASC, cs.id ASC
             LIMIT 1 FOR UPDATE`,
            [event.id, today]
          );

          if (!nextRows.length) {
            await conn.execute(
              `UPDATE carol_events SET status = 'COMPLETED' WHERE id = ?`,
              [event.id]
            );
            await conn.execute(
              `INSERT INTO current_location (event_id, schedule_id, live_status, note, updated_by, updated_at)
               VALUES (?, NULL, 'COMPLETED FOR TODAY', 'All scheduled houses completed for today.', ?, UTC_TIMESTAMP(3))
               ON DUPLICATE KEY UPDATE
                 schedule_id = NULL,
                 live_status = 'COMPLETED FOR TODAY',
                 note = 'All scheduled houses completed for today.',
                 updated_by = VALUES(updated_by),
                 updated_at = UTC_TIMESTAMP(3)`,
              [event.id, actor.id]
            );
            await recordActivity(conn, {
              eventId: event.id,
              userId: actor.id,
              actorName: actor.name,
              action: 'Completed all scheduled houses for today',
              houseName: 'Carol Route Finished',
              status: 'COMPLETED FOR TODAY'
            });
            await recordAudit(conn, {
              actorId: actor.id,
              action: 'EVENT_AUTO_COMPLETED',
              entityType: 'CAROL_EVENT',
              entityId: event.id,
              req
            }, logger);
            return { ok: true, finished: true };
          }

          const nextSch = nextRows[0];
          await conn.execute(
            `UPDATE carol_schedules SET status = 'CURRENT' WHERE id = ?`,
            [nextSch.id]
          );
          await conn.execute(
            `UPDATE carol_events SET status = 'LIVE', pause_reason = NULL WHERE id = ?`,
            [event.id]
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
              event.id,
              nextSch.id,
              nextSch.house_id,
              nextSch.house_lat ?? null,
              nextSch.house_lng ?? null,
              `Now caroling at ${nextSch.house_name}.`,
              actor.id
            ]
          );

          await recordActivity(conn, {
            eventId: event.id,
            userId: actor.id,
            actorName: actor.name,
            action: `Moved to ${nextSch.house_name}`,
            houseId: nextSch.house_id,
            houseName: nextSch.house_name,
            locationLabel: nextSch.house_address,
            status: 'AT HOUSE'
          });

          await recordAudit(conn, {
            actorId: actor.id,
            action: 'MOVED_TO_NEXT_HOUSE',
            entityType: 'SCHEDULE',
            entityId: nextSch.id,
            metadata: {
              houseId: nextSch.house_id,
              houseName: nextSch.house_name,
              scheduledDate: nextSch.scheduled_date
            },
            req
          }, logger);

          return { ok: true, finished: false, currentScheduleId: Number(nextSch.id), houseName: nextSch.house_name };
        }
      );
    });
  }

  async function skipSchedule({ scheduleId, reason, actor, req }) {
    return db.withTransaction(async (conn) => {
      const [rows] = await conn.execute(
        `SELECT cs.*, h.name AS house_name, h.address AS house_address
         FROM carol_schedules cs
         INNER JOIN houses h ON h.id = cs.house_id
         WHERE cs.id = ? FOR UPDATE`,
        [scheduleId]
      );
      if (!rows.length) {
        throw new AppError(404, 'SCHEDULE_NOT_FOUND', 'Schedule entry not found.');
      }
      const sch = rows[0];
      if (sch.status === 'COMPLETED') {
        throw new AppError(409, 'HOUSE_ALREADY_COMPLETED', 'Completed houses cannot be skipped.');
      }

      const wasCurrent = sch.status === 'CURRENT';
      await conn.execute(
        `UPDATE carol_schedules
         SET status = 'SKIPPED', skip_reason = ?, skipped_by = ?, skipped_at = UTC_TIMESTAMP(3)
         WHERE id = ?`,
        [reason, actor.id, sch.id]
      );

      if (wasCurrent) {
        await conn.execute(
          `UPDATE current_location
           SET schedule_id = NULL, live_status = 'MOVING',
               note = ?, updated_by = ?, updated_at = UTC_TIMESTAMP(3)
           WHERE event_id = ? AND schedule_id = ?`,
          [`Skipped ${sch.house_name}: ${reason}`, actor.id, sch.event_id, sch.id]
        );
      }

      await recordActivity(conn, {
        eventId: sch.event_id,
        userId: actor.id,
        actorName: actor.name,
        action: `Skipped ${sch.house_name}`,
        houseId: sch.house_id,
        houseName: sch.house_name,
        locationLabel: reason,
        status: 'SKIPPED'
      });

      await recordAudit(conn, {
        actorId: actor.id,
        action: 'HOUSE_SKIPPED',
        entityType: 'SCHEDULE',
        entityId: sch.id,
        metadata: { houseId: sch.house_id, reason, wasCurrent },
        req
      }, logger);

      return { ok: true };
    });
  }

  async function rescheduleSchedule({ scheduleId, newDate, newTime, reason, actor, req }) {
    return db.withTransaction(async (conn) => {
      const [rows] = await conn.execute(
        `SELECT cs.*, h.name AS house_name
         FROM carol_schedules cs
         INNER JOIN houses h ON h.id = cs.house_id
         WHERE cs.id = ? FOR UPDATE`,
        [scheduleId]
      );
      if (!rows.length) {
        throw new AppError(404, 'SCHEDULE_NOT_FOUND', 'Schedule entry not found.');
      }
      const sch = rows[0];
      if (sch.status === 'COMPLETED') {
        throw new AppError(409, 'HOUSE_ALREADY_COMPLETED', 'Completed houses cannot be rescheduled.');
      }

      const wasCurrent = sch.status === 'CURRENT';
      const mysqlTime = parsePlannedTimeToMysqlTime(newTime);
      if (!mysqlTime) {
        throw new AppError(400, 'INVALID_TIME', 'Invalid rescheduled time.');
      }
      await conn.execute(
        `UPDATE carol_schedules
         SET scheduled_date = ?, planned_start_time = ?, status = 'RESCHEDULED',
             reschedule_reason = ?, rescheduled_by = ?, rescheduled_at = UTC_TIMESTAMP(3)
         WHERE id = ?`,
        [newDate, mysqlTime, reason, actor.id, sch.id]
      );

      if (wasCurrent) {
        await conn.execute(
          `UPDATE current_location
           SET schedule_id = NULL, live_status = 'MOVING',
               note = ?, updated_by = ?, updated_at = UTC_TIMESTAMP(3)
           WHERE event_id = ? AND schedule_id = ?`,
          [`Rescheduled ${sch.house_name} to ${newDate} ${newTime}`, actor.id, sch.event_id, sch.id]
        );
      }

      await recordActivity(conn, {
        eventId: sch.event_id,
        userId: actor.id,
        actorName: actor.name,
        action: `Rescheduled ${sch.house_name} to ${newDate} (${newTime})`,
        houseId: sch.house_id,
        houseName: sch.house_name,
        locationLabel: reason,
        status: 'RESCHEDULED'
      });

      await recordAudit(conn, {
        actorId: actor.id,
        action: 'HOUSE_RESCHEDULED',
        entityType: 'SCHEDULE',
        entityId: sch.id,
        metadata: { houseId: sch.house_id, newDate, newTime, reason },
        req
      }, logger);

      return { ok: true };
    });
  }

  return {
    resolveEventId,
    updateCurrentHouse,
    markCurrentHouseCompleted,
    moveToNextHouse,
    skipSchedule,
    rescheduleSchedule
  };
}

module.exports = { createCarolsService, resolveEventId };
