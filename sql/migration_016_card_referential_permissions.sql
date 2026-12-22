-- Migration 016: grant the Card Referential admin sections to the Admin group (slug = 'admin').
-- Idempotent: uses INSERT IGNORE against the (group_id, section) unique key.

INSERT IGNORE INTO `{prefix}group_permissions` (`group_id`, `section`)
SELECT g.`id`, s.`section`
FROM `{prefix}user_groups` g
JOIN (
    SELECT 'cardref-cards' AS `section`
    UNION ALL SELECT 'cardref-lore'
    UNION ALL SELECT 'cardref-releases'
    UNION ALL SELECT 'cardref-index'
    UNION ALL SELECT 'cardref-formats'
    UNION ALL SELECT 'cardref-banlists'
) s
WHERE g.`slug` = 'admin';
