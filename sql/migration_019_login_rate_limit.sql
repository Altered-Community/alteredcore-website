-- Migration 019: IP-scoped failed login rate-limit table (`{prefix}login_rate_limit`).
-- Stores only SHA-256 hex digests of `REMOTE_ADDR` (no raw IP addresses persisted).
--
-- Pre-flight note on UNIQUE constraints for `{prefix}users.email` / `{prefix}users.username` (WPC-007):
-- Legacy production databases may contain duplicate non-NULL emails or usernames created
-- before race-condition guards existed, so this migration intentionally does NOT run an
-- unconditional `ALTER TABLE ... ADD UNIQUE`. Before adding unique indexes manually in prod,
-- audit for duplicates and resolve/merge colliding rows first:
--
--   SELECT LOWER(email) AS email_norm, COUNT(*) AS cnt, GROUP_CONCAT(id ORDER BY id) AS ids
--   FROM `{prefix}users`
--   WHERE email IS NOT NULL AND email <> ''
--   GROUP BY LOWER(email)
--   HAVING COUNT(*) > 1;
--
--   SELECT LOWER(username) AS user_norm, COUNT(*) AS cnt, GROUP_CONCAT(id ORDER BY id) AS ids
--   FROM `{prefix}users`
--   WHERE username IS NOT NULL AND username <> ''
--   GROUP BY LOWER(username)
--   HAVING COUNT(*) > 1;
--
-- Only when both queries return 0 rows (and empty strings are normalized to NULL) is it safe
-- to add `UNIQUE KEY uq_users_email (email)` / `UNIQUE KEY uq_users_username (username)`.

CREATE TABLE IF NOT EXISTS `{prefix}login_rate_limit` (
    `ip_hash`      CHAR(64)      NOT NULL COMMENT 'SHA-256 hex digest of client IP address',
    `attempts`     INT UNSIGNED  NOT NULL DEFAULT 1 COMMENT 'Failed login attempts within current window',
    `window_start` INT UNSIGNED  NOT NULL COMMENT 'Unix timestamp when current window started',
    PRIMARY KEY (`ip_hash`),
    KEY `idx_login_rl_window` (`window_start`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
