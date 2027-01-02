use sqlx::MySqlPool;
use tracing::info;

use crate::error::{Result, StackToolsError};
use crate::prefix::{get_setting, prefixed_table, save_setting, validate_table_prefix};

/// Seed version stored in `{prefix}site_settings` under `stack_seed_version`
/// (exact match to `SEED_VERSION = '5'` in `docker/stack/seed.php`).
pub const SEED_VERSION: &str = "5";
pub const SEED_SETTING_KEY: &str = "stack_seed_version";
pub const SEED_SITE_NAME: &str = "Altered Re:Union";
pub const SEED_LOGO_PATH: &str = "docker/stack/reunion-logo.png";

/// Options controlling [`run_seed`].
#[derive(Debug, Clone, Default)]
pub struct SeedOptions {
    pub prefix: String,
    /// When `true`, re-applies the seed even if `stack_seed_version == SEED_VERSION`.
    pub force: bool,
}

impl SeedOptions {
    pub fn new(prefix: impl Into<String>) -> Self {
        Self {
            prefix: prefix.into(),
            force: false,
        }
    }
}

/// Summary returned by [`run_seed`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeedReport {
    pub skipped: bool,
    pub seed_version: &'static str,
    pub top_level_inserted: usize,
    pub children_inserted: usize,
}

/// Top-level navigation item in the local stack seed menu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NavMenuTop {
    pub label_en: &'static str,
    pub label_fr: &'static str,
    pub url: &'static str,
    pub icon: &'static str,
    pub hide_label: bool,
    pub children: Vec<NavMenuChild>,
}

/// Child entry under a top-level dropdown menu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NavMenuChild {
    Section {
        label_en: &'static str,
        label_fr: &'static str,
    },
    Link {
        label_en: &'static str,
        label_fr: &'static str,
        url: &'static str,
        icon: &'static str,
        description_en: &'static str,
        description_fr: &'static str,
    },
    Separator,
}

/// Returns `true` when `url` opens in a new tab (`is_blank = 1`),
/// matching `preg_match('#^https?://#', $url)` in `docker/stack/seed.php`.
pub fn is_external_url(url: &str) -> bool {
    url.starts_with("http://") || url.starts_with("https://")
}

