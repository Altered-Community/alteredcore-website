-- Migration 024: grant the Card Referential history admin section to the Admin group (slug = 'admin').
-- Idempotent: uses INSERT IGNORE against the (group_id, section) unique key.

INSERT IGNORE INTO `{prefix}group_permissions` (`group_id`, `section`)
SELECT g.`id`, 'cardref-history'
FROM `{prefix}user_groups` g
WHERE g.`slug` = 'admin';
