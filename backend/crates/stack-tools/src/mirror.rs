pub mod api;
pub mod assets;
pub mod ssrf;

use std::collections::{HashSet, VecDeque};
use std::path::PathBuf;

use sqlx::{MySqlPool, Row};
use tracing::{info, warn};

use crate::error::{Result, StackToolsError};
use crate::mirror::api::{
    MirrorSiteData, category_slug, clean_excerpt, collect_site_data_from_api, fetch_bytes,
    load_code_slugs, should_allow_scripts,
};
use crate::mirror::assets::{
    MIRROR_MAX_PLUGIN_QUEUE, encode_url_path_segments, extract_css_plugin_refs,
    extract_plugin_paths_from_blob, extract_upload_paths_from_blob, resolve_safe_dest,
    rewrite_plugin_urls_in_html, safe_relative_asset_path,
};
use crate::mirror::ssrf::{
    DnsResolver, SsrfPolicy, SystemDnsResolver, build_pinned_http_client, resolve_safe_url,
};
use crate::prefix::{get_setting, prefixed_table, save_setting, validate_table_prefix};

/// Mirror format version stored in `{prefix}site_settings` under `stack_mirror_version`
/// as `"{MIRROR_VERSION}@{source}"` (exact match to `MIRROR_VERSION = '2'` in `mirror-prod.php`).
pub const MIRROR_VERSION: &str = "2";
pub const MIRROR_SETTING_KEY: &str = "stack_mirror_version";
pub const DEFAULT_MIRROR_SOURCE: &str = "https://altered.re";
pub const MIRROR_USER_AGENT: &str = "AlteredCore local stack mirror";
pub const DEFAULT_MAX_ASSET_BYTES: usize = 25 * 1024 * 1024;
pub const DEFAULT_MIRROR_TIMEOUT_SECS: u64 = 30;

/// Configuration controlling [`run_mirror_prod`] and its modular phases.
#[derive(Debug, Clone)]
pub struct MirrorConfig {
    pub source: String,
    pub prefix: String,
    /// Website root directory (canonical boundary for `uploads_dir`).
    pub root_dir: PathBuf,
    /// Target directory for downloaded `/uploads/*` files (must live under `root_dir`).
    pub uploads_dir: PathBuf,
    /// Optional path to `includes/features-manifest.json` to exclude feature SPA routes from content page mirroring.
    pub features_manifest_path: Option<PathBuf>,
    /// Additional SPA code slugs to exclude from CMS content page mirroring.
    pub extra_code_slugs: Vec<String>,
    /// When `true`, mirror again even if `stack_mirror_version == "2@{source}"`.
    pub force: bool,
    pub timeout_secs: u64,
    pub max_asset_bytes: usize,
    pub ssrf_policy: SsrfPolicy,
    pub extra_ca_cert_pem: Option<Vec<u8>>,
}

impl MirrorConfig {
    pub fn new(
        source: impl Into<String>,
        prefix: impl Into<String>,
        root_dir: impl Into<PathBuf>,
    ) -> Self {
        let root_dir = root_dir.into();
        let uploads_dir = root_dir.join("uploads");
        let features_manifest_path = Some(root_dir.join("includes").join("features-manifest.json"));
        Self {
            source: source.into().trim_end_matches('/').to_string(),
            prefix: prefix.into(),
            root_dir,
            uploads_dir,
            features_manifest_path,
            extra_code_slugs: Vec::new(),
            force: false,
            timeout_secs: DEFAULT_MIRROR_TIMEOUT_SECS,
            max_asset_bytes: DEFAULT_MAX_ASSET_BYTES,
            ssrf_policy: SsrfPolicy::default(),
            extra_ca_cert_pem: None,
        }
    }

    pub fn normalized_source(&self) -> &str {
        self.source.trim_end_matches('/')
    }

    pub fn version_tag(&self) -> String {
        format!("{MIRROR_VERSION}@{}", self.normalized_source())
    }
}

/// Summary returned by [`run_mirror_prod`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MirrorReport {
    pub skipped: bool,
    pub source: String,
    pub version_tag: String,
    pub settings_count: usize,
    pub has_banner: bool,
    pub news_count: usize,
    pub categories_count: usize,
    pub page_slugs: Vec<String>,
    pub sidebar_count: usize,
    pub footer_links_count: usize,
    pub uploads_downloaded: usize,
    pub uploads_skipped_existing: usize,
    pub plugins_downloaded: usize,
}

