use std::str::FromStr;

use chrono::{DateTime, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};

use crate::att::{
    AttClient, AttRawTournament, AttSearchParams, PhysicalEventView, normalize_physical_event,
};
use crate::bga::{
    BGA_LIST_URL, BgaEventView, BgaFilterOptions, BgaLoadedData, collect_bga_filter_options,
    filter_bga_upcoming_tournaments, to_bga_event_view,
};
use crate::date::parse_strict_iso_date;
use crate::error::EventsDataError;
use crate::frontier::{
    BrandMatchSubject, BrandSource, EventBrandPublic, EventFilter, EventSource, FrontierSeason,
    frontier_seasons_for_date, primary_brand_for_event,
};
use crate::geo::{NominatimBudget, NominatimClient};

/// Response contract for `GET /api/events/events` (`features/events/api/data.php`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EventsDataResponse {
    pub tournaments: Vec<AttRawTournament>,
    pub total: usize,
    pub limit: usize,
    pub offset: usize,
}

/// Query parameters for `GET /api/events/state` (`features/events/api/state.php`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EventsStateQuery {
    #[serde(default = "default_lang")]
    pub lang: String,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub radius: Option<i32>,
    #[serde(default, rename = "dateFrom", alias = "date_from")]
    pub date_from: Option<String>,
    #[serde(default, rename = "dateTo", alias = "date_to")]
    pub date_to: Option<String>,
    #[serde(default)]
    pub lat: Option<f64>,
    #[serde(default)]
    pub lon: Option<f64>,
    /// Client IP address for Nominatim per-IP quota tracking (excluded from public JSON response).
    #[serde(skip)]
    pub client_ip: Option<String>,
}

fn default_lang() -> String {
    "fr".to_string()
}

/// Non-HTTP local context passed into [`EventsSyncService::build_events_state`].
#[derive(Debug, Clone, Default)]
pub struct EventsStateContext {
    pub bga_data: BgaLoadedData,
    pub frontier_seasons: Vec<FrontierSeason>,
    pub frontier_logo_url: String,
    pub event_brands: Vec<EventBrandPublic>,
}

/// Full JSON response contract for `GET /api/events/state`
/// (exact 1:1 match with `features/events/api/state.php` and Angular `EventsStatePayload`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EventsStateResponse {
    pub error: bool,
    #[serde(rename = "cityNotFound")]
    pub city_not_found: bool,
    #[serde(rename = "isSearch")]
    pub is_search: bool,
    #[serde(rename = "totalResults")]
    pub total_results: usize,
    pub physical: Vec<PhysicalEventView>,
    pub bga: Vec<BgaEventView>,
    #[serde(rename = "bgaExportedAt")]
    pub bga_exported_at: Option<String>,
    #[serde(rename = "bgaFilterOpts")]
    pub bga_filter_opts: BgaFilterOptions,
    #[serde(rename = "bgaListUrl")]
    pub bga_list_url: String,
    #[serde(rename = "frontierSeasons")]
    pub frontier_seasons: Vec<FrontierSeason>,
    #[serde(rename = "frontierLogoUrl")]
    pub frontier_logo_url: String,
    #[serde(rename = "eventBrands")]
    pub event_brands: Vec<EventBrandPublic>,
}

/// Unified event record merging physical (ATT) and online (BGA) tournaments with resolved
/// Frontier season and primary brand metadata.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UnifiedEvent {
    pub id: String,
    pub name: String,
    pub series: String,
    pub date: String,
    pub formatted_date: String,
    pub start_instant_iso: Option<String>,
    pub start_has_time: bool,
    pub source: EventSource,
    pub location: String,
    pub format: String,
    pub deck_format: String,
    pub game_mode: String,
    pub game_pace: String,
    pub players: String,
    pub max_players: Option<i64>,
    pub distance: Option<f64>,
    pub allow_undo: Option<bool>,
    pub game_duration: Option<String>,
    pub progress: Option<f64>,
    pub status: String,
    pub description: String,
    pub url: String,
    pub frontier_color: Option<String>,
    pub frontier_season_ids: Vec<String>,
    pub brand_id: Option<String>,
    pub brand_name: Option<String>,
    pub brand_logo_url: Option<String>,
    pub event_type: Option<String>,
    pub tier: Option<String>,
}

