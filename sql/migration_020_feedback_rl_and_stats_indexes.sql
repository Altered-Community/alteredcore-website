-- Migration 020: ensure {prefix}feedback_rate_limit exists and add leading `date` indexes
-- on {prefix}page_views and {prefix}visitor_log (only if not already indexed).
-- Idempotent across MySQL & MariaDB via INFORMATION_SCHEMA.STATISTICS + PREPARE/EXECUTE.

CREATE TABLE IF NOT EXISTS `{prefix}feedback_rate_limit` (
    `kc_sub`  VARCHAR(64)   NOT NULL COMMENT 'Keycloak subject (unique user ID)',
    `last_at` INT UNSIGNED  NOT NULL COMMENT 'Unix timestamp of last submission',
    PRIMARY KEY (`kc_sub`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @pv_idx_exists = (
    SELECT COUNT(*)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}page_views'
      AND SEQ_IN_INDEX = 1
      AND COLUMN_NAME = 'date'
);
SET @sql = IF(
    @pv_idx_exists = 0,
    'ALTER TABLE `{prefix}page_views` ADD KEY `idx_page_views_date` (`date`)',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @vl_idx_exists = (
    SELECT COUNT(*)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}visitor_log'
      AND SEQ_IN_INDEX = 1
      AND COLUMN_NAME = 'date'
);
SET @sql = IF(
    @vl_idx_exists = 0,
    'ALTER TABLE `{prefix}visitor_log` ADD KEY `idx_visitor_log_date` (`date`, `visitor_id`)',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;
