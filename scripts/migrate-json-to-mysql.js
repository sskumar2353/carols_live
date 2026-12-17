require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { loadConfig } = require('../server/config/env');
const { createDatabasePool } = require('../server/db/pool');
const { normalizeMobile } = require('../server/auth');

function toUtcMysqlDatetime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 23).replace('T', ' ');
}

function mapLegacyScheduleStatus(s) {
  const map = {
    Scheduled: 'SCHEDULED',
    Current: 'CURRENT',
    Completed: 'COMPLETED',
    Skipped: 'SKIPPED',
    Rescheduled: 'RESCHEDULED'
  };
  return map[s] || 'SCHEDULED';
}

function mapLegacyPickupStatus(s) {
  if (s === 'handled') return 'COMPLETED';
  if (s === 'cancelled') return 'CANCELLED';
  return 'REQUESTED';
}

function mapLegacyLiveStatus(s) {
  const allowed = new Set(['STARTING SOON', 'AT HOUSE', 'MOVING', 'BREAK', 'COMPLETED FOR TODAY']);
  return allowed.has(s) ? s : 'STARTING SOON';
}

async function main() {
  const fileArg = process.argv.find((a) => a.startsWith('--file='));
  const jsonPath = fileArg
    ? path.resolve(process.cwd(), fileArg.slice(7))
    : path.join(__dirname, '..', 'data', 'db.json');

  if (!fs.existsSync(jsonPath)) {
    console.log(`No JSON file found at ${jsonPath}. Nothing to migrate.`);
    return;
  }

  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const config = loadConfig(process.env);
  const db = createDatabasePool(config);

  const stats = {
    users: 0,
    houses: 0,
    schedules: 0,
    posts: 0,
    pickups: 0,
    announcements: 0,
    activityLogs: 0
  };

  try {
    await db.withTransaction(async (conn) => {
      const [roleRows] = await conn.execute('SELECT id, code FROM roles');
      const roleMap = new Map(roleRows.map((r) => [r.code, r.id]));

      // Ensure event #1 exists
      let [events] = await conn.execute('SELECT id FROM carol_events ORDER BY id ASC LIMIT 1');
      let eventId;
      if (events.length) {
        eventId = events[0].id;
      } else {
        const [evRes] = await conn.execute(
          `INSERT INTO carol_events (name, area_label, event_date, start_time, timezone, status, active_participant_count)
           VALUES (?, ?, CURRENT_DATE(), '18:30:00', ?, 'UPCOMING', ?)`,
          [
            raw.settings?.carolGroupName || config.carolGroupName,
            raw.settings?.area || config.churchArea,
            config.timezone,
            Number(raw.settings?.activeParticipantCount) || 0
          ]
        );
        eventId = evRes.insertId;
      }

      // 1. Users
      const userIdMap = new Map();
      for (const u of raw.users || []) {
        const mobile = normalizeMobile(u.mobile);
        if (!mobile) continue;
        const [existing] = await conn.execute('SELECT id FROM users WHERE mobile = ?', [mobile]);
        let newId;
        const roleCode = String(u.role || 'user').toUpperCase();
        const roleId = roleMap.get(roleCode) || roleMap.get('USER');

        // Note: Legacy scrypt hashes stored as `${salt}:${hex}`; keep compatible or set locked random if absent for staff
        let passwordHash = u.passcodeHash || null;
        if (!passwordHash && (roleCode === 'ADMIN' || roleCode === 'COORDINATOR')) {
          passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
        }

        if (existing.length) {
          newId = existing[0].id;
          await conn.execute(
            `UPDATE users SET legacy_id = COALESCE(legacy_id, ?), name = ?, joined_carols = ? WHERE id = ?`,
            [u.id || null, u.name || 'Member', u.joinedCarols ? 1 : 0, newId]
          );
        } else {
          const [res] = await conn.execute(
            `INSERT INTO users (legacy_id, name, mobile, password_hash, status, is_active, joined_carols, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)))`,
            [
              u.id || null,
              String(u.name || 'Member').slice(0, 100),
              mobile,
              passwordHash,
              u.active === false ? 'INACTIVE' : 'ACTIVE',
              u.active === false ? 0 : 1,
              u.joinedCarols ? 1 : 0,
              toUtcMysqlDatetime(u.created_at)
            ]
          );
          newId = res.insertId;
          stats.users += 1;
        }
        userIdMap.set(u.id, newId);
        await conn.execute(
          'INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)',
          [newId, roleId]
        );
      }

      // 2. Houses
      const houseIdMap = new Map();
      for (const h of raw.houses || []) {
        const [existing] = h.id
          ? await conn.execute('SELECT id FROM houses WHERE legacy_id = ?', [h.id])
          : [[]];
        if (existing.length) {
          houseIdMap.set(h.id, existing[0].id);
          continue;
        }
        const [res] = await conn.execute(
          `INSERT INTO houses (legacy_id, event_id, name, host_name, address, contact_number, latitude, longitude, google_maps_url, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)))`,
          [
            h.id || null,
            eventId,
            String(h.name || 'House').slice(0, 150),
            String(h.hostName || h.name || 'Host').slice(0, 120),
            String(h.address || '').slice(0, 500),
            h.contact ? String(h.contact).slice(0, 25) : null,
            typeof h.latitude === 'number' ? h.latitude : null,
            typeof h.longitude === 'number' ? h.longitude : null,
            h.mapsUrl ? String(h.mapsUrl).slice(0, 500) : null,
            toUtcMysqlDatetime(h.created_at)
          ]
        );
        if (h.id) houseIdMap.set(h.id, res.insertId);
        stats.houses += 1;
      }

      // 3. Schedules (ensure at most 1 CURRENT)
      const scheduleIdMap = new Map();
      let currentAssigned = false;
      for (const s of raw.schedules || []) {
        const mappedHouseId = houseIdMap.get(s.house_id);
        if (!mappedHouseId) continue;
        let status = mapLegacyScheduleStatus(s.status);
        if (status === 'CURRENT') {
          if (currentAssigned) status = 'SCHEDULED';
          else currentAssigned = true;
        }
        const [res] = await conn.execute(
          `INSERT INTO carol_schedules (legacy_id, event_id, house_id, scheduled_date, planned_start_time, sequence_number, status, completed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status)`,
          [
            s.id || null,
            eventId,
            mappedHouseId,
            s.date || new Date().toISOString().slice(0, 10),
            String(s.planned_time || '7:00 PM').slice(0, 32),
            Number(s.sequence) || 1,
            status,
            toUtcMysqlDatetime(s.completed_at)
          ]
        );
        if (s.id) scheduleIdMap.set(s.id, res.insertId);
        stats.schedules += 1;
      }

      // 4. Current location
      if (raw.currentLocation) {
        const cur = raw.currentLocation;
        const houseId = cur.house_id ? houseIdMap.get(cur.house_id) || null : null;
        const coordId = cur.coordinator_id ? userIdMap.get(cur.coordinator_id) || null : null;
        await conn.execute(
          `INSERT INTO current_location (event_id, house_id, latitude, longitude, live_status, note, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)))
           ON DUPLICATE KEY UPDATE
             house_id = VALUES(house_id),
             latitude = VALUES(latitude),
             longitude = VALUES(longitude),
             live_status = VALUES(live_status),
             note = VALUES(note),
             updated_by = VALUES(updated_by),
             updated_at = VALUES(updated_at)`,
          [
            eventId,
            houseId,
            typeof cur.latitude === 'number' ? cur.latitude : null,
            typeof cur.longitude === 'number' ? cur.longitude : null,
            mapLegacyLiveStatus(cur.status),
            cur.note || null,
            coordId,
            toUtcMysqlDatetime(cur.updated_at)
          ]
        );
      }

      // 5. Posts
      for (const p of raw.posts || []) {
        const uid = userIdMap.get(p.user_id);
        if (!uid) continue;
        await conn.execute(
          `INSERT IGNORE INTO community_posts (legacy_id, event_id, user_id, message, latitude, longitude, has_location, is_pickup_tag, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', COALESCE(?, CURRENT_TIMESTAMP(3)))`,
          [
            p.id || null,
            eventId,
            uid,
            String(p.message || ''),
            typeof p.latitude === 'number' ? p.latitude : null,
            typeof p.longitude === 'number' ? p.longitude : null,
            p.has_location ? 1 : 0,
            p.is_pickup_tag ? 1 : 0,
            toUtcMysqlDatetime(p.created_at)
          ]
        );
        stats.posts += 1;
      }

      // 6. Pickups
      for (const pk of raw.pickupRequests || []) {
        const uid = userIdMap.get(pk.user_id);
        if (!uid) continue;
        await conn.execute(
          `INSERT IGNORE INTO pickup_requests (legacy_id, event_id, requested_by, people_count, message, latitude, longitude, has_location, status, handled_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)))`,
          [
            pk.id || null,
            eventId,
            uid,
            Math.max(1, Math.min(30, Number(pk.people_count) || 1)),
            String(pk.message || '').slice(0, 400),
            typeof pk.latitude === 'number' ? pk.latitude : null,
            typeof pk.longitude === 'number' ? pk.longitude : null,
            pk.has_location ? 1 : 0,
            mapLegacyPickupStatus(pk.status),
            pk.handled_by ? userIdMap.get(pk.handled_by) || null : null,
            toUtcMysqlDatetime(pk.created_at)
          ]
        );
        stats.pickups += 1;
      }

      // 7. Announcements
      for (const a of raw.announcements || []) {
        await conn.execute(
          `INSERT IGNORE INTO announcements (legacy_id, event_id, message, priority, status, is_pinned, created_by, published_at, created_at)
           VALUES (?, ?, ?, 'IMPORTANT', 'PUBLISHED', ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)), COALESCE(?, CURRENT_TIMESTAMP(3)))`,
          [
            a.id || null,
            eventId,
            String(a.message || ''),
            a.is_pinned ? 1 : 0,
            a.created_by ? userIdMap.get(a.created_by) || null : null,
            toUtcMysqlDatetime(a.created_at),
            toUtcMysqlDatetime(a.created_at)
          ]
        );
        stats.announcements += 1;
      }

      // 8. Activity Logs
      for (const log of raw.activityLogs || []) {
        await conn.execute(
          `INSERT INTO activity_logs (event_id, user_id, actor_name, action, house_id, house_name, location_label, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)))`,
          [
            eventId,
            log.user_id ? userIdMap.get(log.user_id) || null : null,
            String(log.coordinatorName || 'Coordinator').slice(0, 100),
            String(log.action || 'Updated').slice(0, 160),
            log.house_id ? houseIdMap.get(log.house_id) || null : null,
            log.houseName ? String(log.houseName).slice(0, 150) : null,
            log.locationLabel ? String(log.locationLabel).slice(0, 200) : null,
            log.status ? String(log.status).slice(0, 64) : null,
            toUtcMysqlDatetime(log.created_at)
          ]
        );
        stats.activityLogs += 1;
      }
    });

    console.log('JSON -> MySQL migration completed successfully:');
    console.log(`Users migrated: ${stats.users}`);
    console.log(`Houses migrated: ${stats.houses}`);
    console.log(`Schedules migrated: ${stats.schedules}`);
    console.log(`Posts migrated: ${stats.posts}`);
    console.log(`Pickup requests migrated: ${stats.pickups}`);
    console.log(`Announcements migrated: ${stats.announcements}`);
    console.log(`Activity logs migrated: ${stats.activityLogs}`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('JSON migration failed:', err.message);
  process.exit(1);
});
