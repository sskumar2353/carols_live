-- Safe Production Seed Data (roles, default settings, initial event)
-- No hardcoded passcodes or demo passwords are included.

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

INSERT INTO `carol_events` (`id`, `name`, `description`, `area_label`, `event_date`, `start_time`, `timezone`, `status`)
SELECT 1, 'Christmas Carols Live', 'House-to-house Christmas Carol coordination for The Potter''s Church', 'Laxmi Arcade, ICICI Building, 5th Phase KPHB, Hyderabad', CURRENT_DATE(), '18:30:00', 'Asia/Kolkata', 'UPCOMING'
WHERE NOT EXISTS (SELECT 1 FROM `carol_events`);

INSERT INTO `current_location` (`event_id`, `live_status`, `note`)
SELECT 1, 'STARTING SOON', 'Carol routes and schedules are being prepared. Check back when the group departs.'
WHERE NOT EXISTS (SELECT 1 FROM `current_location` WHERE `event_id` = 1);
