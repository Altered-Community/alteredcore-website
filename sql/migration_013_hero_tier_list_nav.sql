-- Migration 013: add the Hero Tier List SPA entry under « Community & Help » in the main menu.
-- Idempotent: skips if a nav item pointing to /pages/hero-tier-list already exists.

SET @p = (
    SELECT `id` FROM `{prefix}nav_items`
    WHERE `parent_id` IS NULL
      AND (`url` = 'https://www.helloasso.com/associations/altered-re-union/formulaires/1' OR `label_en` = 'Community & Help')
    ORDER BY `id` LIMIT 1
);

INSERT INTO `{prefix}nav_items` (`parent_id`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`)
SELECT @p, 'Hero tier list', 'Tier list des héros', '/pages/hero-tier-list', 'list-ordered', 35, 1 FROM DUAL
WHERE @p IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM `{prefix}nav_items` x WHERE x.`url` = '/pages/hero-tier-list');
