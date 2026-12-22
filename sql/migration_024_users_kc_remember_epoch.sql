-- Migration 024: bind the kc_remember cookie to a per-user epoch instead of the refresh token itself,
-- so that signing in on a second device no longer signs the first one out.
-- Cookies issued before this migration are refused once: those visitors sign in again.
-- Idempotent across MySQL & MariaDB via INFORMATION_SCHEMA.COLUMNS + PREPARE/EXECUTE.

SET @col_exists = (
    SELECT COUNT(*)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}users'
      AND COLUMN_NAME = 'kc_remember_epoch'
);
SET @sql = IF(
    @col_exists = 0,
    'ALTER TABLE `{prefix}users` ADD COLUMN `kc_remember_epoch` CHAR(32) DEFAULT NULL AFTER `kc_token_expiry`',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;