/// Phase 1 (DB-free): validate `cfg.source` against SSRF rules, build a DNS-pinned HTTP client,
/// and collect all public `/api/v1/site/*` payloads for `en`/`fr`.
pub async fn fetch_mirror_data(
    cfg: &MirrorConfig,
    existing_db_slugs: &[String],
    resolver: &dyn DnsResolver,
) -> Result<(reqwest::Client, MirrorSiteData)> {
    let source = cfg.normalized_source();
    let resolved = resolve_safe_url(source, &cfg.ssrf_policy, resolver).await?;
    let client = build_pinned_http_client(
        &resolved,
        cfg.timeout_secs,
        MIRROR_USER_AGENT,
        cfg.extra_ca_cert_pem.as_deref(),
    )?;

    let code_slugs = load_code_slugs(
        cfg.features_manifest_path.as_deref(),
        &cfg.extra_code_slugs,
    );

    let data = collect_site_data_from_api(
        &client,
        source,
        &code_slugs,
        existing_db_slugs,
        cfg.max_asset_bytes,
    )
    .await?;

    Ok((client, data))
}

/// Phase 2 (DB-free): download `/plugins/...` assets referenced in mirrored content pages into
/// `<uploads_dir>/_mirror/plugins/...`, recursively fetch CSS `url(...)` references, and rewrite
/// `/plugins/` URLs in both downloaded CSS and page HTML to `/uploads/_mirror/plugins/`.
pub async fn download_plugin_assets(
    client: &reqwest::Client,
    cfg: &MirrorConfig,
    data: &mut MirrorSiteData,
) -> Result<usize> {
    let source = cfg.normalized_source();
    let pages_blob = serde_json::to_string(&data.pages).map_err(|source| StackToolsError::Json {
        context: "serialize mirrored pages for plugin scan".to_string(),
        source,
    })?;

    let mut queue: VecDeque<String> = VecDeque::new();
    for rel in extract_plugin_paths_from_blob(&pages_blob, source) {
        if queue.len() >= MIRROR_MAX_PLUGIN_QUEUE {
            break;
        }
        queue.push_back(rel);
    }

    let plugin_base_dir = cfg.uploads_dir.join("_mirror");
    let mut seen: HashSet<String> = HashSet::new();
    let mut downloaded = 0usize;

    while let Some(candidate) = queue.pop_front() {
        if seen.len() >= MIRROR_MAX_PLUGIN_QUEUE {
            break;
        }
        let Some(rel) = safe_relative_asset_path(&candidate, "plugins/") else {
            continue;
        };
        if !seen.insert(rel.clone()) {
            continue;
        }

        let url = format!("{source}/{}", encode_url_path_segments(&rel));
        let Some(mut bytes) = fetch_bytes(client, &url, cfg.max_asset_bytes).await else {
            continue;
        };

        if rel.to_ascii_lowercase().ends_with(".css")
            && let Ok(css_str) = std::str::from_utf8(&bytes)
        {
            for css_ref in extract_css_plugin_refs(css_str, &rel) {
                if seen.len() + queue.len() >= MIRROR_MAX_PLUGIN_QUEUE {
                    warn!(
                        cap = MIRROR_MAX_PLUGIN_QUEUE,
                        "plugin asset queue capped at limit"
                    );
                    break;
                }
                if !seen.contains(&css_ref) {
                    queue.push_back(css_ref);
                }
            }
            let rewritten = css_str.replace("/plugins/", "/uploads/_mirror/plugins/");
            bytes = rewritten.into_bytes();
        }

        let Some(dest) = resolve_safe_dest(&cfg.root_dir, &plugin_base_dir, &rel, true) else {
            warn!(rel = %rel, "skipped unsafe plugin destination");
            continue;
        };

        tokio::fs::write(&dest, &bytes)
            .await
            .map_err(|source| StackToolsError::Io { path: dest, source })?;
        downloaded += 1;
    }

    for page in data.pages.values_mut() {
        page.content_en = rewrite_plugin_urls_in_html(&page.content_en, source);
        page.content_fr = rewrite_plugin_urls_in_html(&page.content_fr, source);
    }

    Ok(downloaded)
}

