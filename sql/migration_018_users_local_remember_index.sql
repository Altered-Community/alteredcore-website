-- Migration 018: index {prefix}users.local_remember_token to avoid full table scans on remember-cookie lookups.
-- Idempotent across MySQL & MariaDB via INFORMATION_SCHEMA.STATISTICS + PREPARE/EXECUTE.

SET @idx_exists = (
    SELECT COUNT(*)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}users'
      AND INDEX_NAME = 'idx_users_local_remember'
);
SET @sql = IF(
    @idx_exists = 0,
    'ALTER TABLE `{prefix}users` ADD KEY `idx_users_local_remember` (`local_remember_token`)',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;
