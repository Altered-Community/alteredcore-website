-- Migration 017: grant the Card Referential rulings admin section to the Admin group (slug = 'admin').
-- Idempotent: uses INSERT IGNORE against the (group_id, section) unique key.

INSERT IGNORE INTO `{prefix}group_permissions` (`group_id`, `section`)
SELECT g.`id`, 'cardref-rulings'
FROM `{prefix}user_groups` g
WHERE g.`slug` = 'admin';