/// Phase 3 (DB-free): scan mirrored data for `/uploads/...` references and download missing files
/// safely into `cfg.uploads_dir`, returning `(downloaded_count, skipped_existing_count)`.
pub async fn download_upload_assets(
    client: &reqwest::Client,
    cfg: &MirrorConfig,
    data: &MirrorSiteData,
) -> Result<(usize, usize)> {
    let source = cfg.normalized_source();
    let blob = serde_json::to_string(data).map_err(|source| StackToolsError::Json {
        context: "serialize mirrored data for uploads scan".to_string(),
        source,
    })?;

    let mut seen: HashSet<String> = HashSet::new();
    let mut candidates: Vec<String> = Vec::new();

    for rel in extract_upload_paths_from_blob(&blob, source) {
        if seen.insert(rel.clone()) {
            candidates.push(rel);
        }
    }
    for val in data.settings.values() {
        if val.starts_with("uploads/") && seen.insert(val.clone()) {
            candidates.push(val.clone());
        }
    }
    if let Some(bg) = data.banner.as_ref().and_then(|b| b.bg_image.as_deref())
        && bg.starts_with("uploads/")
        && seen.insert(bg.to_string())
    {
        candidates.push(bg.to_string());
    }
    for article in data.news.values() {
        if let Some(img) = article.image.as_deref()
            && img.starts_with("uploads/")
            && seen.insert(img.to_string())
        {
            candidates.push(img.to_string());
        }
    }

    let mut downloaded = 0usize;
    let mut skipped_existing = 0usize;

    for raw_rel in candidates {
        let Some(rel) = safe_relative_asset_path(&raw_rel, "uploads/") else {
            warn!(raw = %raw_rel, "skipped unsafe upload path");
            continue;
        };
        if rel.starts_with("uploads/_mirror/") {
            continue;
        }
        let rel_under_uploads = &rel["uploads/".len()..];

        if let Some(existing) =
            resolve_safe_dest(&cfg.root_dir, &cfg.uploads_dir, rel_under_uploads, false)
            && existing.is_file()
        {
            skipped_existing += 1;
            continue;
        }

        let url = format!("{source}/{}", encode_url_path_segments(&rel));
        let Some(bytes) = fetch_bytes(client, &url, cfg.max_asset_bytes).await else {
            continue;
        };

        let Some(dest) =
            resolve_safe_dest(&cfg.root_dir, &cfg.uploads_dir, rel_under_uploads, true)
        else {
            warn!(rel = %rel, "skipped unsafe upload destination");
            continue;
        };

        tokio::fs::write(&dest, &bytes)
            .await
            .map_err(|source| StackToolsError::Io { path: dest, source })?;
        downloaded += 1;
    }

    Ok((downloaded, skipped_existing))
}

