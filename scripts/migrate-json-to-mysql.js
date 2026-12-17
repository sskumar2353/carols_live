require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { loadConfig } = require('../server/config/env');
const { createDatabasePool } = require('../server/db/pool');
const { normalizeMobile } = require('../server/auth');
const { parsePlannedTimeToMysqlTime } = require('../server/utils/time');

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

async function migrateJsonFile(jsonPath, db, config) {
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`JSON source file not found: ${jsonPath}`);
  }

  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const report = {
    sourceCounts: {
      users: Array.isArray(raw.users) ? raw.users.length : 0,
      houses: Array.isArray(raw.houses) ? raw.houses.length : 0,
      events: 1,
      schedules: Array.isArray(raw.schedules) ? raw.schedules.length : 0,
      posts: Array.isArray(raw.posts) ? raw.posts.length : 0,
      pickupRequests: Array.isArray(raw.pickupRequests) ? raw.pickupRequests.length : 0,
      announcements: Array.isArray(raw.announcements) ? raw.announcements.length : 0,
      activityLogs: Array.isArray(raw.activityLogs) ? raw.activityLogs.length : 0
    },
    migrated: {
      users: 0,
      houses: 0,
      events: 0,
      schedules: 0,
      posts: 0,
      pickupRequests: 0,
      announcements: 0,
      activityLogs: 0
    },
    destinationCounts: {},
    skipped: [],
    failed: []
  };

  await db.withTransaction(async (conn) => {
    const [roleRows] = await conn.execute('SELECT id, code FROM roles');
    const roleMap = new Map(roleRows.map((r) => [r.code, r.id]));

    let [events] = await conn.execute('SELECT id FROM carol_events ORDER BY id ASC LIMIT 1');
    let eventId;
    if (events.length) {
      eventId = events[0].id;
    } else {
      const [evRes] = await conn.execute(
        `INSERT INTO carol_events (name, area_label, event_date, start_time, timezone, status, active_participant_count)
         VALUES (?, ?, CURRENT_DATE(), '18:30:00', ?, 'UPCOMING', ?)`,
        [
          raw.settings?.carolGroupName || raw.settings?.groupName || config.carolGroupName,
          raw.settings?.area || config.churchArea,
          config.timezone,
          Number(raw.settings?.activeParticipantCount ?? raw.settings?.participantCount) || 0
        ]
      );
      eventId = evRes.insertId;
      report.migrated.events += 1;
    }

    // 1. Users
    const userIdMap = new Map();
    for (const u of raw.users || []) {
      const mobile = normalizeMobile(u.mobile);
      if (!mobile || mobile.length < 7) {
        report.skipped.push({ entity: 'user', legacyId: u.id, reason: 'Invalid or missing mobile number' });
        continue;
      }
      const [existing] = await conn.execute('SELECT id FROM users WHERE mobile = ? LIMIT 1', [mobile]);
      const roleCode = String(u.role || 'user').toUpperCase();
      const roleId = roleMap.get(roleCode) || roleMap.get('USER');

      if (existing.length) {
        const existingId = existing[0].id;
        userIdMap.set(u.id, existingId);
        report.skipped.push({ entity: 'user', legacyId: u.id, reason: `Duplicate mobile (${mobile}) mapped to user #${existingId}` });
        continue;
      }

      let passwordHash = u.passcodeHash || null;
      if (!passwordHash && (roleCode === 'ADMIN' || roleCode === 'COORDINATOR')) {
        passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
      }

      const [res] = await conn.execute(
        `INSERT INTO users (legacy_id, name, mobile, password_hash, status, is_active, joined_carols, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)))`,
        [
          u.id || null,
          String(u.name || 'Member').trim().slice(0, 100),
          mobile,
          passwordHash,
          u.active === false ? 'INACTIVE' : 'ACTIVE',
          u.active === false ? 0 : 1,
          u.joinedCarols ? 1 : 0,
          toUtcMysqlDatetime(u.created_at)
        ]
      );
      const newId = res.insertId;
      userIdMap.set(u.id, newId);
      await conn.execute('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', [newId, roleId]);
      report.migrated.users += 1;
    }

    // 2. Houses
    const houseIdMap = new Map();
    for (const h of raw.houses || []) {
      if (!h.name || !h.address) {
        report.skipped.push({ entity: 'house', legacyId: h.id, reason: 'Missing name or address' });
        continue;
      }
      const [existing] = h.id
        ? await conn.execute('SELECT id FROM houses WHERE legacy_id = ? LIMIT 1', [h.id])
        : [[]];
      if (existing.length) {
        houseIdMap.set(h.id, existing[0].id);
        report.skipped.push({ entity: 'house', legacyId: h.id, reason: 'Already migrated' });
        continue;
      }
      const lat = typeof h.latitude === 'number' && h.latitude >= -90 && h.latitude <= 90 ? h.latitude : null;
      const lng = typeof h.longitude === 'number' && h.longitude >= -180 && h.longitude <= 180 ? h.longitude : null;
      const [res] = await conn.execute(
        `INSERT INTO houses (legacy_id, event_id, name, host_name, address, contact_number, latitude, longitude, google_maps_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)))`,
        [
          h.id || null,
          eventId,
          String(h.name).trim().slice(0, 150),
          String(h.hostName || h.name).trim().slice(0, 120),
          String(h.address).trim().slice(0, 500),
          h.contact ? String(h.contact).trim().slice(0, 25) : null,
          lat,
          lng,
          h.mapsUrl ? String(h.mapsUrl).trim().slice(0, 500) : null,
          toUtcMysqlDatetime(h.created_at)
        ]
      );
      if (h.id) houseIdMap.set(h.id, res.insertId);
      report.migrated.houses += 1;
    }

    // 3. Schedules
    const scheduleIdMap = new Map();
    let currentAssigned = false;
    for (const s of raw.schedules || []) {
      const mappedHouseId = houseIdMap.get(s.house_id);
      if (!mappedHouseId) {
        report.skipped.push({ entity: 'schedule', legacyId: s.id, reason: `Missing mapped house ${s.house_id}` });
        continue;
      }
      const [existing] = s.id
        ? await conn.execute('SELECT id FROM carol_schedules WHERE legacy_id = ? LIMIT 1', [s.id])
        : [[]];
      if (existing.length) {
        scheduleIdMap.set(s.id, existing[0].id);
        report.skipped.push({ entity: 'schedule', legacyId: s.id, reason: 'Already migrated' });
        continue;
      }

      const parsedTime = parsePlannedTimeToMysqlTime(s.planned_time || '19:00:00') || '19:00:00';
      let status = mapLegacyScheduleStatus(s.status);
      if (status === 'CURRENT') {
        if (currentAssigned) status = 'SCHEDULED';
        else currentAssigned = true;
      }
      const [res] = await conn.execute(
        `INSERT INTO carol_schedules (legacy_id, event_id, house_id, scheduled_date, planned_start_time, sequence_number, status, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          s.id || null,
          eventId,
          mappedHouseId,
          s.date || new Date().toISOString().slice(0, 10),
          parsedTime,
          Math.max(1, Number(s.sequence) || 1),
          status,
          toUtcMysqlDatetime(s.completed_at)
        ]
      );
      if (s.id) scheduleIdMap.set(s.id, res.insertId);
      report.migrated.schedules += 1;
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

    // 5. Community Posts
    for (const p of raw.posts || []) {
      const uid = userIdMap.get(p.user_id);
      if (!uid || !p.message) {
        report.skipped.push({ entity: 'post', legacyId: p.id, reason: 'Orphaned user or empty message' });
        continue;
      }
      const [existing] = p.id
        ? await conn.execute('SELECT id FROM community_posts WHERE legacy_id = ? LIMIT 1', [p.id])
        : [[]];
      if (existing.length) {
        report.skipped.push({ entity: 'post', legacyId: p.id, reason: 'Already migrated' });
        continue;
      }
      await conn.execute(
        `INSERT INTO community_posts (legacy_id, event_id, user_id, message, latitude, longitude, has_location, is_pickup_tag, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', COALESCE(?, CURRENT_TIMESTAMP(3)))`,
        [
          p.id || null,
          eventId,
          uid,
          String(p.message),
          typeof p.latitude === 'number' ? p.latitude : null,
          typeof p.longitude === 'number' ? p.longitude : null,
          p.has_location ? 1 : 0,
          p.is_pickup_tag ? 1 : 0,
          toUtcMysqlDatetime(p.created_at)
        ]
      );
      report.migrated.posts += 1;
    }

    // 6. Pickup Requests
    for (const pk of raw.pickupRequests || []) {
      const uid = userIdMap.get(pk.user_id);
      if (!uid || !pk.message) {
        report.skipped.push({ entity: 'pickup', legacyId: pk.id, reason: 'Orphaned requester or empty message' });
        continue;
      }
      const [existing] = pk.id
        ? await conn.execute('SELECT id FROM pickup_requests WHERE legacy_id = ? LIMIT 1', [pk.id])
        : [[]];
      if (existing.length) {
        report.skipped.push({ entity: 'pickup', legacyId: pk.id, reason: 'Already migrated' });
        continue;
      }
      await conn.execute(
        `INSERT INTO pickup_requests (legacy_id, event_id, requested_by, people_count, message, latitude, longitude, has_location, status, handled_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)))`,
        [
          pk.id || null,
          eventId,
          uid,
          Math.max(1, Math.min(30, Number(pk.people_count) || 1)),
          String(pk.message).slice(0, 400),
          typeof pk.latitude === 'number' ? pk.latitude : null,
          typeof pk.longitude === 'number' ? pk.longitude : null,
          pk.has_location ? 1 : 0,
          mapLegacyPickupStatus(pk.status),
          pk.handled_by ? userIdMap.get(pk.handled_by) || null : null,
          toUtcMysqlDatetime(pk.created_at)
        ]
      );
      report.migrated.pickupRequests += 1;
    }

    // 7. Announcements
    for (const a of raw.announcements || []) {
      if (!a.message) {
        report.skipped.push({ entity: 'announcement', legacyId: a.id, reason: 'Empty message' });
        continue;
      }
      const [existing] = a.id
        ? await conn.execute('SELECT id FROM announcements WHERE legacy_id = ? LIMIT 1', [a.id])
        : [[]];
      if (existing.length) {
        report.skipped.push({ entity: 'announcement', legacyId: a.id, reason: 'Already migrated' });
        continue;
      }
      await conn.execute(
        `INSERT INTO announcements (legacy_id, event_id, message, priority, status, is_pinned, created_by, published_at, created_at)
         VALUES (?, ?, ?, 'IMPORTANT', 'PUBLISHED', ?, ?, COALESCE(?, CURRENT_TIMESTAMP(3)), COALESCE(?, CURRENT_TIMESTAMP(3)))`,
        [
          a.id || null,
          eventId,
          String(a.message),
          a.is_pinned ? 1 : 0,
          a.created_by ? userIdMap.get(a.created_by) || null : null,
          toUtcMysqlDatetime(a.created_at),
          toUtcMysqlDatetime(a.created_at)
        ]
      );
      report.migrated.announcements += 1;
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
      report.migrated.activityLogs += 1;
    }

    // Validate destination table counts inside same transaction
    const tables = [
      ['users', 'users'],
      ['houses', 'houses'],
      ['events', 'carol_events'],
      ['schedules', 'carol_schedules'],
      ['posts', 'community_posts'],
      ['pickupRequests', 'pickup_requests'],
      ['announcements', 'announcements'],
      ['activityLogs', 'activity_logs']
    ];
    for (const [key, table] of tables) {
      const [cntRows] = await conn.execute(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
      report.destinationCounts[key] = Number(cntRows[0].cnt);
    }
  });

  return report;
}

async function main() {
  const fileArg = process.argv.find((a) => a.startsWith('--file='));
  const jsonPath = fileArg
    ? path.resolve(process.cwd(), fileArg.slice(7))
    : path.join(__dirname, '..', 'data', 'db.json');

  const config = loadConfig(process.env);
  const db = createDatabasePool(config);

  try {
    const report = await migrateJsonFile(jsonPath, db, config);
    console.log('=== JSON -> MySQL Migration Report ===');
    console.log(`Users migrated:           ${report.migrated.users} (dest total: ${report.destinationCounts.users})`);
    console.log(`Houses migrated:          ${report.migrated.houses} (dest total: ${report.destinationCounts.houses})`);
    console.log(`Events migrated:          ${report.migrated.events} (dest total: ${report.destinationCounts.events})`);
    console.log(`Schedules migrated:       ${report.migrated.schedules} (dest total: ${report.destinationCounts.schedules})`);
    console.log(`Posts migrated:           ${report.migrated.posts} (dest total: ${report.destinationCounts.posts})`);
    console.log(`Pickup requests migrated: ${report.migrated.pickupRequests} (dest total: ${report.destinationCounts.pickupRequests})`);
    console.log(`Announcements migrated:   ${report.migrated.announcements} (dest total: ${report.destinationCounts.announcements})`);
    console.log(`Skipped records:          ${report.skipped.length}`);
    console.log(`Failed records:           ${report.failed.length}`);
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('JSON migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = { migrateJsonFile };
