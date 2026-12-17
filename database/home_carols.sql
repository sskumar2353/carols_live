-- =============================================================================
-- Home Carols — Complete MySQL 8.0+ Production Database Bootstrap Script
-- Church: The Potter's Church (Christmas Carols Live)
--
-- Usage:
--   mysql -u root -p < database/home_carols.sql
--
-- Notes:
--   * All DATETIME(3) timestamps are stored in UTC and converted to the
--     configured application timezone (default: Asia/Kolkata) in presentation.
--   * No plaintext or default production admin/coordinator passwords are
--     hardcoded here. After importing this SQL file, configure .env and run:
--       npm run db:bootstrap-admin
-- =============================================================================

CREATE DATABASE IF NOT EXISTS `home_carols`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `home_carols`;

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- -----------------------------------------------------------------------------
-- 1. Schema Migration Registry
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `filename` VARCHAR(255) NOT NULL,
  `applied_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_schema_migrations_filename` (`filename`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 2. Roles & Users (RBAC)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `roles` (
  `id` TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` ENUM('USER', 'COORDINATOR', 'ADMIN') NOT NULL,
  `name` VARCHAR(64) NOT NULL,
  `description` VARCHAR(255) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_roles_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `legacy_id` VARCHAR(64) NULL,
  `name` VARCHAR(100) NOT NULL,
  `mobile` VARCHAR(20) NOT NULL,
  `email` VARCHAR(150) NULL,
  `password_hash` VARCHAR(255) NULL,
  `status` ENUM('ACTIVE', 'INACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `joined_carols` TINYINT(1) NOT NULL DEFAULT 0,
  `failed_login_attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `locked_until` DATETIME(3) NULL,
  `last_login_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `deleted_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_mobile` (`mobile`),
  UNIQUE KEY `uq_users_email` (`email`),
  UNIQUE KEY `uq_users_legacy_id` (`legacy_id`),
  KEY `idx_users_status_active` (`status`, `is_active`),
  KEY `idx_users_deleted_at` (`deleted_at`),
  KEY `idx_users_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_roles` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `role_id` TINYINT UNSIGNED NOT NULL,
  `assigned_by` BIGINT UNSIGNED NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_user_roles_user_role` (`user_id`, `role_id`),
  KEY `idx_user_roles_role` (`role_id`),
  CONSTRAINT `fk_user_roles_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_user_roles_role`
    FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_user_roles_assigned_by`
    FOREIGN KEY (`assigned_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `refresh_tokens` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `family_id` CHAR(36) NOT NULL,
  `user_agent` VARCHAR(255) NULL,
  `ip_address` VARCHAR(64) NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_refresh_tokens_hash` (`token_hash`),
  KEY `idx_refresh_tokens_user_revoked` (`user_id`, `revoked_at`),
  KEY `idx_refresh_tokens_family` (`family_id`),
  KEY `idx_refresh_tokens_expires` (`expires_at`),
  CONSTRAINT `fk_refresh_tokens_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 3. Carol Events, Houses, Schedules & Single-Source Current Location
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `carol_events` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(150) NOT NULL,
  `description` TEXT NULL,
  `area_label` VARCHAR(200) NULL,
  `event_date` DATE NOT NULL,
  `start_time` TIME NOT NULL DEFAULT '18:30:00',
  `end_time` TIME NULL,
  `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  `status` ENUM('UPCOMING', 'LIVE', 'PAUSED', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'UPCOMING',
  `pause_reason` VARCHAR(300) NULL,
  `paused_by` BIGINT UNSIGNED NULL,
  `paused_at` DATETIME(3) NULL,
  `cancel_reason` VARCHAR(300) NULL,
  `cancelled_by` BIGINT UNSIGNED NULL,
  `cancelled_at` DATETIME(3) NULL,
  `active_participant_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_by` BIGINT UNSIGNED NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_carol_events_date_status` (`event_date`, `status`),
  KEY `idx_carol_events_status` (`status`),
  CONSTRAINT `fk_carol_events_paused_by`
    FOREIGN KEY (`paused_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_carol_events_cancelled_by`
    FOREIGN KEY (`cancelled_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_carol_events_created_by`
    FOREIGN KEY (`created_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `houses` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `legacy_id` VARCHAR(64) NULL,
  `event_id` BIGINT UNSIGNED NULL,
  `name` VARCHAR(150) NOT NULL,
  `host_name` VARCHAR(120) NOT NULL,
  `address` VARCHAR(500) NOT NULL,
  `contact_number` VARCHAR(25) NULL,
  `latitude` DECIMAL(9,6) NULL,
  `longitude` DECIMAL(9,6) NULL,
  `google_maps_url` VARCHAR(500) NULL,
  `notes` TEXT NULL,
  `status` ENUM('ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `deleted_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_houses_legacy_id` (`legacy_id`),
  KEY `idx_houses_event_id` (`event_id`),
  KEY `idx_houses_status_deleted` (`status`, `deleted_at`),
  CONSTRAINT `chk_houses_latitude` CHECK (`latitude` IS NULL OR (`latitude` >= -90 AND `latitude` <= 90)),
  CONSTRAINT `chk_houses_longitude` CHECK (`longitude` IS NULL OR (`longitude` >= -180 AND `longitude` <= 180)),
  CONSTRAINT `fk_houses_event`
    FOREIGN KEY (`event_id`) REFERENCES `carol_events` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `carol_schedules` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `legacy_id` VARCHAR(64) NULL,
  `event_id` BIGINT UNSIGNED NOT NULL,
  `house_id` BIGINT UNSIGNED NOT NULL,
  `scheduled_date` DATE NOT NULL,
  `planned_start_time` VARCHAR(32) NOT NULL,
  `sequence_number` INT UNSIGNED NOT NULL DEFAULT 1,
  `status` ENUM('SCHEDULED', 'CURRENT', 'COMPLETED', 'SKIPPED', 'RESCHEDULED') NOT NULL DEFAULT 'SCHEDULED',
  `active_event_guard` BIGINT UNSIGNED GENERATED ALWAYS AS (
    CASE WHEN `status` = 'CURRENT' THEN `event_id` ELSE NULL END
  ) STORED,
  `completed_at` DATETIME(3) NULL,
  `completed_by` BIGINT UNSIGNED NULL,
  `skip_reason` VARCHAR(300) NULL,
  `skipped_by` BIGINT UNSIGNED NULL,
  `skipped_at` DATETIME(3) NULL,
  `reschedule_reason` VARCHAR(300) NULL,
  `rescheduled_by` BIGINT UNSIGNED NULL,
  `rescheduled_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_schedules_legacy_id` (`legacy_id`),
  UNIQUE KEY `uq_one_current_schedule_per_event` (`active_event_guard`),
  KEY `idx_schedules_event_id` (`event_id`),
  KEY `idx_schedules_house_id` (`house_id`),
  KEY `idx_schedules_date` (`scheduled_date`),
  KEY `idx_schedules_status` (`status`),
  KEY `idx_schedules_event_date_seq` (`event_id`, `scheduled_date`, `sequence_number`),
  CONSTRAINT `fk_schedules_event`
    FOREIGN KEY (`event_id`) REFERENCES `carol_events` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_schedules_house`
    FOREIGN KEY (`house_id`) REFERENCES `houses` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_schedules_completed_by`
    FOREIGN KEY (`completed_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_schedules_skipped_by`
    FOREIGN KEY (`skipped_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_schedules_rescheduled_by`
    FOREIGN KEY (`rescheduled_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `current_location` (
  `event_id` BIGINT UNSIGNED NOT NULL,
  `schedule_id` BIGINT UNSIGNED NULL,
  `house_id` BIGINT UNSIGNED NULL,
  `latitude` DECIMAL(9,6) NULL,
  `longitude` DECIMAL(9,6) NULL,
  `live_status` ENUM('STARTING SOON', 'AT HOUSE', 'MOVING', 'BREAK', 'COMPLETED FOR TODAY') NOT NULL DEFAULT 'STARTING SOON',
  `note` VARCHAR(400) NULL,
  `updated_by` BIGINT UNSIGNED NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`event_id`),
  UNIQUE KEY `uq_current_location_schedule` (`schedule_id`),
  KEY `idx_current_location_house` (`house_id`),
  CONSTRAINT `chk_current_lat` CHECK (`latitude` IS NULL OR (`latitude` >= -90 AND `latitude` <= 90)),
  CONSTRAINT `chk_current_lng` CHECK (`longitude` IS NULL OR (`longitude` >= -180 AND `longitude` <= 180)),
  CONSTRAINT `fk_current_location_event`
    FOREIGN KEY (`event_id`) REFERENCES `carol_events` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_current_location_schedule`
    FOREIGN KEY (`schedule_id`) REFERENCES `carol_schedules` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_current_location_house`
    FOREIGN KEY (`house_id`) REFERENCES `houses` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_current_location_updated_by`
    FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 4. Community Feed, Reports, Pickup Requests & Announcements
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `community_posts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `legacy_id` VARCHAR(64) NULL,
  `event_id` BIGINT UNSIGNED NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `message` TEXT NOT NULL,
  `latitude` DECIMAL(9,6) NULL,
  `longitude` DECIMAL(9,6) NULL,
  `has_location` TINYINT(1) NOT NULL DEFAULT 0,
  `is_pickup_tag` TINYINT(1) NOT NULL DEFAULT 0,
  `status` ENUM('ACTIVE', 'HIDDEN', 'DELETED') NOT NULL DEFAULT 'ACTIVE',
  `moderated_by` BIGINT UNSIGNED NULL,
  `moderation_note` VARCHAR(300) NULL,
  `moderated_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `deleted_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_posts_legacy_id` (`legacy_id`),
  KEY `idx_posts_created_at` (`created_at`),
  KEY `idx_posts_status_created` (`status`, `created_at`),
  KEY `idx_posts_user` (`user_id`),
  CONSTRAINT `chk_posts_lat` CHECK (`latitude` IS NULL OR (`latitude` >= -90 AND `latitude` <= 90)),
  CONSTRAINT `chk_posts_lng` CHECK (`longitude` IS NULL OR (`longitude` >= -180 AND `longitude` <= 180)),
  CONSTRAINT `fk_posts_event`
    FOREIGN KEY (`event_id`) REFERENCES `carol_events` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_posts_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_posts_moderated_by`
    FOREIGN KEY (`moderated_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `community_post_reports` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `post_id` BIGINT UNSIGNED NOT NULL,
  `reported_by` BIGINT UNSIGNED NOT NULL,
  `reason` VARCHAR(300) NOT NULL,
  `status` ENUM('OPEN', 'REVIEWED', 'DISMISSED') NOT NULL DEFAULT 'OPEN',
  `reviewed_by` BIGINT UNSIGNED NULL,
  `reviewed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_post_reports_post_user` (`post_id`, `reported_by`),
  KEY `idx_post_reports_status_created` (`status`, `created_at`),
  CONSTRAINT `fk_post_reports_post`
    FOREIGN KEY (`post_id`) REFERENCES `community_posts` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_post_reports_reporter`
    FOREIGN KEY (`reported_by`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_post_reports_reviewer`
    FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pickup_requests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `legacy_id` VARCHAR(64) NULL,
  `event_id` BIGINT UNSIGNED NULL,
  `requested_by` BIGINT UNSIGNED NOT NULL,
  `people_count` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `message` VARCHAR(400) NOT NULL,
  `latitude` DECIMAL(9,6) NULL,
  `longitude` DECIMAL(9,6) NULL,
  `has_location` TINYINT(1) NOT NULL DEFAULT 0,
  `location_cleared_at` DATETIME(3) NULL,
  `status` ENUM('REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'REQUESTED',
  `handled_by` BIGINT UNSIGNED NULL,
  `handled_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_pickups_legacy_id` (`legacy_id`),
  KEY `idx_pickups_status` (`status`),
  KEY `idx_pickups_created_at` (`created_at`),
  KEY `idx_pickups_status_created` (`status`, `created_at`),
  CONSTRAINT `chk_pickups_people` CHECK (`people_count` >= 1 AND `people_count` <= 30),
  CONSTRAINT `chk_pickups_lat` CHECK (`latitude` IS NULL OR (`latitude` >= -90 AND `latitude` <= 90)),
  CONSTRAINT `chk_pickups_lng` CHECK (`longitude` IS NULL OR (`longitude` >= -180 AND `longitude` <= 180)),
  CONSTRAINT `fk_pickups_event`
    FOREIGN KEY (`event_id`) REFERENCES `carol_events` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_pickups_requested_by`
    FOREIGN KEY (`requested_by`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_pickups_handled_by`
    FOREIGN KEY (`handled_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `announcements` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `legacy_id` VARCHAR(64) NULL,
  `event_id` BIGINT UNSIGNED NULL,
  `title` VARCHAR(160) NULL,
  `message` TEXT NOT NULL,
  `priority` ENUM('NORMAL', 'IMPORTANT', 'URGENT') NOT NULL DEFAULT 'NORMAL',
  `status` ENUM('DRAFT', 'PUBLISHED', 'EXPIRED', 'ARCHIVED') NOT NULL DEFAULT 'PUBLISHED',
  `is_pinned` TINYINT(1) NOT NULL DEFAULT 0,
  `created_by` BIGINT UNSIGNED NULL,
  `published_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `deleted_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_announcements_legacy_id` (`legacy_id`),
  KEY `idx_announcements_status_pin` (`status`, `is_pinned`, `created_at`),
  CONSTRAINT `fk_announcements_event`
    FOREIGN KEY (`event_id`) REFERENCES `carol_events` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_announcements_created_by`
    FOREIGN KEY (`created_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 5. Activity Timeline, Audit Logs, Settings & Concurrency Idempotency
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `activity_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `event_id` BIGINT UNSIGNED NULL,
  `user_id` BIGINT UNSIGNED NULL,
  `actor_name` VARCHAR(100) NOT NULL,
  `action` VARCHAR(160) NOT NULL,
  `house_id` BIGINT UNSIGNED NULL,
  `house_name` VARCHAR(150) NULL,
  `location_label` VARCHAR(200) NULL,
  `status` VARCHAR(64) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_activity_created_at` (`created_at`),
  KEY `idx_activity_actor_created` (`user_id`, `created_at`),
  KEY `idx_activity_event_created` (`event_id`, `created_at`),
  CONSTRAINT `fk_activity_event`
    FOREIGN KEY (`event_id`) REFERENCES `carol_events` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_activity_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_activity_house`
    FOREIGN KEY (`house_id`) REFERENCES `houses` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `actor_id` BIGINT UNSIGNED NULL,
  `action` VARCHAR(100) NOT NULL,
  `entity_type` VARCHAR(64) NOT NULL,
  `entity_id` VARCHAR(64) NULL,
  `metadata_json` JSON NULL,
  `ip_address` VARCHAR(64) NULL,
  `user_agent` VARCHAR(255) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_audit_actor_id` (`actor_id`),
  KEY `idx_audit_created_at` (`created_at`),
  KEY `idx_audit_action_entity` (`action`, `entity_type`),
  CONSTRAINT `fk_audit_actor`
    FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `settings` (
  `setting_key` VARCHAR(100) NOT NULL,
  `setting_value` TEXT NOT NULL,
  `value_type` ENUM('string', 'number', 'boolean', 'json') NOT NULL DEFAULT 'string',
  `is_public` TINYINT(1) NOT NULL DEFAULT 1,
  `description` VARCHAR(255) NULL,
  `updated_by` BIGINT UNSIGNED NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`setting_key`),
  CONSTRAINT `fk_settings_updated_by`
    FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `idempotency_keys` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `idempotency_key` VARCHAR(128) NOT NULL,
  `actor_id` BIGINT UNSIGNED NOT NULL,
  `endpoint` VARCHAR(128) NOT NULL,
  `response_status` SMALLINT UNSIGNED NOT NULL,
  `response_json` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expires_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_idempotency_actor_endpoint_key` (`actor_id`, `endpoint`, `idempotency_key`),
  KEY `idx_idempotency_expires` (`expires_at`),
  CONSTRAINT `fk_idempotency_actor`
    FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 6. Required Reference Roles, Settings & Initial Operational Event State
-- -----------------------------------------------------------------------------
INSERT INTO `schema_migrations` (`filename`)
VALUES ('001_initial_schema.sql')
ON DUPLICATE KEY UPDATE `filename` = VALUES(`filename`);

INSERT INTO `roles` (`code`, `name`, `description`)
VALUES
  ('USER', 'Community Member', 'Registered participant able to view live location, join carols, post updates, and request pickups'),
  ('COORDINATOR', 'Carol Coordinator', 'Authorized carol coordinator able to manage live house tracking, statuses, pickups, and announcements'),
  ('ADMIN', 'Super Admin', 'Church administrator with full user, coordinator, house, schedule, moderation, audit, and system control')
ON DUPLICATE KEY UPDATE
  `name` = VALUES(`name`),
  `description` = VALUES(`description`);

INSERT INTO `settings` (`setting_key`, `setting_value`, `value_type`, `is_public`, `description`)
VALUES
  ('church_name', 'The Potter''s Church', 'string', 1, 'Church branding title'),
  ('carol_group_name', 'Christmas Carols Live', 'string', 1, 'Dashboard display title'),
  ('area_label', 'Laxmi Arcade, ICICI Building, 5th Phase KPHB, Hyderabad', 'string', 1, 'Primary neighborhood or church landmark'),
  ('timezone', 'Asia/Kolkata', 'string', 1, 'Presentation timezone for event schedules'),
  ('max_coordinators', '5', 'number', 0, 'Maximum active Carol Coordinator accounts'),
  ('gps_retention_days', '7', 'number', 0, 'Days before old pickup GPS coordinates are scrubbed')
ON DUPLICATE KEY UPDATE
  `setting_value` = VALUES(`setting_value`);

-- Create initial default active Carol Event if none exists
INSERT INTO `carol_events` (`id`, `name`, `description`, `area_label`, `event_date`, `start_time`, `timezone`, `status`)
SELECT 1, 'Christmas Carols Live', 'House-to-house Christmas Carol coordination for The Potter''s Church', 'Laxmi Arcade, ICICI Building, 5th Phase KPHB, Hyderabad', CURRENT_DATE(), '18:30:00', 'Asia/Kolkata', 'UPCOMING'
WHERE NOT EXISTS (SELECT 1 FROM `carol_events`);

INSERT INTO `current_location` (`event_id`, `live_status`, `note`)
SELECT 1, 'STARTING SOON', 'Carol routes and schedules are being prepared. Check back when the group departs.'
WHERE NOT EXISTS (SELECT 1 FROM `current_location` WHERE `event_id` = 1);

-- -----------------------------------------------------------------------------
-- 7. OPTIONAL ADMIN PLACEHOLDER & DEVELOPMENT SEED DATA
--    Security Notice:
--      * Do NOT hardcode real production passcodes in SQL files.
--      * The optional placeholder below has password_hash = NULL and is_active = 0
--        until activated via `npm run db:bootstrap-admin` reading from .env.
-- -----------------------------------------------------------------------------
-- Uncomment for a fresh non-production local sandbox only:
-- INSERT INTO `users` (`name`, `mobile`, `status`, `is_active`, `password_hash`)
-- VALUES ('Super Admin (Run db:bootstrap-admin)', '0000000000', 'INACTIVE', 0, NULL);
