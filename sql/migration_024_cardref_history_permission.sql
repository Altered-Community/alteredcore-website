-- Migration 024: grant the Card Referential effects, catalog, and history admin sections to the Admin group (slug = 'admin').
-- Idempotent: uses INSERT IGNORE against the (group_id, section) unique key.

INSERT IGNORE INTO `{prefix}group_permissions` (`group_id`, `section`)
SELECT g.`id`, s.`section`
FROM `{prefix}user_groups` g
JOIN (
    SELECT 'cardref-effects' AS `section`
    UNION ALL SELECT 'cardref-catalog'
    UNION ALL SELECT 'cardref-history'
) s
WHERE g.`slug` = 'admin';
