-- Migration 023: remove the retired Hidden Creatures feature tables and admin group permissions.
-- Idempotent: uses DROP TABLE IF EXISTS and DELETE by section key.

DROP TABLE IF EXISTS `{prefix}plugin_hc_finds`;
DROP TABLE IF EXISTS `{prefix}plugin_hc_spots`;
DROP TABLE IF EXISTS `{prefix}plugin_hc_creatures`;

DELETE FROM `{prefix}group_permissions` WHERE `section` = 'hidden-creatures';