/// Exact navigation menu definition from `docker/stack/seed.php` (`SEED_VERSION = 5`).
pub fn default_seed_menu() -> Vec<NavMenuTop> {
    vec![
        NavMenuTop {
            label_en: "Cards",
            label_fr: "Cartes",
            url: "/pages/cards",
            icon: "fak fa-collection",
            hide_label: false,
            children: vec![
                NavMenuChild::Section {
                    label_en: "Card database",
                    label_fr: "Base de cartes",
                },
                NavMenuChild::Link {
                    label_en: "Search",
                    label_fr: "Rechercher",
                    url: "/pages/cards",
                    icon: "fa-solid fa-magnifying-glass",
                    description_en: "Every card, with filters",
                    description_fr: "Toutes les cartes, avec filtres",
                },
                NavMenuChild::Link {
                    label_en: "Scan",
                    label_fr: "Scanner",
                    url: "/pages/qrscan",
                    icon: "fa-solid fa-qrcode",
                    description_en: "Identify a card with your camera",
                    description_fr: "Identifier une carte avec la caméra",
                },
                NavMenuChild::Section {
                    label_en: "Game settings",
                    label_fr: "Réglages du jeu",
                },
                NavMenuChild::Link {
                    label_en: "Alt art preferences",
                    label_fr: "Préférence alt art",
                    url: "/pages/ownership-alt-arts",
                    icon: "fa-solid fa-brush",
                    description_en: "Choose which art BGA shows",
                    description_fr: "Choisir les illustrations affichées sur BGA",
                },
                NavMenuChild::Link {
                    label_en: "Balance Patch",
                    label_fr: "Patch d'équilibrage",
                    url: "/pages/current-suspensions-errata-bans",
                    icon: "fa-solid fa-scale-balanced",
                    description_en: "Current suspensions, errata and bans",
                    description_fr: "Suspensions, errata et bans en cours",
                },
                NavMenuChild::Section {
                    label_en: "My collection",
                    label_fr: "Ma collection",
                },
                NavMenuChild::Link {
                    label_en: "Digital Ownership",
                    label_fr: "Propriété numérique",
                    url: "/pages/ownership",
                    icon: "fa-solid fa-key",
                    description_en: "Your digital cards",
                    description_fr: "Tes cartes numériques",
                },
                NavMenuChild::Link {
                    label_en: "Physical Collection",
                    label_fr: "Collection Physique",
                    url: "/pages/playset?tab=playset",
                    icon: "fa-solid fa-object-group",
                    description_en: "Track your physical playset",
                    description_fr: "Ton playset de cartes papier",
                },
            ],
        },
        NavMenuTop {
            label_en: "Decks",
            label_fr: "Decks",
            url: "/pages/decks",
            icon: "fa-solid fa-box",
            hide_label: false,
            children: vec![
                NavMenuChild::Section {
                    label_en: "Decks",
                    label_fr: "Decks",
                },
                NavMenuChild::Link {
                    label_en: "Decks",
                    label_fr: "Decks",
                    url: "/pages/decks",
                    icon: "fa-solid fa-box",
                    description_en: "Community decks and your own",
                    description_fr: "Les decks de la communauté et les tiens",
                },
                NavMenuChild::Section {
                    label_en: "Competition",
                    label_fr: "Compétition",
                },
                NavMenuChild::Link {
                    label_en: "Tournament Decklists",
                    label_fr: "Listes de tournoi",
                    url: "/pages/tournaments",
                    icon: "fa-solid fa-trophy",
                    description_en: "Decks played in tournaments",
                    description_fr: "Les decks joués en tournoi",
                },
            ],
        },
        NavMenuTop {
            label_en: "Events",
            label_fr: "Évènements",
            url: "/pages/events",
            icon: "fa-solid fa-location-dot",
            hide_label: false,
            children: vec![],
        },
        NavMenuTop {
            label_en: "Play",
            label_fr: "Jouer",
            url: "https://boardgamearena.com/gamepanel?game=altered",
            icon: "fa-solid fa-dice",
            hide_label: false,
            children: vec![
                NavMenuChild::Section {
                    label_en: "Play online",
                    label_fr: "Jouer en ligne",
                },
                NavMenuChild::Link {
                    label_en: "Play on Board Game Arena",
                    label_fr: "Jouer sur Board Game Arena",
                    url: "https://boardgamearena.com/gamepanel?game=altered",
                    icon: "fa-solid fa-play",
                    description_en: "Online games against other players",
                    description_fr: "Parties en ligne contre d'autres joueurs",
                },
                NavMenuChild::Link {
                    label_en: "Draft & Sealed",
                    label_fr: "Draft & Scellés",
                    url: "https://altered-draft.altered.re",
                    icon: "fa-solid fa-cube",
                    description_en: "Limited formats on altered-draft",
                    description_fr: "Formats limités sur altered-draft",
                },
                NavMenuChild::Section {
                    label_en: "Learn",
                    label_fr: "Apprendre",
                },
                NavMenuChild::Link {
                    label_en: "Quick Rules",
                    label_fr: "Règles rapides",
                    url: "/pages/rules",
                    icon: "fa-solid fa-book",
                    description_en: "The basics of the game",
                    description_fr: "Les bases du jeu",
                },
                NavMenuChild::Link {
                    label_en: "Formats",
                    label_fr: "Formats",
                    url: "/pages/formats",
                    icon: "layers",
                    description_en: "All the ways to play Altered",
                    description_fr: "Toutes les variantes d'Altered",
                },
            ],
        },
        NavMenuTop {
            label_en: "News",
            label_fr: "Actualités",
            url: "/pages/news",
            icon: "fa-solid fa-newspaper",
            hide_label: false,
            children: vec![],
        },
        NavMenuTop {
            label_en: "Community & Help",
            label_fr: "Communauté & Aide",
            url: "https://www.helloasso.com/associations/altered-re-union/formulaires/1",
            icon: "fa-solid fa-users-between-lines",
            hide_label: false,
            children: vec![
                NavMenuChild::Section {
                    label_en: "Get involved",
                    label_fr: "Participer",
                },
                NavMenuChild::Link {
                    label_en: "Make a gift",
                    label_fr: "Faire un don",
                    url: "https://www.helloasso.com/associations/altered-re-union/formulaires/1",
                    icon: "fa-solid fa-hand-holding-heart",
                    description_en: "Support the Re:Union association",
                    description_fr: "Soutenir l'association Re:Union",
                },
                NavMenuChild::Link {
                    label_en: "Meet the team",
                    label_fr: "L'équipe",
                    url: "/pages/team-roles",
                    icon: "users",
                    description_en: "Learn about the different volunteer teams at Re:Union.",
                    description_fr: "Découvre les différentes équipes qui composent Re:Union",
                },
                NavMenuChild::Link {
                    label_en: "Join Re:Union",
                    label_fr: "Rejoindre Re:Union",
                    url: "/pages/current-open-roles",
                    icon: "fa-solid fa-user-plus",
                    description_en: "Open roles in the team",
                    description_fr: "Les rôles ouverts dans l'équipe",
                },
                NavMenuChild::Link {
                    label_en: "Roadmap",
                    label_fr: "Roadmap",
                    url: "/pages/roadmap",
                    icon: "link",
                    description_en: "Follow our journey",
                    description_fr: "Suivez notre aventure",
                },
                NavMenuChild::Section {
                    label_en: "Help",
                    label_fr: "Aide",
                },
                NavMenuChild::Link {
                    label_en: "FAQ",
                    label_fr: "FAQ",
                    url: "/pages/faq",
                    icon: "fa-solid fa-circle-question",
                    description_en: "Frequently asked questions",
                    description_fr: "Questions fréquentes",
                },
                NavMenuChild::Link {
                    label_en: "Wiki",
                    label_fr: "Wiki",
                    url: "https://alteredtcg.wiki.gg/",
                    icon: "fa-brands fa-wikipedia-w",
                    description_en: "Game documentation",
                    description_fr: "Documentation du jeu",
                },
                NavMenuChild::Link {
                    label_en: "Bugs",
                    label_fr: "Bugs",
                    url: "/pages/feedback",
                    icon: "fa-solid fa-bug",
                    description_en: "Report a problem",
                    description_fr: "Signaler un problème",
                },
                NavMenuChild::Section {
                    label_en: "Mini games",
                    label_fr: "Mini jeux",
                },
                NavMenuChild::Link {
                    label_en: "Alteredle",
                    label_fr: "Alteredle",
                    url: "https://alteredle.com/",
                    icon: "fa-solid fa-square-check",
                    description_en: "The community mini-game",
                    description_fr: "Le mini-jeu de la communauté",
                },
                NavMenuChild::Link {
                    label_en: "GuessTheAlteredCard",
                    label_fr: "GuessTheAlteredCard",
                    url: "https://nyliar.github.io/GuessTheAlteredCard/",
                    icon: "eye",
                    description_en: "Find the correct card by using the visual clues you'll be provided",
                    description_fr: "Trouve la carte en utilisant les petits indices visuels",
                },
                NavMenuChild::Link {
                    label_en: "Hero tier list",
                    label_fr: "Tier list des héros",
                    url: "/pages/hero-tier-list",
                    icon: "list-ordered",
                    description_en: "Rank Altered heroes into tiers",
                    description_fr: "Classe les héros d'Altered par tier",
                },
            ],
        },
    ]
}