/// Phase 4: persist mirrored settings, banner, categories, news, sidebar, footer links, content
/// pages, and `stack_mirror_version` atomically inside a MySQL transaction.
pub async fn write_mirror_data(
    pool: &MySqlPool,
    prefix: &str,
    source: &str,
    data: &MirrorSiteData,
) -> Result<()> {
    validate_table_prefix(prefix)?;
    let banner_tbl = prefixed_table(prefix, "banner")?;
    let categories_tbl = prefixed_table(prefix, "news_categories")?;
    let news_tbl = prefixed_table(prefix, "news")?;
    let sidebar_tbl = prefixed_table(prefix, "sidebar_items")?;
    let footer_tbl = prefixed_table(prefix, "footer_links")?;
    let pages_tbl = prefixed_table(prefix, "pages")?;

    let mut tx = pool.begin().await.map_err(|source| StackToolsError::Database {
        context: "begin mirror transaction".to_string(),
        source,
    })?;

    sqlx::query("SET foreign_key_checks = 0")
        .execute(&mut *tx)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "disable foreign_key_checks".to_string(),
            source,
        })?;

    let write_res: Result<()> = async {
        for (k, v) in &data.settings {
            save_setting(&mut *tx, prefix, k, v).await?;
        }

        if let Some(ref b) = data.banner {
            let del = format!("DELETE FROM {banner_tbl}");
            sqlx::query(&del)
                .execute(&mut *tx)
                .await
                .map_err(|source| StackToolsError::Database {
                    context: "clear banner table".to_string(),
                    source,
                })?;

            let ins = format!(
                "INSERT INTO {banner_tbl} \
                 (id, title_en, title_fr, subtitle_en, subtitle_fr, btn_label_en, btn_label_fr, btn_url, bg_image) \
                 VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)"
            );
            sqlx::query(&ins)
                .bind(&b.title_en)
                .bind(&b.title_fr)
                .bind(&b.subtitle_en)
                .bind(&b.subtitle_fr)
                .bind(&b.btn_label_en)
                .bind(&b.btn_label_fr)
                .bind(&b.btn_url)
                .bind(b.bg_image.as_deref())
                .execute(&mut *tx)
                .await
                .map_err(|source| StackToolsError::Database {
                    context: "insert mirrored banner".to_string(),
                    source,
                })?;
        }

        if !data.categories.is_empty() {
            let del = format!("DELETE FROM {categories_tbl}");
            sqlx::query(&del)
                .execute(&mut *tx)
                .await
                .map_err(|source| StackToolsError::Database {
                    context: "clear news_categories table".to_string(),
                    source,
                })?;

            let ins = format!(
                "INSERT INTO {categories_tbl} (id, name_en, name_fr, slug, is_hidden, sort_order) \
                 VALUES (?, ?, ?, ?, ?, ?)"
            );
            for (&id, cat) in &data.categories {
                let name_fr = if cat.name_fr.is_empty() {
                    &cat.name_en
                } else {
                    &cat.name_fr
                };
                let slug = category_slug(&cat.name_en, id);
                sqlx::query(&ins)
                    .bind(id)
                    .bind(&cat.name_en)
                    .bind(name_fr)
                    .bind(&slug)
                    .bind(i8::from(cat.is_hidden))
                    .bind(cat.sort_order)
                    .execute(&mut *tx)
                    .await
                    .map_err(|source| StackToolsError::Database {
                        context: format!("insert news category {id}"),
                        source,
                    })?;
            }
        }

        if !data.news.is_empty() {
            let del = format!("DELETE FROM {news_tbl}");
            sqlx::query(&del)
                .execute(&mut *tx)
                .await
                .map_err(|source| StackToolsError::Database {
                    context: "clear news table".to_string(),
                    source,
                })?;

            let ins = format!(
                "INSERT INTO {news_tbl} \
                 (category_id, slug, title_en, title_fr, content_en, content_fr, excerpt_en, excerpt_fr, \
                  image, youtube_url, published_at, is_published) \
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)"
            );
            for (slug, article) in &data.news {
                let title_en = if article.title_en.is_empty() {
                    slug.as_str()
                } else {
                    article.title_en.as_str()
                };
                let title_fr = if article.title_fr.is_empty() {
                    title_en
                } else {
                    article.title_fr.as_str()
                };
                let content_fr = if article.content_fr.is_empty() {
                    article.content_en.as_str()
                } else {
                    article.content_fr.as_str()
                };
                let excerpt_en = clean_excerpt(&article.excerpt_en);
                let excerpt_fr = clean_excerpt(&article.excerpt_fr);

                sqlx::query(&ins)
                    .bind(article.category_id)
                    .bind(slug)
                    .bind(title_en)
                    .bind(title_fr)
                    .bind(&article.content_en)
                    .bind(content_fr)
                    .bind(excerpt_en.as_deref())
                    .bind(excerpt_fr.as_deref())
                    .bind(article.image.as_deref())
                    .bind(article.youtube_url.as_deref())
                    .bind(&article.published_at)
                    .execute(&mut *tx)
                    .await
                    .map_err(|source| StackToolsError::Database {
                        context: format!("insert news article {slug:?}"),
                        source,
                    })?;
            }
        }

        if !data.sidebar.is_empty() {
            let del = format!("DELETE FROM {sidebar_tbl}");
            sqlx::query(&del)
                .execute(&mut *tx)
                .await
                .map_err(|source| StackToolsError::Database {
                    context: "clear sidebar_items table".to_string(),
                    source,
                })?;

            let ins = format!(
                "INSERT INTO {sidebar_tbl} \
                 (label_en, label_fr, url, icon, sort_order, is_visible, is_separator, is_section_header, is_blank) \
                 VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)"
            );
            for (i, item) in data.sidebar.iter().enumerate() {
                let label_fr = if item.label_fr.is_empty() {
                    &item.label_en
                } else {
                    &item.label_fr
                };
                let sort_order = ((i + 1) * 10) as i16;
                sqlx::query(&ins)
                    .bind(&item.label_en)
                    .bind(label_fr)
                    .bind(&item.url)
                    .bind(&item.icon)
                    .bind(sort_order)
                    .bind(i8::from(item.is_separator))
                    .bind(i8::from(item.is_section_header))
                    .bind(i8::from(item.is_blank))
                    .execute(&mut *tx)
                    .await
                    .map_err(|source| StackToolsError::Database {
                        context: format!("insert sidebar item {i}"),
                        source,
                    })?;
            }
        }

        if !data.footer_links.is_empty() {
            let del = format!("DELETE FROM {footer_tbl}");
            sqlx::query(&del)
                .execute(&mut *tx)
                .await
                .map_err(|source| StackToolsError::Database {
                    context: "clear footer_links table".to_string(),
                    source,
                })?;

            let ins = format!(
                "INSERT INTO {footer_tbl} (label_en, label_fr, url, icon, column_num, sort_order) \
                 VALUES (?, ?, ?, ?, ?, ?)"
            );
            for link in &data.footer_links {
                let label_fr = if link.label_fr.is_empty() {
                    &link.label_en
                } else {
                    &link.label_fr
                };
                sqlx::query(&ins)
                    .bind(&link.label_en)
                    .bind(label_fr)
                    .bind(&link.url)
                    .bind(link.icon.as_deref())
                    .bind(link.column_num)
                    .bind(link.sort_order)
                    .execute(&mut *tx)
                    .await
                    .map_err(|source| StackToolsError::Database {
                        context: format!("insert footer link {:?}", link.url),
                        source,
                    })?;
            }
        }

        if !data.pages.is_empty() {
            let ins = format!(
                "INSERT INTO {pages_tbl} \
                 (slug, type, title_en, title_fr, content_en, content_fr, is_visible, allow_scripts) \
                 VALUES (?, 'content', ?, ?, ?, ?, 1, ?) \
                 ON DUPLICATE KEY UPDATE type = 'content', title_en = VALUES(title_en), \
                 title_fr = VALUES(title_fr), content_en = VALUES(content_en), \
                 content_fr = VALUES(content_fr), is_visible = 1, allow_scripts = VALUES(allow_scripts)"
            );
            for (slug, page) in &data.pages {
                let title_en = if page.title_en.is_empty() {
                    slug.as_str()
                } else {
                    page.title_en.as_str()
                };
                let title_fr = if page.title_fr.is_empty() {
                    title_en
                } else {
                    page.title_fr.as_str()
                };
                let content_fr = if page.content_fr.is_empty() {
                    page.content_en.as_str()
                } else {
                    page.content_fr.as_str()
                };
                let allow_scripts =
                    should_allow_scripts(slug, page.allow_scripts, &page.content_en, content_fr);

                sqlx::query(&ins)
                    .bind(slug)
                    .bind(title_en)
                    .bind(title_fr)
                    .bind(&page.content_en)
                    .bind(content_fr)
                    .bind(i8::from(allow_scripts))
                    .execute(&mut *tx)
                    .await
                    .map_err(|source| StackToolsError::Database {
                        context: format!("upsert mirrored page {slug:?}"),
                        source,
                    })?;
            }
        }

        let version_tag = format!("{MIRROR_VERSION}@{}", source.trim_end_matches('/'));
        save_setting(&mut *tx, prefix, MIRROR_SETTING_KEY, &version_tag).await?;
        Ok(())
    }
    .await;

    // Always restore session-scoped `foreign_key_checks = 1` before returning connection to pool.
    let reenable_res = sqlx::query("SET foreign_key_checks = 1")
        .execute(&mut *tx)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "re-enable foreign_key_checks".to_string(),
            source,
        });

    if let Err(err) = write_res {
        if let Err(re_err) = reenable_res {
            warn!(error = %re_err, "failed to restore foreign_key_checks after mirror write error");
        }
        return Err(err);
    }
    reenable_res?;

    tx.commit().await.map_err(|source| StackToolsError::Database {
        context: "commit mirror transaction".to_string(),
        source,
    })?;

    Ok(())
}

