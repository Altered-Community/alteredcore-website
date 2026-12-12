-- Migration 021: add per-page `allow_scripts` opt-in flag on `{prefix}pages` (NCP-001).
-- Defaults to 0 (disabled). On initial column creation only, backfills 1 for existing
-- non-privacy `type='content'` pages that already embed `<script` tags so pre-existing
-- interactive data/contest dashboards keep working across upgrade.
-- Idempotent across MySQL & MariaDB via INFORMATION_SCHEMA.COLUMNS + PREPARE/EXECUTE.

SET @allow_scripts_exists = (
    SELECT COUNT(*)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}pages'
      AND COLUMN_NAME = 'allow_scripts'
);
SET @sql = IF(
    @allow_scripts_exists = 0,
    'ALTER TABLE `{prefix}pages` ADD COLUMN `allow_scripts` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_visible`',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @sql = IF(
    @allow_scripts_exists = 0,
    'UPDATE `{prefix}pages` SET `allow_scripts` = 1 WHERE `type` = ''content'' AND `slug` <> ''privacy'' AND (LOWER(COALESCE(`content_en`, '''')) REGEXP ''<script([[:space:]>]|$)'' OR LOWER(COALESCE(`content_fr`, '''')) REGEXP ''<script([[:space:]>]|$)'')',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;
