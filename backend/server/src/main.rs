use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, bail};
use tokio::net::TcpListener;
use tracing::{error, info, warn};
use tracing_subscriber::EnvFilter;

use alteredcore_server::auth::session::{
    SESSION_CLEANUP_BATCH_SIZE, SESSION_CLEANUP_MAX_BATCHES, unix_now,
};
use alteredcore_server::build_router;
use alteredcore_server::config::AppConfig;
use alteredcore_server::db::Database;
use alteredcore_server::policy::features::FeatureRegistry;
use alteredcore_server::search::{SearchRuntime, normalize_search_env};
use alteredcore_server::state::HostState;

fn main() -> anyhow::Result<()> {
    let _ = dotenvy::dotenv();
    // SAFETY: invoked synchronously before constructing the Tokio runtime or spawning any threads.
    unsafe { normalize_search_env() };

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .context("build Tokio runtime")?;
    runtime.block_on(async_main())
}

async fn async_main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("info,alteredcore_server=info,tower_http=info")),
        )
        .init();

    let args: Vec<String> = std::env::args().skip(1).collect();
    let config = AppConfig::from_env().context("load server configuration")?;

    if let Some(cmd) = args.first().map(String::as_str) {
        match cmd {
            "migrate" | "bootstrap" | "seed" | "seed-decks" | "mirror-prod" => {
                return run_cli_subcommand(cmd, &args[1..], &config).await;
            }
            "serve" => {}
            "-h" | "--help" | "help" => {
                print_cli_usage();
                return Ok(());
            }
            other => {
                print_cli_usage();
                bail!("unknown subcommand: {other}");
            }
        }
    }

    info!(
        bind = %config.bind_addr,
        port = config.port,
        web = config.roles.web,
        search = config.roles.search,
        "starting AlteredCore server"
    );

    // Load FeatureRegistry and connect/migrate MySQL only when the `web` role is active.
    let (features, db) = if config.roles.web {
        let features = FeatureRegistry::load(&config.features_manifest_path)
            .context("load features manifest")?;
        let db = match Database::connect(&config.db).await {
            Ok(db) => {
                let migrate_opts = stack_tools::MigrateOptions::new(
                    &config.db.name,
                    &config.db.prefix,
                    &config.sql_dir,
                );
                match stack_tools::run_migrations(db.pool(), &migrate_opts).await {
                    Ok(report) => info!(
                        applied = report.applied.len(),
                        skipped = report.skipped.len(),
                        "SQL migrations complete"
                    ),
                    Err(err) if config.db.migrate_strict => {
                        return Err(
                            anyhow::Error::from(err)
                                .context("DB migrations failed with AC_MIGRATE_STRICT=1"),
                        );
                    }
                    Err(err) => {
                        warn!(error = %err, "DB migrations did not complete cleanly; continuing startup");
                    }
                }
                if let Some(ref pw) = config.db.init_admin_password
                    && let Err(err) = stack_tools::seed_initial_admin(
                        db.pool(),
                        &config.db.prefix,
                        Some(pw.as_str()),
                        false,
                    )
                    .await
                {
                    warn!(error = %err, "initial super-admin seed failed");
                }
                // Optional local-stack startup hooks (used by docker-compose.stack.yml / Aspire).
                run_startup_stack_hooks(&db, &config).await;
                Some(db)
            }
            Err(err) => {
                error!(error = %err, "failed to connect to MySQL at startup");
                return Err(err);
            }
        };
        (Some(features), db)
    } else {
        (None, None)
    };

    let search = if config.roles.search {
        SearchRuntime::start_from_env().context("initialize embedded SearchApi")?
    } else {
        SearchRuntime::disabled()
    };

    let state = HostState::new(config.clone(), db, features, search.clone())?;

    // Periodic expired-session cleanup task (every 15 minutes) when `web` role is active.
    if state.config.roles.web {
        let cleanup_state = Arc::clone(&state);
        tokio::spawn(async move {
            const MAX_PASSES_PER_TICK: usize = 10;
            let pass_cap = SESSION_CLEANUP_BATCH_SIZE * (SESSION_CLEANUP_MAX_BATCHES as u64);
            let mut interval = tokio::time::interval(Duration::from_secs(900));
            interval.tick().await;
            loop {
                interval.tick().await;
                let now = unix_now();
                let mut total_removed = 0u64;
                for pass in 0..MAX_PASSES_PER_TICK {
                    match cleanup_state.sessions.cleanup_expired(now).await {
                        Ok(removed) => {
                            total_removed = total_removed.saturating_add(removed);
                            if removed < pass_cap {
                                break;
                            }
                            if pass + 1 < MAX_PASSES_PER_TICK {
                                tokio::time::sleep(Duration::from_secs(1)).await;
                            }
                        }
                        Err(err) => {
                            warn!(error = %err, "expired session cleanup failed");
                            break;
                        }
                    }
                }
                if total_removed > 0 {
                    info!(removed = total_removed, "purged expired sessions");
                }
            }
        });
    }

    let router = build_router(state);
    let addr: SocketAddr = format!("{}:{}", config.bind_addr, config.port)
        .parse()
        .context("invalid BIND_ADDR:PORT")?;
    let listener = TcpListener::bind(addr)
        .await
        .with_context(|| format!("bind TCP listener on {addr}"))?;
    info!(%addr, "HTTP server listening");

    axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    .context("axum server error")?;

    search.shutdown();
    Ok(())
}

