-- Migration 022: add `admin_only` flag on `{prefix}user_menu_items` and seed the
-- `admin`, `theme`, and `language` system items so the full account menu is managed
-- in `/admin/user-menu` in exact display order with working separators.
-- Idempotent across MySQL & MariaDB via INFORMATION_SCHEMA + PREPARE/EXECUTE.

SET @admin_only_exists = (
    SELECT COUNT(*)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}user_menu_items'
      AND COLUMN_NAME = 'admin_only'
);
SET @sql = IF(
    @admin_only_exists = 0,
    'ALTER TABLE `{prefix}user_menu_items` ADD COLUMN `admin_only` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_visible`',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

-- Ensure any pre-existing `admin` system item is flagged admin_only = 1.
UPDATE `{prefix}user_menu_items`
SET `admin_only` = 1
WHERE `type` = 'system' AND `system_key` = 'admin';

-- 1. Seed `admin` system item right after `account` when missing.
SET @has_admin = (
    SELECT COUNT(*) FROM `{prefix}user_menu_items`
    WHERE `type` = 'system' AND `system_key` = 'admin'
);
SET @anchor_admin = COALESCE(
    (SELECT `sort_order` FROM `{prefix}user_menu_items` WHERE `type` = 'system' AND `system_key` = 'account' ORDER BY `sort_order`, `id` LIMIT 1),
    (SELECT `sort_order` FROM `{prefix}user_menu_items` WHERE `type` = 'system' AND `system_key` = 'email_display' ORDER BY `sort_order`, `id` LIMIT 1),
    10
);
SET @max_order = COALESCE((SELECT MAX(`sort_order`) FROM `{prefix}user_menu_items`), 0);

SET @sql = IF(
    @has_admin = 0 AND @max_order < 30000,
    CONCAT('UPDATE `{prefix}user_menu_items` SET `sort_order` = `sort_order` + 10 WHERE `sort_order` > ', @anchor_admin),
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @sql = IF(
    @has_admin = 0,
    CONCAT(
        'INSERT INTO `{prefix}user_menu_items` (`type`, `system_key`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`, `admin_only`) ',
        'VALUES (''system'', ''admin'', ''Admin'', ''Admin'', NULL, ''gauge'', ', LEAST(32767, @anchor_admin + 10), ', 1, 1)'
    ),
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

-- 2. Seed `theme` and `language` system items (plus bounding separators) right before `logout` when missing.
SET @has_theme = (
    SELECT COUNT(*) FROM `{prefix}user_menu_items`
    WHERE `type` = 'system' AND `system_key` = 'theme'
);
SET @has_lang = (
    SELECT COUNT(*) FROM `{prefix}user_menu_items`
    WHERE `type` = 'system' AND `system_key` = 'language'
);
SET @need_prefs = IF(@has_theme = 0 OR @has_lang = 0, 1, 0);
SET @has_logout = (
    SELECT COUNT(*) FROM `{prefix}user_menu_items`
    WHERE `type` = 'system' AND `system_key` = 'logout'
);
SET @logout_order = COALESCE(
    (SELECT `sort_order` FROM `{prefix}user_menu_items` WHERE `type` = 'system' AND `system_key` = 'logout' ORDER BY `sort_order`, `id` LIMIT 1),
    COALESCE((SELECT MAX(`sort_order`) FROM `{prefix}user_menu_items`), 0) + 10
);
SET @prev_before_logout_is_sep = COALESCE(
    (
        SELECT IF(`type` = 'separator', 1, 0)
        FROM `{prefix}user_menu_items`
        WHERE `sort_order` < @logout_order
        ORDER BY `sort_order` DESC, `id` DESC
        LIMIT 1
    ),
    0
);
SET @has_any_before_logout = (
    SELECT COUNT(*) FROM `{prefix}user_menu_items` WHERE `sort_order` < @logout_order
);
SET @max_order = COALESCE((SELECT MAX(`sort_order`) FROM `{prefix}user_menu_items`), 0);

SET @sql = IF(
    @need_prefs = 1 AND @has_logout > 0 AND @max_order < 30000,
    CONCAT('UPDATE `{prefix}user_menu_items` SET `sort_order` = `sort_order` + 40 WHERE `sort_order` >= ', @logout_order),
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @need_lead_sep = IF(@need_prefs = 1 AND @has_any_before_logout > 0 AND @prev_before_logout_is_sep = 0, 1, 0);
SET @sql = IF(
    @need_lead_sep = 1,
    CONCAT(
        'INSERT INTO `{prefix}user_menu_items` (`type`, `system_key`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`, `admin_only`) ',
        'VALUES (''separator'', NULL, NULL, NULL, NULL, NULL, ', LEAST(32767, @logout_order), ', 1, 0)'
    ),
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @theme_order = LEAST(32767, @logout_order + IF(@need_lead_sep = 1, 10, 0));
SET @sql = IF(
    @has_theme = 0,
    CONCAT(
        'INSERT INTO `{prefix}user_menu_items` (`type`, `system_key`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`, `admin_only`) ',
        'VALUES (''system'', ''theme'', ''Theme'', ''Thème'', NULL, ''contrast'', ', @theme_order, ', 1, 0)'
    ),
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @lang_order = LEAST(32767, @theme_order + 10);
SET @sql = IF(
    @has_lang = 0,
    CONCAT(
        'INSERT INTO `{prefix}user_menu_items` (`type`, `system_key`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`, `admin_only`) ',
        'VALUES (''system'', ''language'', ''Language'', ''Langue'', NULL, ''globe'', ', @lang_order, ', 1, 0)'
    ),
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @trail_sep_order = LEAST(32767, @lang_order + 10);
SET @sql = IF(
    @need_prefs = 1 AND @has_logout > 0,
    CONCAT(
        'INSERT INTO `{prefix}user_menu_items` (`type`, `system_key`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`, `admin_only`) ',
        'VALUES (''separator'', NULL, NULL, NULL, NULL, NULL, ', @trail_sep_order, ', 1, 0)'
    ),
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;