/// Full end-to-end production content mirror matching `docker/stack/mirror-prod.php` (`MIRROR_VERSION = 2`):
///
/// 1. Checks `{prefix}site_settings['stack_mirror_version']` (skips unless `cfg.force == true`).
/// 2. Reads existing `type = 'content'` page slugs from `{prefix}pages`.
/// 3. Validates `cfg.source` via SSRF guard + DNS pinning and fetches `/api/v1/site/*` for `en`/`fr`.
/// 4. Downloads `/plugins/...` assets into `<uploads_dir>/_mirror/plugins/...` and rewrites URLs.
/// 5. Persists all mirrored content into MySQL atomically and updates `stack_mirror_version`.
/// 6. Downloads referenced `/uploads/...` files into `cfg.uploads_dir` with strict path-traversal guards.
pub async fn run_mirror_prod(pool: &MySqlPool, cfg: &MirrorConfig) -> Result<MirrorReport> {
    run_mirror_prod_with_resolver(pool, cfg, &SystemDnsResolver).await
}

/// Same as [`run_mirror_prod`], accepting an injectable [`DnsResolver`].
pub async fn run_mirror_prod_with_resolver(
    pool: &MySqlPool,
    cfg: &MirrorConfig,
    resolver: &dyn DnsResolver,
) -> Result<MirrorReport> {
    validate_table_prefix(&cfg.prefix)?;
    let source = cfg.normalized_source().to_string();
    let version_tag = cfg.version_tag();

    if !cfg.force
        && get_setting(pool, &cfg.prefix, MIRROR_SETTING_KEY)
            .await?
            .as_deref()
            == Some(version_tag.as_str())
    {
        info!(source = %source, version = %version_tag, "production mirror already applied; skipping");
        return Ok(MirrorReport {
            skipped: true,
            source,
            version_tag,
            ..Default::default()
        });
    }

    let existing_db_slugs = read_existing_content_slugs(pool, &cfg.prefix).await;
    let (client, mut data) = fetch_mirror_data(cfg, &existing_db_slugs, resolver).await?;
    let plugins_downloaded = download_plugin_assets(&client, cfg, &mut data).await?;
    write_mirror_data(pool, &cfg.prefix, &source, &data).await?;
    let (uploads_downloaded, uploads_skipped_existing) =
        download_upload_assets(&client, cfg, &data).await?;

    let report = MirrorReport {
        skipped: false,
        source: source.clone(),
        version_tag,
        settings_count: data.settings.len(),
        has_banner: data.banner.is_some(),
        news_count: data.news.len(),
        categories_count: data.categories.len(),
        page_slugs: data.pages.keys().cloned().collect(),
        sidebar_count: data.sidebar.len(),
        footer_links_count: data.footer_links.len(),
        uploads_downloaded,
        uploads_skipped_existing,
        plugins_downloaded,
    };

    info!(
        source = %report.source,
        settings = report.settings_count,
        news = report.news_count,
        categories = report.categories_count,
        pages = report.page_slugs.len(),
        sidebar = report.sidebar_count,
        footer_links = report.footer_links_count,
        uploads_downloaded = report.uploads_downloaded,
        plugins_downloaded = report.plugins_downloaded,
        "production mirror complete"
    );

    Ok(report)
}

async fn read_existing_content_slugs(pool: &MySqlPool, prefix: &str) -> Vec<String> {
    let Ok(pages_tbl) = prefixed_table(prefix, "pages") else {
        return Vec::new();
    };
    let sql = format!("SELECT slug FROM {pages_tbl} WHERE type = 'content'");
    match sqlx::query(&sql).fetch_all(pool).await {
        Ok(rows) => rows
            .into_iter()
            .filter_map(|r| r.try_get::<String, _>(0).ok())
            .collect(),
        Err(_) => Vec::new(),
    }
}
