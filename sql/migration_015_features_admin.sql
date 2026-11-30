-- Migration 015: grant the built-in Features management admin section ('features') to the Admin group.
-- Idempotent: uses INSERT IGNORE against the (group_id, section) unique key.

INSERT IGNORE INTO `{prefix}group_permissions` (`group_id`, `section`)
SELECT g.`id`, 'features'
FROM `{prefix}user_groups` g
WHERE g.`slug` = 'admin';