/// Build unified event records from an [`EventsStateResponse`], attaching matched brands
/// and covering Frontier season IDs.
#[must_use]
pub fn build_unified_events(state: &EventsStateResponse) -> Vec<UnifiedEvent> {
    let mut out = Vec::with_capacity(state.physical.len() + state.bga.len());

    for ev in &state.physical {
        let brand = primary_brand_for_event(
            BrandMatchSubject {
                name: &ev.name,
                series: "",
                source: EventSource::Physical,
            },
            &state.event_brands,
        );
        out.push(UnifiedEvent {
            id: format!("p-{}", ev.id),
            name: ev.name.clone(),
            series: String::new(),
            date: ev.date.clone(),
            formatted_date: ev.formatted_date.clone(),
            start_instant_iso: ev.start_instant_iso.clone(),
            start_has_time: ev.start_has_time,
            source: EventSource::Physical,
            location: ev.location.clone(),
            format: ev.format.clone(),
            deck_format: String::new(),
            game_mode: String::new(),
            game_pace: String::new(),
            players: ev.players.clone(),
            max_players: None,
            distance: ev.distance,
            allow_undo: None,
            game_duration: None,
            progress: None,
            status: String::new(),
            description: ev.description.clone(),
            url: ev.url.clone(),
            frontier_color: None,
            frontier_season_ids: Vec::new(),
            brand_id: brand.map(|b| b.id.clone()),
            brand_name: brand.map(|b| b.name.clone()),
            brand_logo_url: brand.map(|b| b.logo_url.clone()),
            event_type: None,
            tier: None,
        });
    }

    for ev in &state.bga {
        let brand = primary_brand_for_event(
            BrandMatchSubject {
                name: &ev.name,
                series: &ev.series,
                source: EventSource::Bga,
            },
            &state.event_brands,
        );
        let covering_seasons = frontier_seasons_for_date(&ev.date, &state.frontier_seasons);
        let season_ids = covering_seasons.into_iter().map(|s| s.id.clone()).collect();
        out.push(UnifiedEvent {
            id: format!("b-{}", ev.id),
            name: ev.name.clone(),
            series: ev.series.clone(),
            date: ev.date.clone(),
            formatted_date: ev.date.clone(),
            start_instant_iso: ev.start_instant_iso.clone(),
            start_has_time: ev.start_has_time,
            source: EventSource::Bga,
            location: String::new(),
            format: ev.format.clone(),
            deck_format: ev.deck_format.clone(),
            game_mode: ev.game_mode.clone(),
            game_pace: ev.game_pace.clone(),
            players: String::new(),
            max_players: ev.max_players,
            distance: None,
            allow_undo: ev.allow_undo,
            game_duration: ev.game_duration.clone(),
            progress: ev.progress,
            status: ev.status.clone(),
            description: String::new(),
            url: ev.url.clone(),
            frontier_color: ev.frontier_color.clone(),
            frontier_season_ids: season_ids,
            brand_id: brand.map(|b| b.id.clone()),
            brand_name: brand.map(|b| b.name.clone()),
            brand_logo_url: brand.map(|b| b.logo_url.clone()),
            event_type: None,
            tier: None,
        });
    }

    out
}

/// Filter [`UnifiedEvent`] records by source, format, deck format, pace, Frontier season, brand,
/// event type, and tier.
#[must_use]
pub fn filter_unified_events<'a>(
    events: &'a [UnifiedEvent],
    filter: &EventFilter,
) -> Vec<&'a UnifiedEvent> {
    events
        .iter()
        .filter(|ev| {
            match filter.source {
                BrandSource::All => {}
                BrandSource::Physical if ev.source != EventSource::Physical => return false,
                BrandSource::Bga if ev.source != EventSource::Bga => return false,
                _ => {}
            }
            if let Some(fmt) = filter.format.as_deref().filter(|s| !s.is_empty())
                && !ev.format.eq_ignore_ascii_case(fmt)
            {
                return false;
            }
            if let Some(deck) = filter.deck_format.as_deref().filter(|s| !s.is_empty())
                && !ev.deck_format.eq_ignore_ascii_case(deck)
            {
                return false;
            }
            if let Some(pace) = filter.game_pace.as_deref().filter(|s| !s.is_empty())
                && !ev.game_pace.eq_ignore_ascii_case(pace)
            {
                return false;
            }
            if filter.frontier_only && ev.frontier_color.is_none() {
                return false;
            }
            if let Some(season_id) = filter.frontier_season_id.as_deref().filter(|s| !s.is_empty())
                && !ev.frontier_season_ids.iter().any(|id| id == season_id)
            {
                return false;
            }
            if let Some(brand_id) = filter.brand_id.as_deref().filter(|s| !s.is_empty())
                && ev.brand_id.as_deref() != Some(brand_id)
            {
                return false;
            }
            if let Some(et) = filter.event_type.as_deref().filter(|s| !s.is_empty())
                && !ev
                    .event_type
                    .as_deref()
                    .is_some_and(|v| v.eq_ignore_ascii_case(et))
            {
                return false;
            }
            if let Some(tier) = filter.tier.as_deref().filter(|s| !s.is_empty())
                && !ev
                    .tier
                    .as_deref()
                    .is_some_and(|v| v.eq_ignore_ascii_case(tier))
            {
                return false;
            }
            true
        })
        .collect()
}

