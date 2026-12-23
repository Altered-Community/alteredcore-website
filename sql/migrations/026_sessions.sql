-- Migration 026: MySQL-backed HTTP sessions table for the Rust server.
-- Idempotent across MySQL 8.0 and MariaDB 10.11+.
-- `id` stores the lowercase SHA-256 hex digest of the raw session cookie token
-- (never the raw cookie value) so a read-only SQL leak cannot hijack active sessions.

CREATE TABLE IF NOT EXISTS `{prefix}sessions` (
    `id`         CHAR(64)        NOT NULL PRIMARY KEY,
    `user_id`    INT             DEFAULT NULL,
    `data`       MEDIUMTEXT      NOT NULL,
    `expires_at` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY `idx_sessions_expires` (`expires_at`),
    KEY `idx_sessions_user`    (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
