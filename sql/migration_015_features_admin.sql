-- Migration 015: grant the built-in Features management admin section ('features') to the Admin group
-- and migrate existing group permissions from the legacy 'plugins' section to 'features'.
-- Idempotent: uses INSERT IGNORE against the (group_id, section) unique key.

INSERT IGNORE INTO `{prefix}group_permissions` (`group_id`, `section`)
SELECT g.`id`, 'features'
FROM `{prefix}user_groups` g
WHERE g.`slug` = 'admin';

INSERT IGNORE INTO `{prefix}group_permissions` (`group_id`, `section`)
SELECT gp.`group_id`, 'features'
FROM `{prefix}group_permissions` gp
WHERE gp.`section` = 'plugins';

DELETE FROM `{prefix}group_permissions` WHERE `section` = 'plugins';
