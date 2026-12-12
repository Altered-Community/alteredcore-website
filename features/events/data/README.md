# BGA tournament data

`bga-tournaments.json` holds the BGA Altered tournament calendar (manual scrape from [BGA Altered tournaments](https://boardgamearena.com/tournamentlist?gamecateg=3&game=1909) or edited via **Admin → Events Settings**).

## Timezone & schema conventions

- Naive `start_datetime` values (e.g. `2026-06-08T21:00` without `Z`) default to **`Europe/Paris`** (CEST/CET), then convert to each visitor's local timezone in the browser.
- Override at file level with `"datetime_timezone": "UTC"`, or per tournament with `"start_timezone": "UTC"`.
- Both `players_registered` and `players_max` may be stored; only `players_max` is shown on the public site.

```json
{
  "scraped_at": "2026-06-01",
  "datetime_timezone": "Europe/Paris",
  "tournaments": [
    {
      "id": "566604",
      "name": "Week 13",
      "series": "NUC Turn Based S4",
      "start_datetime": "2026-06-08T21:00",
      "tournament_format": "Swiss System",
      "deck_format": "Standard No Unique",
      "game_pace": "Turn-Based",
      "players_registered": 30,
      "players_max": 256,
      "status": "Open to registrations",
      "url": "https://boardgamearena.com/tournament?id=566604"
    }
  ]
}
```

## Git tracking & deployment

`bga-tournaments.json` is tracked in git as the baseline dataset. During deployment, [`.github/workflows/deploy.yml`](../../../.github/workflows/deploy.yml) excludes `features/events/data/*.json` from mirror deletes, uploads `bga-tournaments.json.dist` instead, and `php sql/bootstrap.php` seeds `bga-tournaments.json` only when missing — preserving live updates made on the server.

**Admin (Events Settings):** upload a full JSON file, **download** the live JSON, or **add one tournament** via the form.