/// Orchestrator combining [`AttClient`] and [`NominatimClient`] to serve `/api/events/events`
/// and `/api/events/state`.
pub struct EventsSyncService {
    att: AttClient,
    nominatim: NominatimClient,
    nominatim_max_per_request: usize,
}

impl EventsSyncService {
    /// Construct a new [`EventsSyncService`] with the default per-request Nominatim budget of 5.
    #[must_use]
    pub const fn new(att: AttClient, nominatim: NominatimClient) -> Self {
        Self {
            att,
            nominatim,
            nominatim_max_per_request: 5,
        }
    }

    /// Override the per-request Nominatim lookup budget (default 5).
    #[must_use]
    pub const fn with_nominatim_budget(mut self, max_per_request: usize) -> Self {
        self.nominatim_max_per_request = max_per_request;
        self
    }

    /// Borrow the ATT API client.
    #[must_use]
    pub const fn att(&self) -> &AttClient {
        &self.att
    }

    /// Borrow the Nominatim geocoding / timezone client.
    #[must_use]
    pub const fn nominatim(&self) -> &NominatimClient {
        &self.nominatim
    }

    /// Serve `GET /api/events/events` (`features/events/api/data.php`).
    pub async fn fetch_events_data(
        &self,
        limit: usize,
        offset: usize,
    ) -> Result<EventsDataResponse, EventsDataError> {
        self.fetch_events_data_with_key(limit, offset, None).await
    }

    /// Serve `GET /api/events/events` with an optional per-call ATT API key override.
    ///
    /// Allows reusing a single shared [`EventsSyncService`] when the key is stored in DB settings.
    pub async fn fetch_events_data_with_key(
        &self,
        limit: usize,
        offset: usize,
        api_key_override: Option<&str>,
    ) -> Result<EventsDataResponse, EventsDataError> {
        if self.att.effective_api_key(api_key_override).is_none() {
            return Err(EventsDataError::NoApiKey);
        }

        let res = self
            .att
            .get_upcoming_tournaments_with_key(limit, offset, api_key_override)
            .await
            .map_err(|_| EventsDataError::UpstreamError)?;

        Ok(EventsDataResponse {
            total: res.total.unwrap_or(0),
            limit: res.limit.unwrap_or(limit),
            offset: res.offset.unwrap_or(offset),
            tournaments: res.tournaments,
        })
    }

    /// Serve `GET /api/events/state` (`features/events/api/state.php`) at the given `now_utc`.
    pub async fn build_events_state(
        &self,
        query: &EventsStateQuery,
        ctx: &EventsStateContext,
        now_utc: DateTime<Utc>,
    ) -> EventsStateResponse {
        self.build_events_state_with_key(query, ctx, now_utc, None)
            .await
    }

