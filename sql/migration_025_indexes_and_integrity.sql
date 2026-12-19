-- Migration 025: add query performance indexes and referential integrity FKs (ON DELETE CASCADE).
-- Strictly idempotent across MySQL & MariaDB via INFORMATION_SCHEMA + PREPARE/EXECUTE.

-- 1. Non-unique performance indexes
SET @idx_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{prefix}users' AND INDEX_NAME = 'idx_users_email'
);
SET @sql = IF(@idx_exists = 0, 'ALTER TABLE `{prefix}users` ADD KEY `idx_users_email` (`email`)', 'DO 1');
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @idx_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{prefix}users' AND INDEX_NAME = 'idx_users_username'
);
SET @sql = IF(@idx_exists = 0, 'ALTER TABLE `{prefix}users` ADD KEY `idx_users_username` (`username`)', 'DO 1');
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @idx_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{prefix}news' AND INDEX_NAME = 'idx_news_pub_pin_date'
);
SET @sql = IF(@idx_exists = 0, 'ALTER TABLE `{prefix}news` ADD KEY `idx_news_pub_pin_date` (`is_published`, `is_pinned`, `published_at`)', 'DO 1');
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @idx_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{prefix}projects' AND INDEX_NAME = 'idx_projects_vis_sort'
);
SET @sql = IF(@idx_exists = 0, 'ALTER TABLE `{prefix}projects` ADD KEY `idx_projects_vis_sort` (`is_approved`, `is_visible`, `sort_order`)', 'DO 1');
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @idx_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{prefix}nav_items' AND INDEX_NAME = 'idx_nav_items_vis_sort'
);
SET @sql = IF(@idx_exists = 0, 'ALTER TABLE `{prefix}nav_items` ADD KEY `idx_nav_items_vis_sort` (`is_visible`, `sort_order`)', 'DO 1');
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @idx_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{prefix}announcements' AND INDEX_NAME = 'idx_announcements_active'
);
SET @sql = IF(@idx_exists = 0, 'ALTER TABLE `{prefix}announcements` ADD KEY `idx_announcements_active` (`is_active`)', 'DO 1');
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

-- 2. Orphan cleanup + ON DELETE CASCADE FK: {prefix}plugin_cac_favorites.user_id -> {prefix}users.id
SET @tbl_ok = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('{prefix}plugin_cac_favorites', '{prefix}users')
);
SET @sql = IF(
    @tbl_ok = 2,
    'DELETE f FROM `{prefix}plugin_cac_favorites` f LEFT JOIN `{prefix}users` u ON u.id = f.user_id WHERE u.id IS NULL',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @fk_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}plugin_cac_favorites'
      AND CONSTRAINT_TYPE = 'FOREIGN KEY'
      AND CONSTRAINT_NAME = '{prefix}fk_cac_fav_user'
);
SET @sql = IF(
    @tbl_ok = 2 AND @fk_exists = 0,
    'ALTER TABLE `{prefix}plugin_cac_favorites` ADD CONSTRAINT `{prefix}fk_cac_fav_user` FOREIGN KEY (`user_id`) REFERENCES `{prefix}users` (`id`) ON DELETE CASCADE',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

-- 3. Orphan cleanup + ON DELETE CASCADE FK: {prefix}plugin_dcv_votes.user_id -> {prefix}users.id
SET @tbl_ok = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('{prefix}plugin_dcv_votes', '{prefix}users')
);
SET @sql = IF(
    @tbl_ok = 2,
    'DELETE v FROM `{prefix}plugin_dcv_votes` v LEFT JOIN `{prefix}users` u ON u.id = v.user_id WHERE u.id IS NULL',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @fk_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}plugin_dcv_votes'
      AND CONSTRAINT_TYPE = 'FOREIGN KEY'
      AND CONSTRAINT_NAME = '{prefix}fk_dcv_votes_user'
);
SET @sql = IF(
    @tbl_ok = 2 AND @fk_exists = 0,
    'ALTER TABLE `{prefix}plugin_dcv_votes` ADD CONSTRAINT `{prefix}fk_dcv_votes_user` FOREIGN KEY (`user_id`) REFERENCES `{prefix}users` (`id`) ON DELETE CASCADE',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

-- 4. Orphan cleanup + ON DELETE CASCADE FK: {prefix}plugin_dcv_votes.deck_id -> {prefix}plugin_dcv_decks.id
SET @tbl_ok = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('{prefix}plugin_dcv_votes', '{prefix}plugin_dcv_decks')
);
SET @sql = IF(
    @tbl_ok = 2,
    'DELETE v FROM `{prefix}plugin_dcv_votes` v LEFT JOIN `{prefix}plugin_dcv_decks` d ON d.id = v.deck_id WHERE d.id IS NULL',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;

SET @fk_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}plugin_dcv_votes'
      AND CONSTRAINT_TYPE = 'FOREIGN KEY'
      AND CONSTRAINT_NAME = '{prefix}fk_dcv_votes_deck'
);
SET @sql = IF(
    @tbl_ok = 2 AND @fk_exists = 0,
    'ALTER TABLE `{prefix}plugin_dcv_votes` ADD CONSTRAINT `{prefix}fk_dcv_votes_deck` FOREIGN KEY (`deck_id`) REFERENCES `{prefix}plugin_dcv_decks` (`id`) ON DELETE CASCADE',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;
