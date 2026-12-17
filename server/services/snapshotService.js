const { formatMysqlTime12h } = require('../utils/time');

function getDateKeysInTimezone(timezone = 'Asia/Kolkata') {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const now = new Date();
  const today = fmt.format(now);
  const tomorrow = fmt.format(new Date(now.getTime() + 86400000));
  return { today, tomorrow };
}

function toIso(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val).includes('T') ? val : `${String(val).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
}

function toScheduleDisplayStatus(enumStatus) {
  const map = {
    SCHEDULED: 'Scheduled',
    CURRENT: 'Current',
    COMPLETED: 'Completed',
    SKIPPED: 'Skipped',
    RESCHEDULED: 'Rescheduled'
  };
  return map[enumStatus] || enumStatus;
}

function sanitizeHouseRow(row, includePrivate = false) {
  if (!row) return null;
  const base = {
    id: Number(row.id),
    event_id: row.event_id ? Number(row.event_id) : null,
    name: row.name,
    hostName: row.host_name || row.hostName || '',
    address: row.address,
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    mapsUrl: row.google_maps_url || row.mapsUrl || '',
    status: row.status || 'ACTIVE',
    created_at: toIso(row.created_at)
  };
  if (includePrivate) {
    base.contact = row.contact_number || row.contact || '';
    base.notes = row.notes || '';
  }
  return base;
}

async function getActiveEventRow(db, eventId = null, timezone = 'Asia/Kolkata') {
  if (eventId) {
    const rows = await db.query('SELECT * FROM carol_events WHERE id = ? LIMIT 1', [Number(eventId)]);
    if (rows.length) return rows[0];
  }
  const { today } = getDateKeysInTimezone(timezone);
  const rows = await db.query(
    `SELECT * FROM carol_events
     ORDER BY
       CASE status WHEN 'LIVE' THEN 1 WHEN 'PAUSED' THEN 2 ELSE 3 END ASC,
       CASE WHEN event_date = ? THEN 1 WHEN event_date > ? THEN 2 ELSE 3 END ASC,
       CASE WHEN event_date > ? THEN event_date ELSE NULL END ASC,
       CASE WHEN event_date < ? THEN event_date ELSE NULL END DESC,
       id DESC
     LIMIT 1`,
    [today, today, today, today]
  );
  return rows[0] || null;
}

async function loadCoreState(db, config) {
  const settingsRows = await db.query('SELECT setting_key, setting_value, is_public FROM settings');
  const settingsMap = new Map(settingsRows.map((s) => [s.setting_key, s]));
  const timezone = settingsMap.get('timezone')?.setting_value || config.timezone || 'Asia/Kolkata';
  const { today, tomorrow } = getDateKeysInTimezone(timezone);

  const eventRow = await getActiveEventRow(db, null, timezone);
  const eventId = eventRow ? Number(eventRow.id) : null;

  const currentRows = eventId
    ? await db.query(
        `SELECT cl.*,
                h.id AS h_id, h.event_id AS h_event_id, h.name AS h_name, h.host_name AS h_host_name,
                h.address AS h_address, h.contact_number AS h_contact_number,
                h.latitude AS h_latitude, h.longitude AS h_longitude,
                h.google_maps_url AS h_google_maps_url, h.notes AS h_notes, h.status AS h_status,
                h.created_at AS h_created_at,
                u.name AS coordinator_name
         FROM current_location cl
         LEFT JOIN houses h ON h.id = cl.house_id AND h.deleted_at IS NULL
         LEFT JOIN users u ON u.id = cl.updated_by
         WHERE cl.event_id = ?
         LIMIT 1`,
        [eventId]
      )
    : [];

  const houseRows = await db.query(
    `SELECT * FROM houses
     WHERE deleted_at IS NULL AND status = 'ACTIVE'
     ORDER BY id ASC`
  );

  const scheduleRows = eventId
    ? await db.query(
        `SELECT cs.*,
                h.name AS h_name, h.host_name AS h_host_name, h.address AS h_address,
                h.contact_number AS h_contact_number, h.latitude AS h_latitude,
                h.longitude AS h_longitude, h.google_maps_url AS h_google_maps_url,
                h.notes AS h_notes, h.status AS h_status, h.created_at AS h_created_at
         FROM carol_schedules cs
         INNER JOIN houses h ON h.id = cs.house_id AND h.deleted_at IS NULL
         WHERE cs.event_id = ?
         ORDER BY cs.scheduled_date ASC, cs.sequence_number ASC, cs.id ASC`,
        [eventId]
      )
    : [];

  const postRows = await db.query(
    `SELECT cp.*, u.name AS user_name,
            COALESCE(MAX(CASE r.code
              WHEN 'ADMIN' THEN 'admin'
              WHEN 'COORDINATOR' THEN 'coordinator'
              ELSE 'user'
            END), 'user') AS user_role
     FROM community_posts cp
     INNER JOIN users u ON u.id = cp.user_id AND u.deleted_at IS NULL
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE cp.deleted_at IS NULL AND cp.status = 'ACTIVE'
     GROUP BY cp.id
     ORDER BY cp.created_at DESC
     LIMIT 60`
  );

  const pickupRows = await db.query(
    `SELECT pr.*, u.name AS requester_name, h.name AS handler_name
     FROM pickup_requests pr
     INNER JOIN users u ON u.id = pr.requested_by AND u.deleted_at IS NULL
     LEFT JOIN users h ON h.id = pr.handled_by
     ORDER BY
       CASE WHEN pr.status IN ('REQUESTED', 'ACCEPTED', 'IN_PROGRESS') THEN 0 ELSE 1 END ASC,
       pr.created_at DESC
     LIMIT 50`
  );

  const announcementRows = await db.query(
    `SELECT a.*, u.name AS created_by_name
     FROM announcements a
     LEFT JOIN users u ON u.id = a.created_by
     WHERE a.deleted_at IS NULL
       AND a.status = 'PUBLISHED'
       AND (a.expires_at IS NULL OR a.expires_at > UTC_TIMESTAMP(3))
     ORDER BY a.is_pinned DESC, a.created_at DESC
     LIMIT 25`
  );

  const activityRows = await db.query(
    `SELECT * FROM activity_logs
     ORDER BY created_at DESC, id DESC
     LIMIT 40`
  );

  const coordinatorCountRows = await db.query(
    `SELECT COUNT(DISTINCT u.id) AS cnt
     FROM users u
     INNER JOIN user_roles ur ON ur.user_id = u.id
     INNER JOIN roles r ON r.id = ur.role_id
     WHERE r.code = 'COORDINATOR' AND u.deleted_at IS NULL AND u.is_active = 1 AND u.status = 'ACTIVE'`
  );

  return {
    timezone,
    today,
    tomorrow,
    settingsMap,
    eventRow,
    currentRow: currentRows[0] || null,
    houseRows,
    scheduleRows,
    postRows,
    pickupRows,
    announcementRows,
    activityRows,
    coordinatorCount: Number(coordinatorCountRows[0]?.cnt || 0)
  };
}

function shapeSnapshot(core, { includePrivateHouse = false, currentUser = null }) {
  const {
    timezone,
    today,
    tomorrow,
    settingsMap,
    eventRow,
    currentRow,
    houseRows,
    scheduleRows,
    postRows,
    pickupRows,
    announcementRows,
    activityRows,
    coordinatorCount
  } = core;

  const isStaff =
    currentUser && (currentUser.role === 'coordinator' || currentUser.role === 'admin');

  const houses = houseRows.map((h) => sanitizeHouseRow(h, includePrivateHouse));

  const formatSchedule = (row) => ({
    id: Number(row.id),
    event_id: Number(row.event_id),
    house_id: Number(row.house_id),
    date: row.scheduled_date,
    planned_time: formatMysqlTime12h(row.planned_start_time),
    planned_time_24h: String(row.planned_start_time || '').slice(0, 5),
    sequence: Number(row.sequence_number),
    status: toScheduleDisplayStatus(row.status),
    statusCode: row.status,
    completed_at: toIso(row.completed_at),
    skip_reason: row.skip_reason || null,
    reschedule_reason: row.reschedule_reason || null,
    house: sanitizeHouseRow(
      {
        id: row.house_id,
        event_id: row.event_id,
        name: row.h_name,
        host_name: row.h_host_name,
        address: row.h_address,
        contact_number: row.h_contact_number,
        latitude: row.h_latitude,
        longitude: row.h_longitude,
        google_maps_url: row.h_google_maps_url,
        notes: row.h_notes,
        status: row.h_status,
        created_at: row.h_created_at
      },
      includePrivateHouse
    )
  });

  const allSchedules = scheduleRows.map(formatSchedule);
  const todaySchedules = allSchedules.filter((s) => s.date === today);
  const tomorrowSchedules = allSchedules.filter((s) => s.date === tomorrow);
  const futureSchedules = allSchedules.filter((s) => s.date > tomorrow);

  const currentHouse =
    currentRow && currentRow.h_id
      ? sanitizeHouseRow(
          {
            id: currentRow.h_id,
            event_id: currentRow.h_event_id,
            name: currentRow.h_name,
            host_name: currentRow.h_host_name,
            address: currentRow.h_address,
            contact_number: currentRow.h_contact_number,
            latitude: currentRow.h_latitude,
            longitude: currentRow.h_longitude,
            google_maps_url: currentRow.h_google_maps_url,
            notes: currentRow.h_notes,
            status: currentRow.h_status,
            created_at: currentRow.h_created_at
          },
          includePrivateHouse
        )
      : null;

  const activeEvent = eventRow
    ? {
        id: Number(eventRow.id),
        name: eventRow.name,
        description: eventRow.description || '',
        area_label: eventRow.area_label || settingsMap.get('area_label')?.setting_value || '',
        event_date: eventRow.event_date,
        start_time: eventRow.start_time,
        end_time: eventRow.end_time || null,
        timezone: eventRow.timezone || timezone,
        status: eventRow.status,
        pause_reason: eventRow.pause_reason || null,
        cancel_reason: eventRow.cancel_reason || null,
        active_participant_count: Number(eventRow.active_participant_count || 0)
      }
    : null;

  const currentLocation = {
    event_id: activeEvent?.id || null,
    schedule_id: currentRow?.schedule_id ? Number(currentRow.schedule_id) : null,
    house_id: currentRow?.house_id ? Number(currentRow.house_id) : null,
    coordinator_id: currentRow?.updated_by ? Number(currentRow.updated_by) : null,
    coordinatorName: currentRow?.coordinator_name || 'Coordinator',
    latitude:
      currentRow?.latitude !== null && currentRow?.latitude !== undefined
        ? Number(currentRow.latitude)
        : currentHouse?.latitude ?? null,
    longitude:
      currentRow?.longitude !== null && currentRow?.longitude !== undefined
        ? Number(currentRow.longitude)
        : currentHouse?.longitude ?? null,
    status: currentRow?.live_status || 'STARTING SOON',
    note: currentRow?.note || '',
    updated_at: toIso(currentRow?.updated_at) || new Date().toISOString(),
    house: currentHouse
  };

  const posts = postRows.map((p) => ({
    id: Number(p.id),
    user_id: Number(p.user_id),
    userName: p.user_name,
    userRole: p.user_role,
    message: p.message,
    latitude: p.latitude !== null && p.latitude !== undefined ? Number(p.latitude) : null,
    longitude: p.longitude !== null && p.longitude !== undefined ? Number(p.longitude) : null,
    has_location: Boolean(p.has_location),
    is_pickup_tag: Boolean(p.is_pickup_tag),
    status: p.status,
    created_at: toIso(p.created_at)
  }));

  const pickupRequests = pickupRows.map((r) => {
    const canViewPickupCoords = isStaff || (currentUser && Number(currentUser.id) === Number(r.requested_by));
    return {
      id: Number(r.id),
      user_id: Number(r.requested_by),
      userName: r.requester_name,
      people_count: Number(r.people_count),
      message: r.message,
      has_location: Boolean(r.has_location),
      latitude:
        canViewPickupCoords && r.latitude !== null && r.latitude !== undefined
          ? Number(r.latitude)
          : null,
      longitude:
        canViewPickupCoords && r.longitude !== null && r.longitude !== undefined
          ? Number(r.longitude)
          : null,
      locationRestricted: Boolean(r.has_location) && !canViewPickupCoords,
      status: r.status,
      handled_by: r.handled_by ? Number(r.handled_by) : null,
      handledByName: r.handler_name || null,
      handled_at: toIso(r.handled_at),
      created_at: toIso(r.created_at)
    };
  });

  const announcements = announcementRows.map((a) => ({
    id: Number(a.id),
    title: a.title || '',
    message: a.message,
    priority: a.priority,
    status: a.status,
    is_pinned: Boolean(a.is_pinned),
    created_by: a.created_by ? Number(a.created_by) : null,
    createdByName: a.created_by_name || 'Coordinator',
    published_at: toIso(a.published_at),
    expires_at: toIso(a.expires_at),
    created_at: toIso(a.created_at)
  }));

  const activityLogs = activityRows.map((l) => ({
    id: Number(l.id),
    user_id: l.user_id ? Number(l.user_id) : null,
    coordinatorName: l.actor_name,
    coordinator_name: l.actor_name,
    action: l.action,
    house_id: l.house_id ? Number(l.house_id) : null,
    houseName: l.house_name || '',
    house_name: l.house_name || '',
    locationLabel: l.location_label || '',
    location_label: l.location_label || '',
    status: l.status || '',
    created_at: toIso(l.created_at)
  }));

  return {
    today,
    tomorrow,
    timezone,
    serverTime: new Date().toISOString(),
    settings: {
      churchName: settingsMap.get('church_name')?.setting_value || "The Potter's Church",
      carolGroupName: settingsMap.get('carol_group_name')?.setting_value || 'Christmas Carols Live',
      groupName: settingsMap.get('carol_group_name')?.setting_value || 'Christmas Carols Live',
      area: settingsMap.get('area_label')?.setting_value || activeEvent?.area_label || '',
      timezone,
      activeParticipantCount: activeEvent?.active_participant_count || 0
    },
    activeEvent,
    currentLocation,
    houses,
    todaySchedules,
    tomorrowSchedules,
    futureSchedules,
    allSchedules,
    schedules: allSchedules,
    posts,
    pickupRequests,
    announcements,
    activityLogs,
    meta: {
      coordinatorCount,
      maxCoordinators: Number(settingsMap.get('max_coordinators')?.setting_value || 5),
      pendingPickups: pickupRequests.filter((p) => ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'].includes(p.status)).length
    }
  };
}

async function buildPublicSnapshot(db, currentUser = null, config = {}) {
  const core = await loadCoreState(db, config);
  const canViewPrivateHouse = Boolean(
    currentUser && (currentUser.role === 'coordinator' || currentUser.role === 'admin')
  );
  return shapeSnapshot(core, { includePrivateHouse: canViewPrivateHouse, currentUser });
}

async function buildCoordinatorSnapshot(db, currentUser, config = {}) {
  const core = await loadCoreState(db, config);
  const base = shapeSnapshot(core, { includePrivateHouse: true, currentUser });
  const [reportsRows, draftAnnouncements] = await Promise.all([
    db.query("SELECT COUNT(*) AS openReports FROM community_post_reports WHERE status = 'OPEN'"),
    db.query(
      `SELECT a.*, u.name AS created_by_name
       FROM announcements a
       LEFT JOIN users u ON u.id = a.created_by
       WHERE a.deleted_at IS NULL
       ORDER BY a.is_pinned DESC, a.created_at DESC
       LIMIT 40`
    )
  ]);

  return {
    ...base,
    coordinatorAccess: true,
    openReportsCount: Number(reportsRows[0]?.openReports || 0),
    manageAnnouncements: draftAnnouncements.map((a) => ({
      id: Number(a.id),
      title: a.title || '',
      message: a.message,
      priority: a.priority,
      status: a.status,
      is_pinned: Boolean(a.is_pinned),
      createdByName: a.created_by_name || 'Coordinator',
      expires_at: toIso(a.expires_at),
      created_at: toIso(a.created_at)
    }))
  };
}

async function buildAdminSnapshot(db, currentUser, config = {}) {
  const coordSnap = await buildCoordinatorSnapshot(db, currentUser, config);
  const [eventsRows, archivedHousesRows, reportRows, moderatedPostRows, auditRows] = await Promise.all([
    db.query('SELECT * FROM carol_events ORDER BY event_date DESC, id DESC LIMIT 20'),
    db.query("SELECT * FROM houses WHERE deleted_at IS NOT NULL OR status = 'ARCHIVED' ORDER BY updated_at DESC LIMIT 40"),
    db.query(
      `SELECT r.*, cp.message AS post_message, cp.status AS post_status,
              rep.name AS reporter_name, author.name AS author_name
       FROM community_post_reports r
       INNER JOIN community_posts cp ON cp.id = r.post_id
       INNER JOIN users rep ON rep.id = r.reported_by
       INNER JOIN users author ON author.id = cp.user_id
       ORDER BY FIELD(r.status, 'OPEN', 'REVIEWED', 'DISMISSED'), r.created_at DESC
       LIMIT 50`
    ),
    db.query(
      `SELECT cp.*, u.name AS user_name
       FROM community_posts cp
       INNER JOIN users u ON u.id = cp.user_id
       WHERE cp.deleted_at IS NULL AND cp.status IN ('HIDDEN', 'DELETED')
       ORDER BY cp.moderated_at DESC, cp.created_at DESC
       LIMIT 30`
    ),
    db.query(
      `SELECT al.*, u.name AS actor_name
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_id
       ORDER BY al.created_at DESC, al.id DESC
       LIMIT 80`
    )
  ]);

  return {
    ...coordSnap,
    adminAccess: true,
    archivedHouses: archivedHousesRows.map((h) => sanitizeHouseRow(h, true)),
    events: eventsRows.map((e) => ({
      ...e,
      id: Number(e.id),
      active_participant_count: Number(e.active_participant_count || 0),
      created_at: toIso(e.created_at),
      updated_at: toIso(e.updated_at)
    })),
    postReports: reportRows.map((r) => ({
      id: Number(r.id),
      post_id: Number(r.post_id),
      postMessage: r.post_message,
      postStatus: r.post_status,
      authorName: r.author_name,
      reporterName: r.reporter_name,
      reason: r.reason,
      status: r.status,
      created_at: toIso(r.created_at)
    })),
    moderatedPosts: moderatedPostRows.map((p) => ({
      id: Number(p.id),
      userName: p.user_name,
      message: p.message,
      status: p.status,
      moderation_note: p.moderation_note || '',
      moderated_at: toIso(p.moderated_at),
      created_at: toIso(p.created_at)
    })),
    auditLogs: auditRows.map((a) => ({
      id: Number(a.id),
      actor_id: a.actor_id ? Number(a.actor_id) : null,
      actorName: a.actor_name || 'System',
      action: a.action,
      entity_type: a.entity_type,
      entity_id: a.entity_id,
      metadata: a.metadata_json,
      ip_address: a.ip_address,
      created_at: toIso(a.created_at)
    }))
  };
}

async function buildSnapshotForUser(db, currentUser, config) {
  if (currentUser?.role === 'admin') {
    return buildAdminSnapshot(db, currentUser, config);
  }
  if (currentUser?.role === 'coordinator') {
    return buildCoordinatorSnapshot(db, currentUser, config);
  }
  return buildPublicSnapshot(db, currentUser, config);
}

module.exports = {
  getDateKeysInTimezone,
  buildPublicSnapshot,
  buildCoordinatorSnapshot,
  buildAdminSnapshot,
  buildSnapshotForUser,
  sanitizeHouseRow,
  getActiveEventRow
};