fn print_cli_usage() {
    eprintln!(
        "Usage: alteredcore-server [serve|migrate|bootstrap|seed|seed-decks|mirror-prod] [options]\n\
         \n\
         Subcommands:\n\
           serve                        Start the HTTP server (default)\n\
           migrate [--baseline]         Run tracked SQL migrations\n\
           bootstrap                    Create directories, import schema.sql, run migrations, seed admin\n\
           seed [--force]               Seed local stack site settings & navigation menu\n\
           seed-decks                   Seed local community decks via Keycloak + Decks API\n\
           mirror-prod [--force] [url]  Mirror public content/uploads from production (SSRF-safe)"
    );
}

fn env_truthy(key: &str) -> bool {
    std::env::var(key)
        .map(|v| {
            matches!(
                v.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "yes" | "on"
            )
        })
        .unwrap_or(false)
}

fn load_extra_ca_pem() -> Option<Vec<u8>> {
    for var in ["AC_EXTRA_CA_CERT", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"] {
        if let Ok(path) = std::env::var(var)
            && !path.trim().is_empty()
            && let Ok(bytes) = std::fs::read(path.trim())
        {
            return Some(bytes);
        }
    }
    None
}

async fn run_cli_subcommand(
    cmd: &str,
    extra_args: &[String],
    config: &AppConfig,
) -> anyhow::Result<()> {
    let force = extra_args.iter().any(|a| a == "--force");
    let baseline = extra_args.iter().any(|a| a == "--baseline");

    match cmd {
        "migrate" => {
            let db = Database::connect(&config.db)
                .await
                .context("connect to MySQL for migrate")?;
            let mut opts = stack_tools::MigrateOptions::new(
                &config.db.name,
                &config.db.prefix,
                &config.sql_dir,
            );
            opts.baseline = baseline;
            let report = stack_tools::run_migrations(db.pool(), &opts)
                .await
                .context("run SQL migrations")?;
            info!(
                applied = report.applied.len(),
                baselined = report.baselined.len(),
                skipped = report.skipped.len(),
                "migrate complete"
            );
            Ok(())
        }
        "bootstrap" => {
            let db = Database::connect(&config.db)
                .await
                .context("connect to MySQL for bootstrap")?;
            let mut opts = stack_tools::BootstrapOptions::new(
                &config.db.name,
                &config.db.prefix,
                &config.site_root,
            );
            opts.sql_dir = config.sql_dir.clone();
            opts.init_admin_password = config.db.init_admin_password.clone();
            let report = stack_tools::run_bootstrap(db.pool(), &opts)
                .await
                .context("run database bootstrap")?;
            if let Some(ref pw) = report.generated_admin_password {
                warn!(
                    password = %pw,
                    "generated initial super-admin password (shown once)"
                );
            }
            info!(
                imported_schema = report.imported_schema,
                seeded_admin = report.seeded_admin,
                applied = report.migrations.applied.len(),
                "bootstrap complete"
            );
            Ok(())
        }
        "seed" => {
            let db = Database::connect(&config.db)
                .await
                .context("connect to MySQL for seed")?;
            let mut opts = stack_tools::SeedOptions::new(&config.db.prefix);
            opts.force = force || env_truthy("AC_STACK_SEED_FORCE");
            let report = stack_tools::run_seed(db.pool(), &opts)
                .await
                .context("run stack seed")?;
            info!(
                skipped = report.skipped,
                top_level = report.top_level_inserted,
                children = report.children_inserted,
                "seed complete"
            );
            Ok(())
        }
        "seed-decks" => {
            run_seed_decks_cmd(config).await?;
            Ok(())
        }
        "mirror-prod" => {
            let db = Database::connect(&config.db)
                .await
                .context("connect to MySQL for mirror-prod")?;
            let source_arg = extra_args
                .iter()
                .find(|a| !a.starts_with('-'))
                .cloned();
            run_mirror_prod_cmd(&db, config, force || env_truthy("AC_STACK_MIRROR_FORCE"), source_arg).await?;
            Ok(())
        }
        _ => bail!("unsupported subcommand: {cmd}"),
    }
}