    /// Serve `GET /api/events/state` at `now_utc` with an optional per-call ATT API key override.
    pub async fn build_events_state_with_key(
        &self,
        query: &EventsStateQuery,
        ctx: &EventsStateContext,
        now_utc: DateTime<Utc>,
        api_key_override: Option<&str>,
    ) -> EventsStateResponse {
        let lang = if query.lang.trim().is_empty() {
            "fr"
        } else {
            query.lang.trim()
        };

        let city: String = query
            .city
            .as_deref()
            .unwrap_or("")
            .trim()
            .chars()
            .take(120)
            .collect();
        let radius = query.radius.unwrap_or(50).clamp(1, 500);

        let date_from = query
            .date_from
            .as_deref()
            .map(str::trim)
            .filter(|s| parse_strict_iso_date(s).is_some())
            .map(ToOwned::to_owned);
        let date_to = query
            .date_to
            .as_deref()
            .map(str::trim)
            .filter(|s| parse_strict_iso_date(s).is_some())
            .map(ToOwned::to_owned);

        let coords = match (query.lat, query.lon) {
            (Some(lat), Some(lon))
                if lat.is_finite()
                    && lon.is_finite()
                    && (-90.0..=90.0).contains(&lat)
                    && (-180.0..=180.0).contains(&lon) =>
            {
                Some((lat, lon))
            }
            _ => None,
        };

        let is_search =
            !city.is_empty() || coords.is_some() || date_from.is_some() || date_to.is_some();

        let budget = NominatimBudget::new(self.nominatim_max_per_request);
        let client_ip = query.client_ip.as_deref();

        let mut error = false;
        let mut city_not_found = false;
        let mut raw_tournaments: Vec<AttRawTournament> = Vec::new();
        let mut total_results: usize = 0;

        if is_search {
            let mut api_params = AttSearchParams {
                limit: 50,
                offset: 0,
                location: None,
                latitude: None,
                longitude: None,
                radius: None,
                date_from,
                date_to,
            };

            if let Some((lat, lon)) = coords {
                api_params.latitude = Some(lat);
                api_params.longitude = Some(lon);
                api_params.radius = Some(radius);
                if !city.is_empty() {
                    api_params.location = Some(city.clone());
                }
            } else if !city.is_empty() {
                if let Some(geo) = self.nominatim.geocode_city(&city, &budget, client_ip).await {
                    api_params.location = Some(city.clone());
                    api_params.latitude = Some(geo.lat);
                    api_params.longitude = Some(geo.lon);
                    api_params.radius = Some(radius);
                } else {
                    city_not_found = true;
                }
            }

            if !city_not_found {
                let outcome = self
                    .att
                    .search_tournaments_lenient_with_key(&api_params, api_key_override)
                    .await;
                if outcome.error {
                    error = true;
                } else {
                    total_results = outcome.total;
                    raw_tournaments = outcome.tournaments;
                }
            }
        } else {
            match self
                .att
                .get_upcoming_tournaments_with_key(50, 0, api_key_override)
                .await
            {
                Ok(res) => {
                    total_results = res.tournaments.len();
                    raw_tournaments = res.tournaments;
                }
                Err(_) => {
                    error = true;
                }
            }
        }

        // Batch timezone cache persistence across all venues in this response.
        self.nominatim.begin_tz_batch();
        let mut physical = Vec::with_capacity(raw_tournaments.len());
        for raw in &raw_tournaments {
            let location = raw.effective_location();
            let tz_name = if raw.raw_date().is_empty() {
                "UTC".to_string()
            } else {
                self.nominatim
                    .resolve_location_timezone(&location, &budget, client_ip)
                    .await
            };
            let tz = Tz::from_str(&tz_name).unwrap_or(chrono_tz::UTC);
            physical.push(normalize_physical_event(
                raw,
                lang,
                tz,
                self.att.tournament_base_url(),
            ));
        }
        let _ = self.nominatim.flush_tz_batch();

        let bga_upcoming = filter_bga_upcoming_tournaments(&ctx.bga_data.tournaments, now_utc);
        let bga_filter_opts = if bga_upcoming.is_empty() {
            BgaFilterOptions::default()
        } else {
            collect_bga_filter_options(&bga_upcoming)
        };

        let bga: Vec<BgaEventView> = bga_upcoming
            .iter()
            .map(|t| to_bga_event_view(t, &ctx.frontier_seasons))
            .collect();

        EventsStateResponse {
            error,
            city_not_found,
            is_search,
            total_results,
            physical,
            bga,
            bga_exported_at: ctx.bga_data.exported_at.clone(),
            bga_filter_opts,
            bga_list_url: BGA_LIST_URL.to_string(),
            frontier_seasons: ctx.frontier_seasons.clone(),
            frontier_logo_url: ctx.frontier_logo_url.clone(),
            event_brands: ctx.event_brands.clone(),
        }
    }
}
