async function recordActivity(connOrDb, entry) {
  const exec = connOrDb.execute ? connOrDb : connOrDb.pool;
  await exec.execute(
    `INSERT INTO activity_logs (event_id, user_id, actor_name, action, house_id, house_name, location_label, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.eventId || null,
      entry.userId || null,
      String(entry.actorName || 'Coordinator').slice(0, 100),
      String(entry.action || '').slice(0, 160),
      entry.houseId || null,
      entry.houseName ? String(entry.houseName).slice(0, 150) : null,
      entry.locationLabel ? String(entry.locationLabel).slice(0, 200) : null,
      entry.status ? String(entry.status).slice(0, 64) : null
    ]
  );
}

async function recordAudit(connOrDb, entry, logger = null) {
  const exec = connOrDb.execute ? connOrDb : connOrDb.pool;
  const ip = entry.req ? String(entry.req.ip || '').slice(0, 64) : null;
  const ua = entry.req ? String(entry.req.get('user-agent') || '').slice(0, 255) : null;

  await exec.execute(
    `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata_json, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.actorId || null,
      String(entry.action).slice(0, 100),
      String(entry.entityType).slice(0, 64),
      entry.entityId !== undefined && entry.entityId !== null ? String(entry.entityId).slice(0, 64) : null,
      entry.metadata ? JSON.stringify(entry.metadata) : null,
      ip,
      ua
    ]
  );

  logger?.audit(entry.action, {
    requestId: entry.req?.requestId,
    actorId: entry.actorId || null,
    entityType: entry.entityType,
    entityId: entry.entityId || null,
    metadata: entry.metadata || null
  });
}

module.exports = {
  recordActivity,
  recordAudit
};