async fn run_seed_decks_cmd(config: &AppConfig) -> anyhow::Result<()> {
    let decks_path = std::env::var("AC_COMMUNITY_DECKS_PATH")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            config
                .site_root
                .join("docker")
                .join("stack")
                .join("community-decks.json")
        });
    let mut cfg = stack_tools::SeedDecksConfig::new(
        &config.keycloak.url,
        &config.keycloak.realm,
        &config.keycloak.client_id,
        &config.keycloak.client_secret,
        &config.services.decks_api_url,
        decks_path,
    );
    if let Ok(u) = std::env::var("AC_SEED_DECKS_USERNAME")
        && !u.trim().is_empty()
    {
        cfg.username = u.trim().to_string();
    }
    if let Ok(p) = std::env::var("AC_SEED_DECKS_PASSWORD")
        && !p.trim().is_empty()
    {
        cfg.password = p;
    }
    cfg.extra_ca_cert_pem = load_extra_ca_pem();
    let report = stack_tools::run_seed_decks(&cfg)
        .await
        .context("run community decks seed")?;
    info!(
        skipped = report.skipped,
        created = report.created,
        existing = report.existing_count,
        failed = report.failed.len(),
        "seed-decks complete"
    );
    Ok(())
}

async fn run_mirror_prod_cmd(
    db: &Database,
    config: &AppConfig,
    force: bool,
    source_override: Option<String>,
) -> anyhow::Result<()> {
    let source = source_override
        .or_else(|| {
            std::env::var("AC_STACK_MIRROR_SOURCE")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })
        .unwrap_or_else(|| stack_tools::DEFAULT_MIRROR_SOURCE.to_string());
    let mut cfg = stack_tools::MirrorConfig::new(source, &config.db.prefix, &config.site_root);
    cfg.uploads_dir = config.uploads_dir.clone();
    cfg.features_manifest_path = Some(config.features_manifest_path.clone());
    cfg.force = force;
    cfg.extra_ca_cert_pem = load_extra_ca_pem();
    let report = stack_tools::run_mirror_prod(db.pool(), &cfg)
        .await
        .context("run production mirror")?;
    info!(
        skipped = report.skipped,
        source = %report.source,
        settings = report.settings_count,
        news = report.news_count,
        pages = report.page_slugs.len(),
        "mirror-prod complete"
    );
    Ok(())
}

async fn run_startup_stack_hooks(db: &Database, config: &AppConfig) {
    if env_truthy("AC_STACK_SEED") {
        let mut opts = stack_tools::SeedOptions::new(&config.db.prefix);
        opts.force = env_truthy("AC_STACK_SEED_FORCE");
        match stack_tools::run_seed(db.pool(), &opts).await {
            Ok(r) => info!(
                skipped = r.skipped,
                top_level = r.top_level_inserted,
                children = r.children_inserted,
                "startup AC_STACK_SEED complete"
            ),
            Err(err) => warn!(error = %err, "startup AC_STACK_SEED failed; continuing"),
        }
        if config.keycloak.is_enabled()
            && !config.services.decks_api_url.trim().is_empty()
            && let Err(err) = run_seed_decks_cmd(config).await
        {
            warn!(error = %err, "startup seed-decks failed; continuing");
        }
    }
    if env_truthy("AC_STACK_MIRROR")
        && let Err(err) =
            run_mirror_prod_cmd(db, config, env_truthy("AC_STACK_MIRROR_FORCE"), None).await
    {
        warn!(error = %err, "startup AC_STACK_MIRROR failed; continuing");
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    info!("shutdown signal received");
}
