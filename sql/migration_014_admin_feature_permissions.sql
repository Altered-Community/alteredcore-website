-- Migration 014: grant all built-in feature admin sections to the Admin group (slug = 'admin').
-- Idempotent: uses INSERT IGNORE against the (group_id, section) unique key.

INSERT IGNORE INTO `{prefix}group_permissions` (`group_id`, `section`)
SELECT g.`id`, s.`section`
FROM `{prefix}user_groups` g
JOIN (
    SELECT 'altered-json' AS `section`
    UNION ALL SELECT 'uniques-format'
    UNION ALL SELECT 'events-settings'
    UNION ALL SELECT 'tournament-manage'
    UNION ALL SELECT 'tournament-settings'
    UNION ALL SELECT 'tournament-ranking'
    UNION ALL SELECT 'deck-vote'
    UNION ALL SELECT 'hidden-creatures'
) s
WHERE g.`slug` = 'admin';
