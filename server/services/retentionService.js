async function runRetentionCleanup(db, config, logger) {
  try {
    // 1. Scrub old temporary pickup GPS coordinates while keeping request history
    const [gpsRes] = await db.pool.execute(
      `UPDATE pickup_requests
       SET latitude = NULL, longitude = NULL, has_location = 0, location_cleared_at = UTC_TIMESTAMP(3)
       WHERE has_location = 1
         AND (
           (status IN ('COMPLETED', 'CANCELLED') AND updated_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? DAY))
           OR created_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? DAY)
         )`,
      [config.retention.gpsDays, config.retention.pickupDays]
    );

    // 2. Mark expired announcements
    const [annRes] = await db.pool.execute(
      `UPDATE announcements
       SET status = 'EXPIRED'
       WHERE status = 'PUBLISHED' AND expires_at IS NOT NULL AND expires_at < UTC_TIMESTAMP(3)`
    );

    // 3. Purge old expired/revoked refresh tokens & idempotency keys
    await db.pool.execute(
      `DELETE FROM refresh_tokens
       WHERE expires_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? DAY)
          OR (revoked_at IS NOT NULL AND revoked_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 7 DAY))`,
      [config.retention.refreshTokenDays]
    );

    await db.pool.execute(
      `DELETE FROM idempotency_keys WHERE expires_at < UTC_TIMESTAMP(3)`
    );

    if ((gpsRes?.affectedRows || 0) > 0 || (annRes?.affectedRows || 0) > 0) {
      logger?.info('Data retention cleanup executed', {
        scrubbedPickupGps: gpsRes?.affectedRows || 0,
        expiredAnnouncements: annRes?.affectedRows || 0
      });
    }
  } catch (err) {
    logger?.warn('Retention cleanup skipped/failed', { error: err.message });
  }
}

module.exports = { runRetentionCleanup };