/// Idempotently seed the local stack navigation menu, site name, and logo,
/// matching `docker/stack/seed.php` (`SEED_VERSION = 5`).
pub async fn run_seed(pool: &MySqlPool, opts: &SeedOptions) -> Result<SeedReport> {
    validate_table_prefix(&opts.prefix)?;
    let nav_tbl = prefixed_table(&opts.prefix, "nav_items")?;

    if !opts.force
        && get_setting(pool, &opts.prefix, SEED_SETTING_KEY)
            .await?
            .as_deref()
            == Some(SEED_VERSION)
    {
        info!(version = SEED_VERSION, "stack seed already applied; skipping");
        return Ok(SeedReport {
            skipped: true,
            seed_version: SEED_VERSION,
            top_level_inserted: 0,
            children_inserted: 0,
        });
    }

    let menu = default_seed_menu();
    let mut tx = pool.begin().await.map_err(|source| StackToolsError::Database {
        context: "begin stack seed transaction".to_string(),
        source,
    })?;

    let delete_children = format!("DELETE FROM {nav_tbl} WHERE parent_id IS NOT NULL");
    sqlx::query(&delete_children)
        .execute(&mut *tx)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "delete child nav_items".to_string(),
            source,
        })?;

    let delete_all = format!("DELETE FROM {nav_tbl}");
    sqlx::query(&delete_all)
        .execute(&mut *tx)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "delete top-level nav_items".to_string(),
            source,
        })?;

    let insert_sql = format!(
        "INSERT INTO {nav_tbl} \
         (parent_id, label_en, label_fr, description_en, description_fr, url, icon, sort_order, \
          is_visible, is_blank, hide_label, is_separator, is_section_header) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)"
    );

    let mut top_level_inserted = 0usize;
    let mut children_inserted = 0usize;

    for (i, top) in menu.iter().enumerate() {
        let sort_order = ((i + 1) * 10) as i16;
        let is_blank: i8 = i8::from(is_external_url(top.url));
        let hide_label: i8 = i8::from(top.hide_label);

        let res = sqlx::query(&insert_sql)
            .bind(Option::<i64>::None)
            .bind(top.label_en)
            .bind(top.label_fr)
            .bind("")
            .bind("")
            .bind(top.url)
            .bind(top.icon)
            .bind(sort_order)
            .bind(is_blank)
            .bind(hide_label)
            .bind(0i8)
            .bind(0i8)
            .execute(&mut *tx)
            .await
            .map_err(|source| StackToolsError::Database {
                context: format!("insert top-level nav item {:?}", top.label_en),
                source,
            })?;

        let parent_id = res.last_insert_id() as i64;
        top_level_inserted += 1;

        for (j, child) in top.children.iter().enumerate() {
            let child_sort = ((j + 1) * 10) as i16;
            let (label_en, label_fr, desc_en, desc_fr, url, icon, is_sep, is_header) = match child {
                NavMenuChild::Separator => ("", "", "", "", "#", "fa-solid fa-minus", 1i8, 0i8),
                NavMenuChild::Section { label_en, label_fr } => {
                    (*label_en, *label_fr, "", "", "#", "", 0i8, 1i8)
                }
                NavMenuChild::Link {
                    label_en,
                    label_fr,
                    url,
                    icon,
                    description_en,
                    description_fr,
                } => (
                    *label_en,
                    *label_fr,
                    *description_en,
                    *description_fr,
                    *url,
                    *icon,
                    0i8,
                    0i8,
                ),
            };
            let child_blank: i8 = i8::from(is_external_url(url));

            sqlx::query(&insert_sql)
                .bind(Some(parent_id))
                .bind(label_en)
                .bind(label_fr)
                .bind(desc_en)
                .bind(desc_fr)
                .bind(url)
                .bind(icon)
                .bind(child_sort)
                .bind(child_blank)
                .bind(0i8)
                .bind(is_sep)
                .bind(is_header)
                .execute(&mut *tx)
                .await
                .map_err(|source| StackToolsError::Database {
                    context: format!("insert child nav item {:?}", label_en),
                    source,
                })?;

            children_inserted += 1;
        }
    }

    save_setting(&mut *tx, &opts.prefix, "site_name", SEED_SITE_NAME).await?;
    save_setting(&mut *tx, &opts.prefix, "logo_path", SEED_LOGO_PATH).await?;
    save_setting(&mut *tx, &opts.prefix, SEED_SETTING_KEY, SEED_VERSION).await?;

    tx.commit().await.map_err(|source| StackToolsError::Database {
        context: "commit stack seed transaction".to_string(),
        source,
    })?;

    info!(
        version = SEED_VERSION,
        top_level_inserted,
        children_inserted,
        "applied production menu, site name, and logo"
    );

    Ok(SeedReport {
        skipped: false,
        seed_version: SEED_VERSION,
        top_level_inserted,
        children_inserted,
    })
}
