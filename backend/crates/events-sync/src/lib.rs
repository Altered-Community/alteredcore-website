//! `events-sync` — AlteredCore Events synchronization, parsing, geocoding, and state aggregation.
//!
//! Pure-Rust port of `features/events/` covering:
//! - Altered Tournament Tools (ATT) HTTP API client (`reqwest` + `rustls-tls`) & normalization
//! - BoardGameArena (BGA) JSON parsing, validation, normalization & admin persistence
//! - Frontier season date-window / format matching & event brand / weekday matching
//! - Nominatim geocoding with rate-limiting, positive/negative caches, and offline `tzf-rs`
//!   `(lat, lon) -> IANA timezone` resolution
//! - Full `/api/events/events` (`api/data.php`) and `/api/events/state` (`api/state.php`) JSON contracts

pub mod att;
pub mod bga;
pub mod cache;
pub mod date;
pub mod error;
pub mod frontier;
pub mod geo;
pub mod http;
pub mod state;

pub use att::{
    ATT_API_BASE_URL, ATT_TOURNAMENT_BASE_URL, AttClient, AttClientConfig, AttEventClassification,
    AttRawTournament, AttSearchOutcome, AttSearchParams, AttTournamentsResponse, NormalizedVenue,
    PhysicalEventView, classify_att_event, normalize_physical_event, normalize_venue,
};
pub use bga::{
    BGA_ADMIN_DECK_FORMATS, BGA_ADMIN_PACE_OPTIONS, BGA_ALLOWED_STATUSES, BGA_DATETIME_SOURCE_TZ,
    BGA_LIST_URL, BGA_TOURNAMENT_BASE_URL, BGA_UPLOAD_MAX_BYTES, BgaAdminAddInput, BgaEventView,
    BgaFilterOptions, BgaLoadedData, BgaParsedPayload, BgaTournament, PreparedBgaDocument,
    add_bga_tournament_from_admin, augment_bga_start_instant, bga_deck_format_label,
    bga_deck_format_label_str, bga_tournaments_download_json, build_bga_scrape_row_from_input,
    collect_bga_admin_deck_format_options, collect_bga_admin_tournament_format_options,
    collect_bga_filter_options, empty_bga_scraped_json, filter_bga_upcoming_tournaments,
    format_bga_status, infer_bga_date_from_text, is_bga_frontier_format,
    is_bga_tournament_upcoming, is_scraped_bga_payload, is_scraped_bga_row, load_bga_json_raw,
    load_bga_tournaments_from_object, load_bga_tournaments_from_path,
    load_bga_tournaments_from_str, map_scraped_bga_status, normalize_bga_tournament,
    normalize_scraped_bga_tournament, parse_bga_json_payload, parse_scraped_allow_undo,
    resolve_bga_dates, resolve_bga_datetime_source_tz, sanitize_http_url, sanitize_http_url_str,
    save_bga_scraped_data, save_bga_tournaments_json_file, sort_bga_tournaments, to_bga_event_view,
    validate_and_prepare_bga_upload,
};
pub use cache::{
    ExpiringCache, ExpiringEntry, PhysTzCache, read_expiring_disk_cache, write_expiring_disk_cache,
    write_file_atomic,
};
pub use date::{
    bga_start_instant_iso, format_date, format_tournament_format, has_time_component,
    natural_cmp_case_insensitive, parse_strict_iso_date, phys_start_instant_iso, rawurlencode,
};
pub use error::{
    BgaAddError, BgaUploadError, EventBrandError, EventsDataError, EventsSyncError,
    FrontierSeasonError,
};
pub use frontier::{
    BrandMatchSubject, BrandSource, EventBrand, EventBrandInput, EventBrandPublic, EventFilter,
    EventSource, FRONTIER_DEFAULT_COLOR, FrontierSeason, FrontierSeasonInput, brands_for_event,
    day_matching_brands, delete_event_brand, delete_frontier_season, event_brands_for_js,
    event_matches_brand, frontier_color_for_bga_event, frontier_season_for_date,
    frontier_seasons_for_date, frontier_short_label, is_frontier_deck_format,
    load_event_brands_json, load_frontier_seasons_json, normalize_event_brand,
    normalize_frontier_season, primary_brand_for_event, serialize_event_brands_json,
    serialize_frontier_seasons_json, sort_frontier_seasons, upsert_event_brand,
    upsert_frontier_season, weekday_fills_for_month,
};
pub use geo::{
    CityCoordinates, GeocodedAddress, NOMINATIM_BASE_URL, NOMINATIM_USER_AGENT, NominatimBudget,
    NominatimClient, NominatimConfig, NominatimQuota, NominatimQuotaConfig, RateLimitMode,
    timezone_from_coords, timezone_name_from_coords, utc_offset_seconds_at, validate_iana_timezone,
};
pub use http::{
    BoxFuture, DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_USER_AGENT, HttpMethod, HttpRequest,
    HttpResponse, HttpTransport, ReqwestTransport,
};
pub use state::{
    EventsDataResponse, EventsStateContext, EventsStateQuery, EventsStateResponse,
    EventsSyncService, UnifiedEvent, build_unified_events, filter_unified_events,
};
