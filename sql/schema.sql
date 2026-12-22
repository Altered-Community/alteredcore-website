-- AlteredCore — Complete schema (all tables, fresh install)
-- Target: MariaDB (not MySQL — some syntax such as ADD COLUMN IF NOT EXISTS is MariaDB-specific)
-- Run via `php sql/bootstrap.php` — it handles the prefix, seeds the initial admin, and baselines migrations.
-- Manual import (no prefix): sed 's/{prefix}//g' sql/schema.sql | mariadb -u root -p dbname
-- ============================================================
-- TABLE PREFIX — must match DB_PREFIX in config.local.php.
-- Leave empty for the default instance.
-- ============================================================
-- @prefix:

SET NAMES utf8mb4;
SET foreign_key_checks = 0;

-- ─── News ─────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}news_categories` (
    `id`         INT AUTO_INCREMENT PRIMARY KEY,
    `name_en`    VARCHAR(100) NOT NULL,
    `name_fr`    VARCHAR(100) NOT NULL,
    `slug`       VARCHAR(100) NOT NULL UNIQUE,
    `is_hidden`  TINYINT(1) NOT NULL DEFAULT 0,
    `sort_order` SMALLINT NOT NULL DEFAULT 0,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `{prefix}news` (
    `id`           INT AUTO_INCREMENT PRIMARY KEY,
    `category_id`  INT DEFAULT NULL,
    `slug`         VARCHAR(255) DEFAULT NULL,
    `title_en`     VARCHAR(255) NOT NULL,
    `title_fr`     VARCHAR(255) NOT NULL,
    `content_en`   TEXT NOT NULL,
    `content_fr`   TEXT NOT NULL,
    `excerpt_en`   VARCHAR(500) DEFAULT NULL,
    `excerpt_fr`   VARCHAR(500) DEFAULT NULL,
    `image`        VARCHAR(500) DEFAULT NULL,
    `youtube_url`  VARCHAR(500) DEFAULT NULL,
    `authors`      VARCHAR(500) DEFAULT NULL,
    `translators`  VARCHAR(500) DEFAULT NULL,
    `published_at` DATETIME DEFAULT NULL,
    `is_published` TINYINT(1) NOT NULL DEFAULT 0,
    `is_pinned`    TINYINT(1) NOT NULL DEFAULT 0,
    `created_at`   DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`   DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_news_slug` (`slug`),
    FOREIGN KEY (`category_id`) REFERENCES `{prefix}news_categories`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Users ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}user_groups` (
    `id`            INT AUTO_INCREMENT PRIMARY KEY,
    `name`          VARCHAR(100) NOT NULL,
    `slug`          VARCHAR(100) NOT NULL,
    `color`         VARCHAR(7)   NOT NULL DEFAULT '#6b7280',
    `icon`          VARCHAR(100) NOT NULL DEFAULT '',
    `can_access_admin` TINYINT(1)   NOT NULL DEFAULT 0,
    `can_delete`       TINYINT(1)   NOT NULL DEFAULT 1,
    `can_publish`      TINYINT(1)   NOT NULL DEFAULT 0,
    `can_create`       TINYINT(1)   NOT NULL DEFAULT 1,
    `can_edit`         TINYINT(1)   NOT NULL DEFAULT 1,
    `can_readonly_all` TINYINT(1)   NOT NULL DEFAULT 0,
    `can_preview`      TINYINT(1)   NOT NULL DEFAULT 0,
    `created_at`       DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `{prefix}group_permissions` (
    `id`       INT AUTO_INCREMENT PRIMARY KEY,
    `group_id` INT         NOT NULL,
    `section`  VARCHAR(50) NOT NULL,
    UNIQUE KEY `uq_group_section` (`group_id`, `section`),
    CONSTRAINT `{prefix}fk_gp_group` FOREIGN KEY (`group_id`)
        REFERENCES `{prefix}user_groups`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;



-- NOTE (WPC-007): Before adding UNIQUE indexes on `email` or `username` in an existing
-- production database, audit for legacy duplicate rows first (never alter unconditionally):
--   SELECT LOWER(email), COUNT(*) FROM `{prefix}users` WHERE email IS NOT NULL AND email <> '' GROUP BY LOWER(email) HAVING COUNT(*) > 1;
--   SELECT LOWER(username), COUNT(*) FROM `{prefix}users` WHERE username IS NOT NULL AND username <> '' GROUP BY LOWER(username) HAVING COUNT(*) > 1;
CREATE TABLE IF NOT EXISTS `{prefix}users` (
    `id`                  INT AUTO_INCREMENT PRIMARY KEY,
    `kc_sub`              VARCHAR(36)  DEFAULT NULL UNIQUE COMMENT 'NULL for local admin accounts',
    `email`               VARCHAR(255) DEFAULT NULL COMMENT 'NULL when STORE_KC_USER_DATA=false',
    `username`            VARCHAR(100) DEFAULT NULL COMMENT 'NULL when STORE_KC_USER_DATA=false',
    `is_admin`            TINYINT(1)   NOT NULL DEFAULT 0,
    `group_id`            INT          DEFAULT NULL,
    `admin_username`      VARCHAR(50)  DEFAULT NULL UNIQUE,
    `admin_password_hash` VARCHAR(255) DEFAULT NULL,
    `local_password_hash`  VARCHAR(255) DEFAULT NULL COMMENT 'bcrypt hash for local auth mode (KC_URL empty)',
    `local_remember_token`  CHAR(64)    DEFAULT NULL COMMENT 'SHA-256 hex digest of remember cookie token',
    `local_remember_expiry` INT         DEFAULT NULL,
    `lang_pref`           VARCHAR(5)   DEFAULT NULL COMMENT 'en/fr/es/it/de, NULL = browser auto-detect',
    `kc_refresh_token`    TEXT         DEFAULT NULL COMMENT 'AES-256-GCM encrypted (v2: prefix, legacy CBC fallback)',
    `kc_token_expiry`     INT          NOT NULL DEFAULT 0 COMMENT '0 = offline token',
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY `idx_users_local_remember` (`local_remember_token`),
    CONSTRAINT `{prefix}fk_users_group` FOREIGN KEY (`group_id`)
        REFERENCES `{prefix}user_groups`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Banner ───────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}banner` (
    `id`              INT AUTO_INCREMENT PRIMARY KEY,
    `title_en`        VARCHAR(255) NOT NULL DEFAULT '',
    `title_fr`        VARCHAR(255) NOT NULL DEFAULT '',
    `subtitle_en`     VARCHAR(500) NOT NULL DEFAULT '',
    `subtitle_fr`     VARCHAR(500) NOT NULL DEFAULT '',
    `btn_label_en`    VARCHAR(100) NOT NULL DEFAULT '',
    `btn_label_fr`    VARCHAR(100) NOT NULL DEFAULT '',
    `btn_url`         VARCHAR(500) NOT NULL DEFAULT '',
    `bg_image`        VARCHAR(500) DEFAULT NULL,
    `updated_at`      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Site settings ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}site_settings` (
    `key`        VARCHAR(100) NOT NULL PRIMARY KEY,
    `value`      TEXT DEFAULT NULL,
    `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- No visual settings: the look comes from the design system (design-system/).



-- ─── Footer ───────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}footer_links` (
    `id`          INT AUTO_INCREMENT PRIMARY KEY,
    `label_en`    VARCHAR(100) NOT NULL DEFAULT '',
    `label_fr`    VARCHAR(100) NOT NULL DEFAULT '',
    `url`         VARCHAR(500) NOT NULL DEFAULT '',
    `icon`        VARCHAR(100) DEFAULT NULL,
    `column_num`  TINYINT NOT NULL DEFAULT 2,
    `sort_order`  SMALLINT NOT NULL DEFAULT 0,
    `created_at`  DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Navigation menu ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}nav_items` (
    `id`                INT AUTO_INCREMENT PRIMARY KEY,
    `parent_id`         INT DEFAULT NULL,
    `label_en`          VARCHAR(100) NOT NULL DEFAULT '',
    `label_fr`          VARCHAR(100) NOT NULL DEFAULT '',
    `description_en`    VARCHAR(160) NOT NULL DEFAULT '',
    `description_fr`    VARCHAR(160) NOT NULL DEFAULT '',
    `url`               VARCHAR(500) NOT NULL DEFAULT '#',
    `icon`              VARCHAR(100) NOT NULL DEFAULT 'fa-solid fa-link',
    `sort_order`        SMALLINT NOT NULL DEFAULT 0,
    `is_visible`        TINYINT(1) NOT NULL DEFAULT 1,
    `is_iframe`         TINYINT(1) NOT NULL DEFAULT 0,
    `is_blank`          TINYINT(1) NOT NULL DEFAULT 0,
    `is_fullwidth`      TINYINT(1) NOT NULL DEFAULT 0,
    `hide_label`        TINYINT(1) NOT NULL DEFAULT 0,
    `is_sidebar_toggle` TINYINT(1) NOT NULL DEFAULT 0,
    `is_separator`      TINYINT(1) NOT NULL DEFAULT 0,
    `is_section_header` TINYINT(1) NOT NULL DEFAULT 0,
    `created_at`        DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (`parent_id`) REFERENCES `{prefix}nav_items`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Sidebar items ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `{prefix}sidebar_items` (
    `id`           INT AUTO_INCREMENT PRIMARY KEY,
    `label_en`     VARCHAR(100) NOT NULL DEFAULT '',
    `label_fr`     VARCHAR(100) NOT NULL DEFAULT '',
    `url`          VARCHAR(500) NOT NULL DEFAULT '#',
    `icon`         VARCHAR(100) NOT NULL DEFAULT '',
    `sort_order`   SMALLINT NOT NULL DEFAULT 0,
    `is_visible`   TINYINT(1) NOT NULL DEFAULT 1,
    `is_separator`      TINYINT(1) NOT NULL DEFAULT 0,
    `is_section_header` TINYINT(1) NOT NULL DEFAULT 0,
    `is_blank`          TINYINT(1) NOT NULL DEFAULT 0,
    `created_at`        DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


-- ─── User menu ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}user_menu_items` (
    `id`         INT AUTO_INCREMENT PRIMARY KEY,
    `type`       ENUM('system','link','separator') NOT NULL DEFAULT 'link',
    `system_key` VARCHAR(50)  DEFAULT NULL,
    `label_en`   VARCHAR(100) DEFAULT NULL,
    `label_fr`   VARCHAR(100) DEFAULT NULL,
    `url`        VARCHAR(500) DEFAULT NULL,
    `icon`       VARCHAR(100) DEFAULT NULL,
    `sort_order` SMALLINT NOT NULL DEFAULT 0,
    `is_visible` TINYINT(1) NOT NULL DEFAULT 1,
    `admin_only` TINYINT(1) NOT NULL DEFAULT 0,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


-- ─── Visit stats ──────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}page_views` (
    `page`  VARCHAR(100) NOT NULL,
    `date`  DATE         NOT NULL,
    `views` INT UNSIGNED NOT NULL DEFAULT 1,
    PRIMARY KEY (`page`, `date`),
    KEY `idx_page_views_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `{prefix}visitor_log` (
    `visitor_id` VARCHAR(32) NOT NULL,
    `date`       DATE        NOT NULL,
    PRIMARY KEY (`visitor_id`, `date`),
    KEY `idx_visitor_log_date` (`date`, `visitor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Community projects ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}project_categories` (
    `id`         INT AUTO_INCREMENT PRIMARY KEY,
    `name_en`    VARCHAR(100) NOT NULL,
    `name_fr`    VARCHAR(100) NOT NULL,
    `slug`       VARCHAR(100) NOT NULL UNIQUE,
    `is_hidden`  TINYINT(1) NOT NULL DEFAULT 0,
    `sort_order` SMALLINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `{prefix}projects` (
    `id`           INT AUTO_INCREMENT PRIMARY KEY,
    `category_id`  INT DEFAULT NULL,
    `title`        VARCHAR(255) NOT NULL,
    `description`  TEXT DEFAULT NULL,
    `url`          VARCHAR(500) NOT NULL,
    `image`        VARCHAR(500) DEFAULT NULL,
    `submitted_by` VARCHAR(255) DEFAULT NULL COMMENT 'Name/email provided on submission',
    `source`       ENUM('admin','user') NOT NULL DEFAULT 'admin',
    `is_approved`  TINYINT(1) NOT NULL DEFAULT 1,
    `is_visible`   TINYINT(1) NOT NULL DEFAULT 1,
    `sort_order`   SMALLINT NOT NULL DEFAULT 0,
    `created_at`   DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`   DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `{prefix}fk_projects_category` FOREIGN KEY (`category_id`) REFERENCES `{prefix}project_categories` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Community Builders ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}community_builders` (
    `id`                  INT AUTO_INCREMENT PRIMARY KEY,
    `title`               VARCHAR(255) NOT NULL,
    `desc_en`             VARCHAR(500) DEFAULT NULL,
    `desc_fr`             VARCHAR(500) DEFAULT NULL,
    `image`               VARCHAR(500) DEFAULT NULL,
    `url`                 VARCHAR(500) NOT NULL,
    `deckbuilder_url`     VARCHAR(500) DEFAULT NULL,
    `deckbuilder_logo`    VARCHAR(500) DEFAULT NULL,
    `deckbuilder_enabled` TINYINT(1)   NOT NULL DEFAULT 0,
    `is_visible`          TINYINT(1)   NOT NULL DEFAULT 1,
    `sort_order`          SMALLINT     NOT NULL DEFAULT 0,
    `created_at`          DATETIME     DEFAULT CURRENT_TIMESTAMP,
    `updated_at`          DATETIME     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Announcements ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}announcements` (
    `id`            INT AUTO_INCREMENT PRIMARY KEY,
    `title_en`      VARCHAR(200) DEFAULT NULL,
    `title_fr`      VARCHAR(200) DEFAULT NULL,
    `text_en`       TEXT DEFAULT NULL,
    `text_fr`       TEXT DEFAULT NULL,
    `color`         VARCHAR(20)  NOT NULL DEFAULT 'info',
    `icon`          VARCHAR(100) NOT NULL DEFAULT 'fa-solid fa-circle-info',
    `link_url`      VARCHAR(500) DEFAULT NULL,
    `link_target`   VARCHAR(10)  NOT NULL DEFAULT '_self',
    `link_label_en` VARCHAR(200) DEFAULT NULL,
    `link_label_fr` VARCHAR(200) DEFAULT NULL,
    `is_active`     TINYINT(1)   NOT NULL DEFAULT 0,
    `sort_order`    SMALLINT     NOT NULL DEFAULT 0,
    `created_at`    DATETIME     DEFAULT CURRENT_TIMESTAMP,
    `updated_at`    DATETIME     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Pages ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}pages` (
    `id`         INT AUTO_INCREMENT PRIMARY KEY,
    `slug`       VARCHAR(100) NOT NULL,
    `type`       ENUM('code','content') NOT NULL DEFAULT 'code',
    `title_en`   VARCHAR(255) NOT NULL DEFAULT '',
    `title_fr`   VARCHAR(255) NOT NULL DEFAULT '',
    `file_path`  VARCHAR(500) NOT NULL DEFAULT '',
    `content_en` MEDIUMTEXT   NULL,
    `content_fr` MEDIUMTEXT   NULL,
    `is_visible`    TINYINT(1)   NOT NULL DEFAULT 1,
    `allow_scripts` TINYINT(1)   NOT NULL DEFAULT 0,
    `sort_order`    SMALLINT     NOT NULL DEFAULT 0,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_pages_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Note: cards, card, deck, decks, deckbuilder, collection are served by
-- features/cards/ and must not be registered here (would cause slug conflicts).

-- ─── RSS Feeds ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}rss_feeds` (
    `id`              INT AUTO_INCREMENT PRIMARY KEY,
    `name`            VARCHAR(255) NOT NULL,
    `url`             VARCHAR(1000) NOT NULL,
    `url_fr`          VARCHAR(1000) DEFAULT NULL,
    `category_id`     INT DEFAULT NULL,
    `refresh_minutes` SMALLINT UNSIGNED NOT NULL DEFAULT 60,
    `map_title`       VARCHAR(100) NOT NULL DEFAULT 'title',
    `map_link`        VARCHAR(100) NOT NULL DEFAULT 'link',
    `map_description` VARCHAR(100) NOT NULL DEFAULT 'description',
    `map_image`       VARCHAR(100) NOT NULL DEFAULT '',
    `map_date`        VARCHAR(100) NOT NULL DEFAULT 'pubDate',
    `is_visible`      TINYINT(1) NOT NULL DEFAULT 1,
    `sort_order`      SMALLINT NOT NULL DEFAULT 0,
    `last_fetched_at` DATETIME DEFAULT NULL,
    `created_at`      DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `{prefix}fk_rss_feeds_category` FOREIGN KEY (`category_id`)
        REFERENCES `{prefix}news_categories`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `{prefix}rss_cache` (
    `id`           INT AUTO_INCREMENT PRIMARY KEY,
    `feed_id`      INT NOT NULL,
    `lang`         CHAR(2) NOT NULL DEFAULT '',
    `guid`         TEXT NOT NULL,
    `guid_hash`    CHAR(32) NOT NULL,
    `title`        VARCHAR(500) NOT NULL DEFAULT '',
    `link`         VARCHAR(2048) NOT NULL DEFAULT '',
    `description`  TEXT DEFAULT NULL,
    `image`        VARCHAR(2048) DEFAULT NULL,
    `published_at` DATETIME NOT NULL,
    `fetched_at`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_rss_guid` (`feed_id`, `guid_hash`, `lang`),
    KEY `idx_rss_cache_published` (`feed_id`, `published_at`),
    CONSTRAINT `{prefix}fk_rss_cache_feed` FOREIGN KEY (`feed_id`)
        REFERENCES `{prefix}rss_feeds`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Newsletter subscriptions ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}newsletter_sub` (
    `id`            INT AUTO_INCREMENT PRIMARY KEY,
    `email`         VARCHAR(255) NOT NULL,
    `subscribed_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_newsletter_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Default alt arts ─────────────────────────────────────────────────────────
-- Re:Builder's brush: the illustration a deck gives the 1st, 2nd and 3rd card of a multi-art card.

CREATE TABLE IF NOT EXISTS `{prefix}rebuilder_deck_alt_arts` (
    `user_id`    INT          NOT NULL,
    `deck_id`    VARCHAR(64)  NOT NULL,
    `family`     VARCHAR(64)  NOT NULL,
    `card1`      VARCHAR(64)  NOT NULL,
    `card2`      VARCHAR(64)  NOT NULL,
    `card3`      VARCHAR(64)  NOT NULL,
    `updated_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`, `deck_id`, `family`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Card favorites (features/cards) ─────────────────────────────────────────

-- Per-user favorite cards. faction/rarity/card_set are stored at favorite time
-- (real codes from the normalized card) so filtering happens 100% in SQL.
CREATE TABLE IF NOT EXISTS `{prefix}plugin_cac_favorites` (
    `user_id`    INT          NOT NULL,
    `card_ref`   VARCHAR(100) NOT NULL,
    `faction`    VARCHAR(8)   NOT NULL DEFAULT '',
    `rarity`     VARCHAR(16)  NOT NULL DEFAULT '',
    `card_set`   VARCHAR(16)  NOT NULL DEFAULT '',
    `created_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`, `card_ref`),
    KEY `user_created` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Deck contest vote (features/deck-vote) ───────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}plugin_dcv_decks` (
    `id`          VARCHAR(64)  NOT NULL PRIMARY KEY,
    `faction`     VARCHAR(32)  NOT NULL,
    `hero`        VARCHAR(64)  NOT NULL,
    `author`      VARCHAR(100) NOT NULL DEFAULT '',
    `difficulty`  VARCHAR(16)  NOT NULL DEFAULT '' COMMENT 'Easy | Medium | Complex',
    `archetype`   VARCHAR(64)  NOT NULL DEFAULT '' COMMENT 'Aggro, Control, Buildup, Balanced, Combo, WIP (several: Buildup/Combo)',
    `url`         VARCHAR(500) NOT NULL DEFAULT '',
    `deck_uuid`   VARCHAR(36)  NOT NULL DEFAULT '' COMMENT 'id of the deck on the decks API, read from the url',
    `explanation` TEXT         NULL,
    `data`        MEDIUMTEXT   NULL COMMENT 'decklist cache {fr|en: {hero, hero_img, cards}}, refreshed from the admin',
    `fetched_at`  DATETIME     NULL,
    `position`    INT          NOT NULL DEFAULT 0,
    `active`      TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '0: out of the vote (jury refusal, withdrawn)',
    KEY `faction` (`faction`, `position`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One row per (voter, deck). tier 5..1 = S..D, NULL = not placed in the tier list. frustrating = flagged as
-- frustrating to face (not to play). A deck neither placed nor flagged has no row. The primary key is what limits a
-- person to one vote per deck.
CREATE TABLE IF NOT EXISTS `{prefix}plugin_dcv_votes` (
    `user_id`     INT         NOT NULL,
    `deck_id`     VARCHAR(64) NOT NULL,
    `tier`        TINYINT     NULL,
    `frustrating` TINYINT(1)  NOT NULL DEFAULT 0,
    `updated_at`  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`, `deck_id`),
    KEY `deck_id` (`deck_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `{prefix}plugin_dcv_settings` (
    `key`   VARCHAR(64) NOT NULL PRIMARY KEY,
    `value` VARCHAR(255) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO `{prefix}plugin_dcv_settings` (`key`, `value`) VALUES
    ('opens_at',      '2026-11-05 12:00:00'),
    ('closes_at',     '2026-11-09 23:59:59'),
    ('decks_api_url', 'https://decks.alteredcore.org');

-- Submissions of the contest (Decklist submissions_v2.csv), hero spelling and archetype typos fixed.
INSERT IGNORE INTO `{prefix}plugin_dcv_decks` (`id`, `faction`, `hero`, `author`, `difficulty`, `archetype`, `url`, `deck_uuid`, `explanation`, `position`) VALUES
('axiom-della-1', 'Axiom', 'Della', 'Luiginico', 'Complex', 'Aggro', 'https://altered.re/pages/deck?id=01a191a9-5930-7e22-9c16-54a3bfe550ea', '01a191a9-5930-7e22-9c16-54a3bfe550ea', 'Why the 3 uniques are generic: I was looking for uniques that both
Exhaust cards in reserve, to allow an Axiom deck to have some sort of reactive/defensive cards and allow the Della player to feel like their Hero is doing something powerful, since you can ignore the downside if you want;
Provide some extra benefit for having exhausted cards in play;

We are now on three Tik-Toks who create a Brassbug on arrow, still pretty good but not as annoying as double sabotage.

How does the deck play?
Classic aggressive Axiom: Play cheap units to steal expeditions in the early-game, then boost the crap out of them in the mid-to-late-game to win expeditions before running out of resources.

Why does it still work with 20% of the cards swapped?
Most of the cards in the deck are generic, swapping a cheap threat for another or swapping a permanent for another will result in basically the same deck, just with a different flavor.

Swappable cards
Axiom Salvager and Hop-o''-my-Thumb can be swapped for basically any other cheap character;

Kelon Cilinder and Axiom Exhibit can be swapped for any Landmark with a Tap ability;
Mothcatcher Wand may be deemed too complex a card for a starter deck, they too can be swapped for any other Landmark with a Tap ability.', 1),
('axiom-isaree-2', 'Axiom', 'Isaree', 'Matmar', 'Medium', 'Buildup', 'https://altered.re/pages/deck?id=01a18d17-0a8c-7849-81c2-d930bc0829bd', '01a18d17-0a8c-7849-81c2-d930bc0829bd', 'Why the 3 uniques are generic :
The unique reward you for creating tokens, but aren’t essential for create big stats
Any unique that creates aeroliths or rewards the creation of aeroliths will work

The deck :
A complete deck that will teach new players how to play in all game zones, and which will force them to make decisions about clearing the board at the end of the day.
The aim is to create Aeroliths to make use of the sacrifice effects and build up a large reserve for the following day

Why it still works with 20% of the cards swapped:

I reckon we can swap out several cards without disrupting the archetype, even the Exalted ones.
You can try out the cards you like that have cool reserve effects

I’ve deliberately left out cards with support effects so as not to add complexity to the deck; we can add some Paju for even more Aerolith.

Bonus: you can win by playing a big Lucan. And for a new player, that sense of power will make them want to play another game 😄', 2),
('axiom-isaree-3', 'Axiom', 'Isaree', 'Matata', 'Complex', 'Combo', 'https://altered.re/pages/deck?id=01a1a8ec-8772-752f-9a6f-b17c8584e8af', '01a1a8ec-8772-752f-9a6f-b17c8584e8af', 'Why the 3 unique cards are generic:

They can be replaced by any unique card with a reserve effect wich could be activated by the power of the Foundry. The goal here is to have a good unique when played from reserve but which becomes really good with a minimal hand cost for the same effect with Foundry (or other cards doing the same thing).

How to play the deck (3 to 5 key areas a new player can follow):

The deck''s strategy is to put the Foundry permanent earlier as possible. Don''t hesitate to open with the Foundry on the first turn. Il could be also a Kedarm sometimes, or of course 2 plays like a 1 cost and a 2 cost
the deck works with recursivity with the Ouroboros Incaster and Kedarm sustained by the restocking station. Your gameplan is to abuse of your cards like the fisherman, grems, ... or your uniques for their hand cost with all your foundry''s effects and rebounce them with these two bouncer cards.
This deck is a buildup one so it is sensitive to permanent removals, so sometimes you will prefer to not put the Foundry on board but you have other costless options like Kedarm or Fab lab.
Remember that: only the Foundry could activate 2 reserve effects with a single activation. You could do the same with 2 other activations (like Kedarm + Fab lab, or 2 Fab lab or 2 Kedarm) but i will cost you more ressources.
2 Foundry''s effects can''t be cumulated, either a Foundry effect and a Fab lab/Kedarm effect.

Why the deck remains functional even if you replace 20% of the cards:

Like I said earlier, the structure of the deck is its "Foundry effects" cards (enablers), its bounce cards and its payoff cards (fisherman and uniques above all). But the rest of cards are very swappables depending on the player’s preferences. I also put some ratio that could be discuss like only 2 fisherman or 2 Kedarm.

The 8 interchangeable cards (including 3 rares) that can be removed without altering the core of the deck:

Demolition expert
Axiom Salvager
Tik Tok
Nikola Tesla
Medusa
Boom
Grems
Hooked', 3),
('axiom-isaree-4', 'Axiom', 'Isaree', '[ATP]-Bdbou du Kadigir-David', 'Medium', 'Balanced', 'https://altered.re/pages/deck?id=01a1a1eb-621f-7009-bfbe-7b22500c2fca', '01a1a1eb-621f-7009-bfbe-7b22500c2fca', 'The three "unique" cards allow you to create aerolith tokens, ensuring your reserves remain full.
They also enable diverse game plans, offering options like removal or ramp.

The goal of the deck is to generate a massive reserve by creating aeroliths, and to use refineries to build up high stats on low-cost cards.', 4),
('axiom-isaree-5', 'Axiom', 'Isaree', 'Keldeofus', 'Medium', 'Buildup', 'https://altered.re/pages/deck?id=01a1ac9c-8f41-7cb0-9ffb-14931caff06b', '01a1ac9c-8f41-7cb0-9ffb-14931caff06b', 'Why the 3 uniques are generic:
One of them create Aeroliths, always useful for Isaree. Another one use a sacrifice to generate boosts per card in reserve. The last one is less generic but give boosts when using Aeroliths.

How the deck plays (3 to 5 lines a new player can follow):
Empty your hand and fill your reserve to gain a lot of boosts thanks to Anansi and Shortage Supervisor.
Generate Aerolith with your hero power, a Pebble in the pond and the feat.
Hop-o''-my-Thumb allows to generate Aeroliths, place the cards you need in your reserve and empty your hand.
Use Deploy the Shield with the Aeroliths and Manaseed from Ira to boosts all your cards.

Why it still works with 20% of the cards swapped:
Tech lab allows to keep the cards in reserve but the deck could work without it cause you usually use your cards in reserve. Avalanche could be switch with other removals. Little Match Girl works with no cards in hand but also fill your hands, good when you really lack of cards.

The 8 swappable cards (3 of them rares) that can leave without losing the deck''s soul:
Tech Lab Unit
The little match girl
Avalanche
Other cards could be swap ( Reka Magnate ; Make it work or others )', 5),
('bravos-gretel-5', 'Bravos', 'Gretel', 'wozow', 'Easy', 'Aggro', 'https://altered.re/pages/deck?id=01a179dc-1ce7-7e60-8998-5e2c55448703', '01a179dc-1ce7-7e60-8998-5e2c55448703', 'Why the 3 uniques are generic:
These uniques are used to provide stats. They can easily be replaced by draw effects or ramp.

How the deck plays (3 to 5 lines a new player can follow):

The goal of the deck is  to play permanents to gain Rust. Activate your Feats to secure an advantage.

Why it still works with 20% of the cards swapped:

The Gretel build is around his feats, you can replace most of the characters and spell of the deck.

The 8 swappable cards :
-Gather the Pack (R)  can be replace by  Make it Work to play "hands off"
-Carmela, Fast Striker (C)  can be change by Reka Fixer ( C) to get CA
-Bravos Tracer (C) , we can try The Mess for the CA.', 6),
('bravos-gretel-6', 'Bravos', 'Gretel', 'Paulysh', 'Medium', 'Buildup', 'https://altered.re/pages/deck?id=01a1a8ce-486d-7604-aa82-4e3a5097779a', '01a1a8ce-486d-7604-aa82-4e3a5097779a', 'Why the 3 unique cards are generic:
They can be replaced by any unique card that activates the power of a feat. This is the core gameplay of the deck. If they can boost, that''s a bonus.

How to play the deck (3 to 5 key areas a new player can follow):
The deck''s strategy is to hold out while setting up your feats. To do this, you need to reduce your characters'' Fleeting effect as much as possible to cycle through reserve effects. Finally, you need to successfully anchor your boosted characters.

Why the deck remains functional even if you replace 20% of the cards:
The feats are important but interchangeable. Any character that boosts is usable.

The 8 interchangeable cards (including 3 rares) that can be removed without altering the core of the deck:
Fire Rabbit
Ozma
Spirit Wielder
Catch of the Day
Reka Fixer
Spry Scout
The Last Stand', 7),
('bravos-gretel-7', 'Bravos', 'Gretel', 'Nyleirel', 'Easy', 'Aggro', 'https://altered.re/pages/deck?id=01a05e35-ac29-7f89-84db-a1e743498bbd', '01a05e35-ac29-7f89-84db-a1e743498bbd', 'Why the 3 uniques are generic:
These uniques trigger on char gaining Fleeting. You can swap them for CA, flat boosts, or Feat triggering effects

How the deck plays:

The goal is to have a burst of stats, either from the feats (Hold the Line, Rust) or through the uniques giving out boosts when a character gains fleeting

Why it still works with the cards swapped:

This build relies on keeping characters on the board despite having multiple gaining Fleeting naturally, through Aoifes, Protect the Assets, Helping Hand...You can prefer not having those on the board and rather play non fleeting cards or anchoring them

The 8 swappable cards :
-Protect the Assets can be switch for Gather the Pack or Muna Botanist to keep char on the board
-Aoife and Spry Scout can be swapped for CA cards (Fixer, Priya)
-Raksha R can be swapped for Mighty Djinn, for CA', 8),
('bravos-sol-8', 'Bravos', 'Sol', 'wozow', 'Medium', 'Combo', 'https://altered.re/pages/deck?id=01a18e1b-68a3-70ea-a148-99843a026de6', '01a18e1b-68a3-70ea-a148-99843a026de6', 'Why the 3 uniques are generic:
The deck need unique to ramp  for reaching 10 mana earlier in the game!  I play a unique Reka Pedler that has the ability to rush from the reserve while keeping its boosts and removing "fleeting."

How the deck plays (3 to 5 lines a new player can follow):
The goal of this deck is to ramp up to 10 or more mana. Once this objective is reached, you should aim to set up the Mask + Noot combo, applying 7 boosts to the Noot to end the turn and secure a 2-0 victory with the help of Halua.

Why it still works with 20% of the cards swapped:
The deck''s strategy is based on simple principles: playing quickly, ramping, and drawing cards to find your combo.

The 8 swappable cards (3 of them rares) that can leave without losing the deck''s soul:
-Stigma of Cowardice is a card for Sol. It helps make completing the quest easier.
-Halua, Raging Leviathan can be used in the late game to generate card advantage.
-Jumping Frog  is a filler to get some cost 1.
-Hold the Line!   its condition can be tricky to fulfill.', 9),
('bravos-sol-9', 'Bravos', 'Sol', 'Paulysh', 'Easy', 'Aggro', 'https://altered.re/pages/deck?id=01a1a87e-148c-7992-9c81-641084e333be', '01a1a87e-148c-7992-9c81-641084e333be', 'Why the 3 unique cards are generic:
They can be replaced by any unique cards that allow you to skip your turn. If they provide boosts, it''s a bonus for encouraging combos and player progression.

How to play the deck (3 to 5 strategies a new player can follow):
Play with your Halua using cards that allow you to skip your turn and rush cards. Boost your gigantic Halua. Play aggressively with high stats.

Why the deck remains functional even if you replace 20% of the cards:
The core of the deck is based on the rush and pass mechanics and the maneuverability of the cards (low cost). Many cards can therefore be changed as long as this principle is respected.

The 8 interchangeable cards (including 3 rare ones) that can be removed without altering the core of the deck:
Bravos Pathfinder
Catch of the Day
Parliament of Ashes
Issun-boshi
Tengu
Bravos Harpooner
The Shell
Helpful Diver', 10),
('bravos-sol-10', 'Bravos', 'Sol', 'Cernnunos', 'Medium', 'Aggro', 'https://altered.re/pages/deck?id=01a19cc0-ad24-7360-bc50-702dbccfa8e5', '01a19cc0-ad24-7360-bc50-702dbccfa8e5', 'Why the 3 uniques are generic:
The uniques aren''t that important in the deck. I choose some low cost that draws and one big halua that feels like "Sol''s ace character". You can easily put other uniques.

How the deck plays :
Sol loves to pass first, so the deck got a lot of tools to do it. Nephele and Stigmata of cowardice being the best options to do so. The stigmata being also the center of the deck, in early game it allows to build easily Sol''s power, and in late you can juste start your turn with it and play rush card into rush card when your opponent passed, or just plays some "removals".
The deck isn''t really subtile, your goal is to create pile of stats that your opponent won''t be able to overcome.
And don''t sleep on "Hold the line" if you can accomplish it : your halua will be bigger !

The "core" of the deck revolve around Stigmata of cowardice. So as long you keep some 2 mana rush card and stat burst at 2 or 1 mana, the deck will keep it''s flavor.

Card you can swap out :
Cuckoo : the easy boost it can provide are good to accomplished Hold the line, but another card can fit in that role.
Priya : the deck got already 2 must have 4 cost (Nephle and Stigmata), priya can bit a bit too much, something at a lower cost can be a good option.
Halua : despite being "THE boss monster" of a Sol deck, it''s a card "high risk/ high reward" if you don''t like it, you can avoir it. (but be carefull to add a way to draw instead : lowering the mana cost of your deck is dangerous without a lot of draw)', 11),
('lyra-nadir-11', 'Lyra', 'Nadir', 'Nyleirel', 'Medium', 'Balanced', 'https://altered.re/pages/deck?id=01a18c85-195c-73cf-a978-6a4c5a5a38cc', '01a18c85-195c-73cf-a978-6a4c5a5a38cc', 'Hero : Nadir
Difficulty : Medium (but Nadir by itself can already be a bit to control)
Archetype : Balanced
decklist : https://altered.re/pages/deck?id=01a18c85-195c-73cf-a978-6a4c5a5a38cc

Why the 3 uniques are generic:

The uniques are here for CA and allow the boost(s) gain for Anansi and Magpeng. Any card that can draw and/or add a card in reserve is good to go.

Why it still works with the cards swapped:
You can focus more on one biome or another. Magpeng / Anansi / Signet can be stats spikes but they require resources in reserve than you might not have and prefer to focus on flat stats from hand

The 8 swappable cards :
Martengale (eg: for Bassist)
Djinn (good in early but less in mid/late game)
Magpeng or Wisp
Control cards (Zou, Requiem) can be traded for other gestions, according to the facing deck', 12),
('lyra-nadir-12', 'Lyra', 'Nadir', 'Nefenrhys', 'Medium', 'Balanced', 'https://altered.re/pages/deck?id=01a18e77-d606-7e49-a63d-6d4d2d17933c', '01a18e77-d606-7e49-a63d-6d4d2d17933c', 'Why the 3 uniques are generic:

This deck specializes in Forest and Mountain biomes. It''s possible to play without the Ocean biome thanks to Nadir''s ability. Biome management is the deck''s main focus.

The challenge is to achieve the mono-water biome. This will require replacing it with a Nadir biome, or using more technical cards like Diocles or the Station.

Why it still works with 20% of the cards swapped:

The deck blocks the opponent in Forest and Mountain and advances through these biomes. The chosen cards have good stats relative to their cost, but it''s possible to replace them with effect cards that have decent stats in the two main biomes.

The 8 swappable cards :
Reka Ropedancer
Martengale
Nyala (R)', 13),
('lyra-nadir-13', 'Lyra', 'Nadir', 'Elwiwi', 'Complex', 'Control', 'https://altered.re/pages/deck?id=01a196d6-876e-7d6e-8201-c99db5fe9eb5', '01a196d6-876e-7d6e-8201-c99db5fe9eb5', 'This Nadir deck is a Control + Card Advantage build, focused on controlling card draw and Expedition biomes.

The common cards are generally flexible, with 3 Contortionists and the Will-o''-the-Wisps being easy to replace, alongside 1 Djinn, 1 Tag and 1 Requiem in the rare slots.

It''s a complex deck with a very high skill ceiling, but surprisingly easy to pick up, even for beginners, as it relies on Lyra''s core mechanics.

The deck offers huge room for improvement as players learn to optimize their decisions and resource management.

The 3 uniques should focus on card draw and moving cards into reserve, reinforcing Nadir''s core strategy without locking the deck into a single game plan.', 14),
('lyra-yeong-gi-14', 'Lyra', 'Yeong-gi', 'Beneko', 'Medium', 'Buildup', 'https://altered.re/pages/deck?id=01a18bd4-8558-7366-b011-b426944cd209', '01a18bd4-8558-7366-b011-b426944cd209', 'One of the decklist we worked the most with Lyra friends.

Strength :
The strong point of this decklist is to always keep body on board with resupply effect in order to have a strong CA.
Kodama able to anchor itself
Cat''s Cradle in order to adjust your boad according to the biome/opponent
Great CA ( Sloth, Qorgan Phantom, Aloe Vera, Parliament of ashes)
a well-distributed statistic

Weakness :
Possibility to quick lose your board if you fail your hero power on the bad moment.
Kodama and Sloth can be useless in endgame (if in hand) due to sleep effect if you just need stats.

The Mia unique will have 2 benefits:
be able to anchor 2 body (with the unique effect and the :discard: )
give boost to your anchor body and be able to adapt according your opponent turn. (and be less sensitive to direct attack on your unique)

Many change can be performed on the deck according to you preferences like :
Sap
Clot cocon
Bastet
Skunk
Qorgan
...

Hope it will help you to have fun With our GOAT Yeong-gi', 15),
('muna-kauri-15', 'Muna', 'Kauri', 'Matata', 'Medium', 'Balanced', 'https://altered.re/pages/deck?id=01a1aaff-d5f5-7aa4-9033-37eea3692703', '01a1aaff-d5f5-7aa4-9033-37eea3692703', 'Why the 3 unique cards are generic:

They can be replaced by another uniques which make the opponent exhausted resuply (it works with simple resupply but it''s a better gift to your opponent)

How to play the deck (3 to 5 key areas a new player can follow):

the goal of the deck is to do a lot of false gifts to your opponent in return to which you have a big amount of stats. Don''t hesitate to abuse of these gifts when you have payoff on board (Picnic areas, Gran Bwa, Noosh)
Your permanent "Picnic area" is here to increase these stats, so more you put it on the board earlier, more it will rewards you.
Your key cards are the burrowing noosh, the Gran Bwa. Try to abuse of them by anchoring them befor the end of the day, and they will increase with the natural draw of your opponents the next morning. The noosh could be anchored with your botannists and your Reka agronomist unique.
Your sap duende is here to steal the boosts from an opponent character, but also to switch boosts between two of your own characters.

Why the deck remains functional even if you replace 20% of the cards:

This deck works with enablers and payoff which are very identified. The enablers give an exhausted resupply wherease your payoff increase your board presence with these gifts.
But some other cards are here to bring other game plan. These cards could easily be replaced.

The 8 interchangeable cards (including 3 rares) that can be removed without altering the core of the deck:

Jack Frost
Lost in woods
Requiem
Colorfull Cuckoo
the rabits could be past in common to offer some other possibilities (like soar)
Sap Duende
You could cut Gran Bwa to reduce the cost of your deck (but it''s a good card in the deck)
You could switch rarities for the botannists too but you will do better gifts (but it''s possible !)', 16),
('muna-kauri-16', 'Muna', 'Kauri', 'Cernnunos', 'Easy', 'Aggro', 'https://altered.re/pages/deck?id=01a18bf6-9c65-708c-be23-6ef9990fe8aa', '01a18bf6-9c65-708c-be23-6ef9990fe8aa', 'Why the 3 uniques are generic :
The important things about those uniques it''s to create tokens or boost all your character. those 2 effect are pretty common. You can also focus on draw effect if you prefere.
The 3 I chose got boost + draw, token + boost and draw + token, to show what the deck need in general.

How the deck plays :
This deck is about having a lot of character on the board, Kauri''s power will make you draw naturally so use this advantage to have a lot of small character on the board ! This kind of strategy can give you a bit of advance in the early game, Be carefull, in the later, it won''t be enough to win ! But you can count on the townhall and some of your uniques to boost your littles guys to create a powerfull army !

The deck is not really fixed, you can try other card to make it works ! The global strategy is simple, need small character, need some draw to not exhaust yourself and need some boost. You can easily swap a card for something that fill the same role. (some exemple below)

Cards you can swap out :
Corrupted Jeanne, even if she''s a power full way to constently have character on you board, she can be a bit hard to play in the early game, so if don''t like it, don''t hesitate to change it for another option. (card with the anchored mechanics works also well)
Soul Encounter, the spell is strong because it''s flexible, but it''s not something that fit totally the global idea of the deck.
Bumblebeet, one of the small character of the deck you can swap out for another, the card is nice but won''t be really do much in a lot of cases, so feel free to try others character instead.', 17),
('muna-turuun-17', 'Muna', 'Turuun', 'Vader_MIB', 'Easy', 'Buildup', 'https://altered.re/pages/deck?id=01a1a361-980d-79d3-8c7c-67d51a889277', '01a1a361-980d-79d3-8c7c-67d51a889277', 'Uniques : 5 mana giga Sons of Naos with ramp. I chose the draw gift over resupply or create mana seed because it''s a little bit better if some cards are not resupplied and giving mana seed is, against this deck that gifts cards, a threat worse than draw.

I really like referees for their versatility and opportunity to remove everything, even bug strong perma. However, they could be swapped as they are still expensive.
Skunks could replace them to be able to shoot a Son of Naos T2 when you got no sustenance.
Update : replacement of dapengs by skunks, it''s better.

Swappable commons : probably kitsunes (for foxes ?), Muna caregivers also.

Here''s a take on Turunn that enables to show up Ploutos, who, once set up, is quite oppressive.', 18),
('muna-turuun-18', 'Muna', 'Turuun', 'Laujhik', 'Complex', 'Combo', 'https://altered.re/pages/deck?id=01a1a086-7e10-71ea-895c-566c55c5c1db', '01a1a086-7e10-71ea-895c-566c55c5c1db', 'Why the 3 uniques are generic :
The important things about those uniques are that they help with ramp (reduction cost from reserve here) or they can be used as after you. In this deck, the ones I chose are draw effects and token spawn in the opponent''s expedition to help with the stats stabilization for the pegasus effect. It can also be use with Turuun''s effect to spawn a token in your expedition to fight for an expedition.

How the deck plays :
This deck is about ramping enough to be able to play around the opponent, stabilizing the stats in every expedition to win with a pégasus that will ascend both of your expeditions. In the early game, the deck needs to slow the game down and set up your plan with ramp and draw. Turuun is the best hero to do so, as it can optimize most of the important cards to draw more or balance the stats with token copies.

The deck also has a lot of stats ( Daughter of Yggdrasil, raksha…) and can win with the expedition if the opponent is too slow.

To optimize the deck, beauty sleep is obviously a card worth considering but not in the original deck because of the ban.

Key cards :
Naos: you want to set one or two as soon as possible, it gives you everything you want.
Pegasus: your most important win condition.
Soar: best after you of the deck, helps with your cuckoos and your early expedition.

Cards you can swap out :

Resentful Robin : Any one-drop with small stats like rabbit farmer (rare mostly) or bumblebeet could be used to help early game and balance the stats later for the winning turn.
Kauri intervention : Other 1 mana spells could be use as after you.
Mana channeling: can be swapped if you want to fight more for the expedition and be more dépendent on your naos for the setup.', 19),
('muna-turuun-19', 'Muna', 'Turuun', 'Luiginico', 'Medium', 'Balanced', 'https://altered.re/pages/deck?id=01a19c24-09b0-7940-b9e0-bf62f383f909', '01a19c24-09b0-7940-b9e0-bf62f383f909', 'Why the 3 uniques are generic: Some people will tell you that Turuun needs a unique Loki to function, I disagree, it doesn''t matter how many cards you give to your opponent if your have more 1-drops than them.
Some generic -> Each player draws a card will work well in any Turuun deck.

How does the deck play?
Fill both player''s hands with cards then either:
Gain a lot of value with Grand Bwa and/or Burrowing Noosh if you think your opponent is not running enough removal
Play a bunch of value-1-drops if you think your opponent is not playing enough characters.

Why does it still work with 20% of the cards swapped?
Both Muna in general, and the list of "gift" cards in particular, is plentiful with good, efficient, powerful cards that any deck can make use of, I can see this very deck working in the exact same way with even 50% of the cards swapped.

Swappable cards:
All of the 1-drops can be swapped for other 1-drops (except Rabbit Farmer): The Ugly Duckling is going to be good here, Soar is going to be good here, Floral Tent is going to be good here etc...
Kitsune and Reka Gatherer can be swapped for any of the Seeds of Unity cards that generate different kinds of gifts;
Smoking Skunk is here to provide a small speedbump to removal-heavy decks, it can be swapped for any tech/splashy rare, like Loki;
Newton''s Law can be swapped for Mana Reaping or any other form of removal', 20),
('muna-kauri-21', 'Muna', 'Kauri', 'Matata', 'Easy', 'Aggro', 'https://altered.re/pages/deck?id=01a1ac90-fe4b-7db5-bd3d-f59f6fb883b7', '01a1ac90-fe4b-7db5-bd3d-f59f6fb883b7', 'Why the 3 unique cards are generic:

We search here uniques with Pasiphae effect. Indeed, Kauri put a token in opponent companion expedition once every 2 turns. So this deck search to turn that in an advantage for the Kauri player. You search to have a maximum of Pasiphae in the deck (3 Pasipahae herself and 3 uniques which do the same kind of powerfull things)

How to play the deck (3 to 5 key areas a new player can follow):

The deck''s strategy is to rush, so you have to take advantage quickly because if the game is during to long you will certainly miss gaz.
Your strategy consist to put some woolybacks on the opponnent field, take a lot of after you with some little plays and put a Pasiphae or a unique to take expeditions. Your gargoyles, soars and ducks will help with the ascend capacity.
The better advise that I could give is to go forward, even if the opponnent try to stop as well as he/she can. Don''t stop the agression.
Don''t hesistate to do some token gifts at your opponent.

Why the deck remains functional even if you replace 20% of the cards:

The deck DNA is the agression. If you replace some cards without change its DNA it is all good. You need to keep all the cards which give some tokens, all the very overstated characters (Pasiphae and uniques) and some ascend capacities to take expeditions by surprise.
But for the rest of the cards, it depends on the player''s preference. The only rule is to keep a low curve of mana to keep the deck aggressive.

The 8 interchangeable cards (including 3 rares) that can be removed without altering the core of the deck:

Raksha
Drawsy dodo
Colorfull cuckoo (you don''t necessary need this card in 3 copies but it''s a good card to endure the gifts of  tokens
The Ugly Duckling could be replace by other cards like Smoking Skunk or the ascended trooper for exemple', 21),
('ordis-matz-20', 'Ordis', 'Matz', 'Luiginico', 'Medium', 'Buildup', 'https://altered.re/pages/deck?id=01a1a63b-e091-73da-a09e-173bcfc36131', '01a1a63b-e091-73da-a09e-173bcfc36131', 'Why the 3 uniques are generic:
Most landmarks now require you to exhaust them to use their ability, so having some cool uniques to ready them is pretty cool, also, Matz doesn''t care too much about a resupply, since it has so many Landmarks in the deck.

How the deck plays?
The deck is called "The Obvious Thing" because the goal of the deck is incredibly straightforward: just use your hero ability ASAP and get a The Reunion in play ASAP.

Why it still works with 20% of the cards swapped:
The best part about Matz is the versatility, any and all Landmarks can be swapped for other landmarks with the same cost, any and all the characters can be swapped for other curve-filler and/or set-up helpers.

Swappable cards:
Reka Investor can be swapped with any Manaseed/Aerolith generators
Aegis Templar is just a powerful 1-drop, can be swapped for any other cheap character
Most Matz players have already abandoned Astrape with the release of Roots, I haven''t, you can
Armored Jammer is a double sabotage card, can be swapped for Aerolith Reef', 22),
('ordis-zhen-21', 'Ordis', 'Zhen', 'noobiwow', 'Medium', 'Balanced', 'https://altered.re/pages/deck?id=01a0c018-2e74-778e-a5d6-320190de3491', '01a0c018-2e74-778e-a5d6-320190de3491', 'Why are the 3 uniques generic?
The deck mainly needs two unique effects: Mana Seed generation and card draw. Mana Seeds let Zhen place stats or Elevation on either expedition to keep pressure on both sides. In this deck any unique that creates Mana Seeds or benefits from Elevation without requiring a specific expedition or condition will work.

How does the deck play?
Play aggressively early using Elevation and Cable Car Station for card draw in early turns and putting pression on opponent by winning expeditions. Then either keep pushing your lead or shift into a more reactive game plan with Sabotage. The uniques provide extra stats, after you or card advantage to support both plans.

Why does it still work with 20% of the cards swapped?
The deck''s core comes from the newest sets. Older cards are flexible and can be replaced with more aggressive or controlling options without changing the strategy or the spirit of the deck.

Swappable cards
Tiny Jail can be replaced by Strategic Deployment or any other spell that deals with characters already in play.
Melusine and Adamant Receptionist can be swapped for the Gargoyles if you want to make the deck more aggressive.
Seeker Howl is mainly included to enable stronger aggressive turns and can easily be replaced with a more generic option.
Astrape is more of a gimmick in this list and can also be replaced with a more consistent card, such as one with an Elevation or card draw effect.', 23),
('ysmir-moyo-22', 'Ysmir', 'Moyo', 'Yutsa', 'Complex', 'Control', 'https://altered.re/pages/deck?id=01a18933-c42c-7ddc-9def-6dc96b6c686e', '01a18933-c42c-7ddc-9def-6dc96b6c686e', 'The 3 uniques are generic to every Moyo build. They provide card advantage and value when playing 4+ spells which is what Moyo wants to do

How to play :

The deck wants to play the control gameplan, with powerfull 4 cost spells that discard. You also have conjuring seal to get a lot of cards in hand. The decks wants to have some "after you" then discard powerful cards while creating a Moth token with Moyo''s power.

The uniques are here to help in the midgame, if you can play a unique and play a 4 cost spell, especially if you do it day 3 (5 mana) with the help of a mana seed or a reduce cost in reserve it can be a powerful turn to do a 2-0.

In late game you have 2 powerfull 7 cost spells, one that is on the discard side and the other which is focused on creating a lot of moths tokens. Maleros can be a powerful way to make an additional after you while putting up some stats. Flutter of Moths can be played cheaply with The infirmary and a Rime Frost.

Also having Maleros and Finisher is cool and thematic to Moyo even if it''s not the most powerful play', 24),
('ysmir-sam-23', 'Ysmir', 'Sam', 'LuigiPoliakoff', 'Complex', 'Control', 'https://altered.re/pages/deck?id=01a1893e-3129-702d-993c-f06802de4564', '01a1893e-3129-702d-993c-f06802de4564', 'The deck is quite complex to master but surely easy to learn as the goal is first to unlock the hero''s ability, playing cards that fill the reserve while fueling the hand. Beginners will surely follow this principles to learn the deck.

The list also emphasizes on cards that look terrible in hand (stargazer) but are strong from reserve, and include some resupply effects in addition to the draw-discard core.

Once done, benefit from after you support effects in reserve to react to your opponent''s plays, then try to surprise them with strong burst (removal or stagnation stigma). The key is to know what card to discard with Sam depending on the situation.

The 3 uniques showcase 3 different Sam''s playstyle hence are versatile: either boost distribution when discarding cards, either strong burst if discarding your whole hand, either some hero power enabler.

Swappable cards are legion: the weaker ones (stargazer, spycraft) and the good ones but quite universal (reka supporter, baba yaga), including questionnable rare slots (greater good is sufficient in common, rare stigma, skarabru).', 25);

-- ─── Hidden creatures (features/hidden-creatures) ──────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}plugin_hc_creatures` (
    `id`           VARCHAR(64)  NOT NULL PRIMARY KEY,
    `name_fr`      VARCHAR(100) NOT NULL DEFAULT '',
    `name_en`      VARCHAR(100) NOT NULL DEFAULT '',
    `image_normal` VARCHAR(255) NOT NULL DEFAULT '' COMMENT 'uploads/… ; empty: the component''s cotton ball',
    `image_click`  VARCHAR(255) NOT NULL DEFAULT '',
    `updated_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `{prefix}plugin_hc_spots` (
    `id`          VARCHAR(64)  NOT NULL PRIMARY KEY,
    `creature_id` VARCHAR(64)  NOT NULL,
    `pages`       VARCHAR(500) NOT NULL DEFAULT '' COMMENT 'page slugs separated by spaces, * for all',
    `rule`        VARCHAR(255) NOT NULL DEFAULT 'load' COMMENT 'load | scroll-end | event:<name> | link:<url>',
    `code`        VARCHAR(100) NOT NULL DEFAULT '' COMMENT 'contest code shown on a find',
    `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY `creature_id` (`creature_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `{prefix}plugin_hc_finds` (
    `user_id`  INT         NOT NULL,
    `spot`     VARCHAR(64) NOT NULL,
    `found_at` DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`, `spot`),
    KEY `spot` (`spot`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Réunion Events (features/events) ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}plugin_re_settings` (
    `key`   VARCHAR(100) NOT NULL PRIMARY KEY,
    `value` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Tournament Reports (features/tournaments) ────────────────────────────────

-- tournament-reports v2.1.0 — full schema
--
-- Tournament data lives entirely on GameApi and is fetched live on every read
-- (see inc/functions.php) — nothing about it is cached or overridden locally
-- anymore, so there is no {prefix}plugin_tr_tournaments table.

-- Settings
CREATE TABLE IF NOT EXISTS `{prefix}plugin_tr_settings` (
    `key`   VARCHAR(100) NOT NULL PRIMARY KEY,
    `value` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- api_url: GameApi's base URL. api_key: GameApi's adjustment key (only used
-- when correcting a result — reads use the logged-in admin's own session).
INSERT IGNORE INTO `{prefix}plugin_tr_settings` (`key`, `value`) VALUES ('api_url', '');
INSERT IGNORE INTO `{prefix}plugin_tr_settings` (`key`, `value`) VALUES ('api_key', '');

-- ─── Plugins (transitional until PR 2 removes plugins/) ───────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}plugins` (
    `id`               VARCHAR(100) NOT NULL PRIMARY KEY,
    `is_active`        TINYINT(1)   NOT NULL DEFAULT 0,
    `version`          VARCHAR(20)  DEFAULT NULL,
    `sql_installed_at` DATETIME     DEFAULT NULL,
    `installed_at`     DATETIME     DEFAULT CURRENT_TIMESTAMP,
    `activated_at`     DATETIME     DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Feedback rate limiting ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}feedback_rate_limit` (
    `kc_sub`  VARCHAR(64)   NOT NULL COMMENT 'Keycloak subject (unique user ID)',
    `last_at` INT UNSIGNED  NOT NULL COMMENT 'Unix timestamp of last submission',
    PRIMARY KEY (`kc_sub`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Local login IP rate limiting ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `{prefix}login_rate_limit` (
    `ip_hash`      CHAR(64)      NOT NULL COMMENT 'SHA-256 hex digest of client IP address',
    `attempts`     INT UNSIGNED  NOT NULL DEFAULT 1 COMMENT 'Failed login attempts within current window',
    `window_start` INT UNSIGNED  NOT NULL COMMENT 'Unix timestamp when current window started',
    PRIMARY KEY (`ip_hash`),
    KEY `idx_login_rl_window` (`window_start`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


-- --- Seed / demo data -------------------------------------------------------

INSERT IGNORE INTO `{prefix}footer_links` (`id`, `label_en`, `label_fr`, `url`, `icon`, `column_num`, `sort_order`, `created_at`) VALUES
(1, 'News', 'News', '/pages/news', 'fa-solid fa-newspaper', 2, 1, '2026-05-13 18:00:00'),
(2, 'RSS', 'RSS', '/pages/rss', 'fa-solid fa-square-rss', 2, 4, '2026-05-13 18:02:21'),
(3, 'Altered.gg', 'Altered.gg', 'https://www.altered.gg', 'fak fa-altered-swirl', 3, 5, '2026-05-13 18:03:52'),
(4, 'Board Game Arena', 'Board Game Arena', 'https://boardgamearena.com/', 'fak fa-bga', 3, 6, '2026-05-13 18:04:11');

INSERT IGNORE INTO `{prefix}group_permissions` (`id`, `group_id`, `section`) VALUES
(1, 1, 'altered-json'),
(2, 1, 'announcement'),
(4, 1, 'banner'),
(5, 1, 'categories'),
(6, 1, 'community-builders'),
(7, 1, 'dashboard'),
(9, 1, 'footer'),
(10, 1, 'groups'),
(11, 1, 'homepage'),
(12, 1, 'logo'),
(13, 1, 'maintenance'),
(14, 1, 'media'),
(15, 1, 'nav'),
(16, 1, 'news'),
(17, 1, 'pages'),
(18, 1, 'plugins'),
(19, 1, 'privacy'),
(20, 1, 'project-categories'),
(21, 1, 'projects'),
(22, 1, 'settings'),
(23, 1, 'sidebar'),
(25, 1, 'user-menu'),
(26, 1, 'users'),
(27, 1, 'rss'),
(28, 1, 'shortcodes'),
(29, 1, 'uniques-format'),
(30, 1, 'events-settings'),
(31, 1, 'tournament-manage'),
(32, 1, 'tournament-settings'),
(33, 1, 'tournament-ranking'),
(34, 1, 'deck-vote'),
(35, 1, 'hidden-creatures'),
(36, 1, 'features'),
(37, 1, 'cardref-cards'),
(38, 1, 'cardref-lore'),
(39, 1, 'cardref-releases'),
(40, 1, 'cardref-index'),
(41, 1, 'cardref-formats'),
(42, 1, 'cardref-banlists'),
(43, 1, 'cardref-rulings');

INSERT IGNORE INTO `{prefix}nav_items` (`id`, `parent_id`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`, `is_iframe`, `is_blank`, `is_fullwidth`, `hide_label`, `is_sidebar_toggle`, `is_separator`, `is_section_header`, `created_at`) VALUES
(1, NULL, 'Home', 'Accueil', '/pages/index', 'fa-solid fa-house', 10, 1, 0, 0, 0, 0, 0, 0, 0, '2026-05-13 14:21:02'),
(2, NULL, 'News', 'News', '/pages/news', 'fa-solid fa-newspaper', 20, 1, 0, 0, 0, 0, 0, 0, 0, '2026-05-13 14:21:02'),
(3, NULL, 'Cards', 'Cartes', '/pages/cards', 'fa-solid fa-layer-group', 30, 1, 0, 0, 0, 0, 0, 0, 0, '2026-05-13 14:21:02'),
(4, NULL, 'Decks', 'Decks', '/pages/decks', 'fa-solid fa-table-list', 40, 1, 0, 0, 0, 0, 0, 0, 0, '2026-05-13 14:21:02'),
(5, NULL, 'Menu', 'Menu', '#', 'fa-solid fa-bars-staggered', 999, 1, 0, 0, 0, 1, 1, 0, 0, '2026-05-13 15:57:57'),
(6, NULL, 'Bugs', 'Bugs', '/pages/feedback', 'fa-solid fa-bug', 1001, 1, 0, 0, 0, 1, 0, 0, 0, '2026-05-17 20:39:11');

-- Consolidated Deck Contest Vote settings in {prefix}site_settings (matches migration_012)
INSERT IGNORE INTO `{prefix}site_settings` (`key`, `value`) VALUES
    ('dcv_opens_at',      '2026-11-05 12:00:00'),
    ('dcv_closes_at',     '2026-11-09 23:59:59'),
    ('dcv_decks_api_url', 'https://decks.alteredcore.org');

-- Consolidated Hero Tier List nav item (matches migration_013)
INSERT INTO `{prefix}nav_items` (`parent_id`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`)
SELECT NULL, 'Hero tier list', 'Tier list des héros', '/pages/hero-tier-list', 'list-ordered', 35, 1 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `{prefix}nav_items` x WHERE x.`url` = '/pages/hero-tier-list');

INSERT IGNORE INTO `{prefix}news` (`id`, `category_id`, `slug`, `title_en`, `title_fr`, `content_en`, `content_fr`, `excerpt_en`, `excerpt_fr`, `image`, `youtube_url`, `published_at`, `is_published`, `created_at`, `updated_at`) VALUES
(1, 1, 'demo-news-article', 'Demo news article', 'Article de démo', '<p>This is a demo news article. Replace this content from the admin panel.</p>', '<p>Ceci est un article de démo. Remplacez ce contenu depuis le panneau d''administration.</p>', 'Demo news article excerpt.', 'Extrait de l''article de démo.', NULL, NULL, '2026-01-01 12:00:00', 1, '2026-01-01 12:00:00', '2026-01-01 12:00:00');

INSERT IGNORE INTO `{prefix}news_categories` (`id`, `name_en`, `name_fr`, `slug`, `is_hidden`, `sort_order`, `created_at`) VALUES
(1, 'News', 'News', 'news', 0, 0, '2026-05-13 19:27:09'),
(2, 'Lore', 'Lore', 'lore', 0, 0, '2026-05-16 23:48:00');

INSERT IGNORE INTO `{prefix}sidebar_items` (`id`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`, `is_separator`, `is_section_header`, `is_blank`, `created_at`) VALUES
(1, 'Start Here', 'Pour Commencer', '#', '', 1, 1, 0, 1, 0, '2026-05-13 18:06:01'),
(2, 'What is Altered', 'Qu''est-ce qu''Altered ?', 'https://www.altered.gg/the-game/what-is-altered', 'fak fa-altered-swirl', 2, 1, 0, 0, 1, '2026-05-13 18:06:25'),
(3, 'How to Play', 'Comment jouer ?', 'https://www.altered.gg/the-game/how-to-play', 'fa-solid fa-graduation-cap', 3, 1, 0, 0, 1, '2026-05-13 18:06:46'),
(4, 'Play Altered Online', 'Joue à Altered en ligne', 'https://boardgamearena.com/gamepanel?game=altered', 'fak fa-bga', 4, 1, 0, 0, 1, '2026-05-13 18:07:12');


INSERT IGNORE INTO `{prefix}user_groups` (`id`, `name`, `slug`, `color`, `icon`, `can_access_admin`, `can_delete`, `can_publish`, `can_create`, `can_edit`, `can_readonly_all`, `can_preview`, `created_at`) VALUES
(1, 'Admin', 'admin', '#f59e0b', 'fa-solid fa-crown', 1, 1, 1, 1, 1, 0, 1, '2026-05-13 14:21:02'),
(2, 'Editors', 'editors', '#3b82f6', 'fa-solid fa-pen', 1, 1, 1, 1, 1, 0, 0, '2026-05-13 14:21:02'),
(3, 'Users', 'users', '#6b7280', 'fa-solid fa-user', 0, 0, 0, 1, 1, 0, 0, '2026-05-13 14:21:02');

INSERT IGNORE INTO `{prefix}user_menu_items` (`id`, `type`, `system_key`, `label_en`, `label_fr`, `url`, `icon`, `sort_order`, `is_visible`, `admin_only`, `created_at`) VALUES
(1, 'system', 'email_display', NULL, NULL, NULL, NULL, 10, 1, 0, '2026-05-13 14:21:02'),
(2, 'system', 'account', 'My account', 'Mon compte', NULL, 'circle-user', 20, 1, 0, '2026-05-13 14:21:02'),
(3, 'system', 'admin', 'Admin', 'Admin', NULL, 'gauge', 30, 1, 1, '2026-05-13 14:21:02'),
(4, 'separator', NULL, NULL, NULL, NULL, NULL, 40, 1, 0, '2026-05-13 14:21:02'),
(5, 'system', 'theme', 'Theme', 'Thème', NULL, 'contrast', 50, 1, 0, '2026-05-13 14:21:02'),
(6, 'system', 'language', 'Language', 'Langue', NULL, 'globe', 60, 1, 0, '2026-05-13 14:21:02'),
(7, 'separator', NULL, NULL, NULL, NULL, NULL, 70, 1, 0, '2026-05-13 14:21:02'),
(8, 'system', 'logout', 'Sign out', 'Déconnexion', NULL, 'log-out', 80, 1, 0, '2026-05-13 14:21:02');

-- Initial local Super Admin is seeded by sql/bootstrap.php using AC_INIT_ADMIN_PASSWORD
-- (or a random generated password logged once to STDERR) — never hardcode default credentials here (ADM-007).

SET foreign_key_checks = 1;
