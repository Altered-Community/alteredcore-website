-- Migration 012: copy per-feature settings from legacy KV tables
-- ({prefix}plugin_tr_settings, {prefix}plugin_re_settings, {prefix}plugin_dcv_settings)
-- into the cached {prefix}site_settings table with domain prefixes (tr_, re_, dcv_).
-- Idempotent: legacy tables are intentionally kept (no DROP TABLE) for deployment/rollback safety.

INSERT IGNORE INTO {prefix}site_settings (`key`, `value`)
SELECT CONCAT('tr_', `key`), value FROM {prefix}plugin_tr_settings;

INSERT IGNORE INTO {prefix}site_settings (`key`, `value`)
SELECT CONCAT('re_', `key`), value FROM {prefix}plugin_re_settings;

INSERT IGNORE INTO {prefix}site_settings (`key`, `value`)
SELECT CONCAT('dcv_', `key`), `value` FROM {prefix}plugin_dcv_settings;
