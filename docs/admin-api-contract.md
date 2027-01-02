# AlteredCore Admin REST API Contract (`/api/v1/admin/*`)

> Authoritative JSON REST contract shared between the unified Angular 22 Admin UI (`frontend/src/app/features/admin/`) and the Rust/Axum backend (`backend/server/`).
> Covers every non-CardRef PHP admin screen (31 screens across Dashboard, Content CMS, Community, Chrome & Settings, Access & Features, and Feature Admin), plus a cross-reference to the existing Card Referential proxy endpoints (`/api/card-referential/*`).

---

## 1. Global Conventions

### 1.1 Base Path, Encoding & Content Types
- Base path: `/api/v1/admin`
- Standard request/response body: `application/json; charset=utf-8` (camelCase JSON field names).
- Multipart uploads: `multipart/form-data` (used only by Media Library uploads, TinyMCE editor image upload, Events BGA JSON upload, Events Frontier logo upload, and Events brand logo upload).
- Binary/file downloads: `GET /api/v1/admin/features/events/bga/download` returns `application/json` with `Content-Disposition: attachment; filename="bga-tournaments.json"`.
- Cache control: All admin API responses MUST send `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.

### 1.2 Authentication, CSRF & RBAC
- **Authentication**: Valid session cookie (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS). Caller MUST either hold a valid local Super Admin session (`adminSessionIsValid()`) OR be authenticated as a user whose real group has `can_access_admin = true`, OR hold one of the Keycloak realm roles `cards-edit`, `cards-lore`, `cards-bans` (which open the `cardref-*` sections, and only them).
  - Unauthenticated -> `401 Unauthorized` (`code: "unauthenticated"`).
  - Authenticated without admin access -> `403 Forbidden` (`code: "admin_access_required"`).
- **CSRF Protection**: Every mutating request (`POST`, `PUT`, `PATCH`, `DELETE`) MUST send `X-CSRF-Token` matching the session's 32-byte hex CSRF token (constant-time check). Invalid or missing token -> `403 Forbidden` with `{"error": "Invalid CSRF token.", "code": "csrf_invalid"}`.
- **RBAC Enforcement**:
  - **Super Admin (not previewing)** (`isTrueSuperAdmin = true`): bypasses section and capability checks.
  - **Group Preview (`sa_preview_group_id`)**:
    - Allowed when `isTrueSuperAdmin` OR caller's real group has `can_preview = true`.
    - When a non-Super-Admin previews a group, the effective capabilities and sections MUST be clamped (intersected) with their real group (`adminClampPreviewGroup`), preventing privilege escalation.
    - `isTrueSuperAdmin` becomes `false` whenever preview mode is active.
  - **Read (`GET`)**: Requires effective `can_access_admin` AND (`can_readonly_all` OR section present in effective `sections`).
  - **Create / Edit / Publish / Delete**: Requires effective `can_access_admin`, the target `section` explicitly present in effective `sections` (`can_readonly_all` NEVER grants write access), AND the required capability (`can_create`, `can_edit`, `can_publish`, `can_delete`).
  - Missing section or capability -> `403 Forbidden` (`code: "forbidden"`).
- **Removed Legacy Functionality**:
  - `type='code'` raw PHP page creation/editing and `allow_scripts` PHP editor gates are **permanently removed**. All custom pages are `type='content'` with strict HTML sanitization (`allow_scripts = false`).

### 1.3 Standard Error Format
All `4xx` / `5xx` JSON responses use:
```json
{
  "error": "Human-readable error summary",
  "code": "validation_error",
  "details": ["Field-level message 1", "Field-level message 2"]
}
```
Common status codes:
- `400` / `422`: Validation failure (`validation_error`, `invalid_path`, `invalid_url`, `invalid_json`)
- `401`: `unauthenticated`
- `403`: `csrf_invalid`, `admin_access_required`, `forbidden`, `privilege_escalation`, `super_admin_required`
- `404`: `not_found`
- `409`: `conflict` (duplicate slug/tag/id, or deleting a group with assigned users)
- `413`: `payload_too_large`
- `502`: `upstream_error` (GameApi, ATT, Listmonk, LibreTranslate, RSS fetch, Decks API, or formats manifest failure)
- `503`: `not_configured` (Listmonk, LibreTranslate, or GameApi not configured)

### 1.4 Security Rules (Parity with PHP `security-helpers.php` & `content-sanitize.php`)
- **Upload paths**: Must match `^uploads/[a-zA-Z0-9/_.-]+$`, no `..`, `//`, `\`, control chars, or dot-prefixed segments; confined via canonical path check under `uploads/<allowedSubfolder>/`; allowed extensions `jpg, jpeg, png, webp, gif, svg` (SVG strictly validated and disallowed on TinyMCE `editor-upload`).
- **Safe URLs**:
  - `safeHttpUrl`: strictly `http://` or `https://` with valid host and port `1..65535`.
  - `safeUrl(allowRelative, allowHash, allowMailto)`: additionally permits single-slash relative paths (`^/(?![/\\])` with no whitespace), `#fragment`, or valid `mailto:` when enabled.
- **HTML Sanitization**: Every rich HTML field (`news.content_*`, `pages.content_*`, `homepage_content_*`, `footer_col*_content_*`, `privacy_content_*`) MUST be sanitized server-side (using the `content-html` crate) with `allow_scripts = false`.
- **External Image Import (News)**: Saving a news article copies external `http(s)://` and `data:image/*` `<img>` sources into `uploads/editor/` (max 25 per request, SSRF-safe DNS/IP pinning, max 3 redirects, max `UPLOAD_MAX_SIZE`, WebP conversion). Failed images keep their original `src` and increment `failedImages`.

---

## 2. Admin Session, RBAC Context & Group Preview

### `GET /api/v1/admin/session`
- **RBAC**: Any admin panel user (`canViewAdminPanel()`).
- **Response `200`**:
```json
{
  "user": {
    "id": 1,
    "username": "alice",
    "email": "alice@example.com",
    "isSuperAdmin": true
  },
  "isTrueSuperAdmin": true,
  "realGroup": {
    "id": 1,
    "name": "Admin",
    "slug": "admin",
    "color": "#f59e0b",
    "icon": "crown"
  },
  "effective": {
    "canAccessAdmin": true,
    "canCreate": true,
    "canEdit": true,
    "canPublish": true,
    "canDelete": true,
    "canReadonlyAll": false,
    "canPreview": true,
    "sections": ["dashboard", "news", "categories", "..."]
  },
  "preview": {
    "enabled": true,
    "activeGroupId": null,
    "activeGroupName": null,
    "groups": [
      { "id": 1, "name": "Admin", "color": "#f59e0b", "icon": "crown" }
    ]
  },
  "flags": {
    "maintenanceEnabled": false,
    "translateEnabled": true,
    "listmonkEnabled": true,
    "listmonkUrl": "https://lists.example.com",
    "cardApiDrivesFrontier": true,
    "storeKcUserData": true
  },
  "activeFeatures": ["cards", "rebuilder", "events", "tournaments", "deck-vote", "card-referential"],
  "featureAdminSections": [
    {
      "section": "altered-json",
      "featureId": "cards",
      "featureName": "Altered Cards",
      "featureActive": true,
      "labelEn": "Altered JSON",
      "labelFr": "Altered JSON",
      "icon": "code",
      "hideInNav": false
    }
  ]
}
```
> Note: When `isTrueSuperAdmin` is `true` (not previewing), `effective.sections` contains ALL known core + feature section keys (`adminAllSectionKeys()`), except `cardref-*`: for everybody, those come from the Keycloak realm roles of the access token. `preview.groups` is empty unless `preview.enabled` is `true`.

### `POST /api/v1/admin/session/preview`
- **RBAC**: `canPreviewGroups()` (true Super Admin or real group `can_preview = true`).
- **Request**: `{ "groupId": 2 }` (`null` or `0` exits preview).
- **Behavior**: If `groupId > 0`, verifies `{user_groups}` row exists (`404` if not) and stores `sa_preview_group_id` in session; otherwise clears it.
- **Response `200`**: Updated session object (same shape as `GET /api/v1/admin/session`).

---

## 3. Dashboard

### `GET /api/v1/admin/dashboard`
- **RBAC**: Any admin panel user.
  - `counts`, `visits`, `topPages`, and `chart` are queried and populated ONLY when caller has section `dashboard` (`canViewDashboard = true`).
  - `pending.news` populated ONLY when caller has section `news` + `can_publish`.
  - `pending.projects` populated ONLY when caller has section `projects` + `can_publish`.
  - `pending.builders` populated ONLY when caller has section `community-builders` + `can_publish` AND `rebuilder` feature is active.
- **Response `200`**:
```json
{
  "canViewDashboard": true,
  "counts": {
    "totalNews": 42,
    "publishedNews": 38,
    "newsCategories": 5,
    "totalUsers": 1200,
    "kcUsers": 1190,
    "adminUsers": 3
  },
  "visits": {
    "viewsToday": 150,
    "views7d": 1240,
    "views30d": 5890,
    "uniqueToday": 64,
    "unique7d": 410,
    "unique30d": 1520
  },
  "topPages": [
    { "page": "cards", "total": 2100 }
  ],
  "chart": [
    { "date": "2026-11-21", "label": "21/11", "views": 180, "uniques": 72 }
  ],
  "pending": {
    "news": [
      { "id": 12, "title": "Draft title", "category": "News", "createdAt": "2026-12-19T14:20:00Z" }
    ],
    "projects": [
      { "id": 5, "title": "Deck Tracker", "category": "Tools", "submittedBy": "bob", "createdAt": "2026-12-18T10:00:00Z" }
    ],
    "builders": [
      { "id": 3, "title": "AlteredDB", "createdAt": "2026-12-17T08:30:00Z" }
    ]
  }
}
```
> `chart` always covers the last 30 calendar days (`today - 29d` .. `today`), zero-filled for days without rows. `topPages` is top 8 over the last 30 days. Each `pending` array has max 10 items sorted by `created_at DESC`.

---

## 4. Content CMS

### 4.1 News (`section: "news"`)

#### `GET /api/v1/admin/news`
- **Query**: `q` (matches `title_en` or `title_fr`), `date` (matches `published_at` or `created_at` prefix/substring), `page` (default `1`), `pageSize` (default `20`, max `100`).
- **Response `200`**:
```json
{
  "items": [
    {
      "id": 1,
      "slug": "demo-news-article",
      "titleEn": "Demo news article",
      "titleFr": "Article de démo",
      "categoryId": 1,
      "categoryNameEn": "News",
      "isPublished": true,
      "isPinned": false,
      "publishedAt": "2026-01-01T12:00:00",
      "createdAt": "2026-01-01T12:00:00"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20,
  "totalPages": 1
}
```
- **Ordering**: `is_pinned DESC, COALESCE(published_at, created_at) DESC`.

#### `GET /api/v1/admin/news/{id}`
- **Response `200`**:
```json
{
  "item": {
    "id": 1,
    "categoryId": 1,
    "slug": "demo-news-article",
    "titleEn": "Demo news article",
    "titleFr": "Article de démo",
    "excerptEn": "Excerpt EN",
    "excerptFr": "Extrait FR",
    "contentEn": "<p>...</p>",
    "contentFr": "<p>...</p>",
    "image": "uploads/news/20260101_000000_abcd1234.webp",
    "youtubeUrl": null,
    "authors": "Alice, Bob",
    "translators": "Carol",
    "publishedAt": "2026-01-01T12:00",
    "isPublished": true,
    "isPinned": false
  }
}
```

#### `POST /api/v1/admin/news` (`can_create`) / `PUT /api/v1/admin/news/{id}` (`can_edit`)
- **Request**:
```json
{
  "categoryId": 1,
  "titleEn": "Required",
  "titleFr": "Requis",
  "excerptEn": "Optional",
  "excerptFr": "Optionnel",
  "contentEn": "<p>Required</p>",
  "contentFr": "<p>Requis</p>",
  "image": "uploads/news/foo.webp",
  "youtubeUrl": "https://www.youtube.com/watch?v=...",
  "authors": "Alice, Bob",
  "translators": "Carol",
  "publishedAt": "2026-12-20T10:30",
  "isPublished": true
}
```
- **Validation & Side Effects**:
  - `titleEn`, `titleFr`, `contentEn`, `contentFr` required (non-empty trimmed).
  - `youtubeUrl`: optional; if non-empty, must pass `safeHttpUrl`.
  - `image`: optional; if non-empty, validated inside `uploads/news/` (`ADMIN_UPLOAD_IMAGE_EXTS`, must exist). On `PUT`, if cleared (`""`/`null`) while existing `image` is non-empty and caller lacks `can_delete`, preserve existing `image`.
  - `authors`, `translators`: normalized comma-separated names, max 500 chars each.
  - `publishedAt`: accepts `YYYY-MM-DDTHH:MM[:SS]` or `YYYY-MM-DD HH:MM[:SS]`; empty defaults to `NOW()`.
  - `isPublished`: forced to `false` if caller lacks `can_publish`.
  - Sanitizes `contentEn` & `contentFr`, then imports external/data `<img>` sources into `uploads/editor/`.
  - Slug auto-generated from `titleEn` (unique, suffixed `-2`, `-3`, …) on create or if existing row has empty slug.
- **Response `201` / `200`**: `{ "item": { ... }, "failedImages": 0 }`

#### `POST /api/v1/admin/news/{id}/pin` (`can_edit`)
- **Request**: `{}` (toggles `is_pinned`).
- **Response `200`**: `{ "id": 1, "isPinned": true }`.

#### `DELETE /api/v1/admin/news/{id}` (`can_delete`)
- **Response `200`**: `{ "ok": true }`.

#### `GET /api/v1/admin/news/{id}/newsletter` (`section: "news"`)
- **Response `200`**:
```json
{
  "news": { "id": 1, "titleEn": "...", "titleFr": "...", "isPublished": true },
  "canSave": true,
  "listmonkEnabled": true,
  "listmonkUrl": "https://lists.example.com",
  "lists": { "fr": 2, "en": 3 },
  "previews": { "fr": "<!DOCTYPE html>...", "en": "<!DOCTYPE html>..." }
}
```

#### `POST /api/v1/admin/news/{id}/newsletter` (`section: "news"` + `can_publish`)
- **Request**: `{ "langs": ["fr", "en"] }` (at least one configured language required).
- **Response `200`**:
```json
{
  "saved": [
    { "lang": "fr", "number": 14, "updated": false }
  ],
  "errors": []
}
```
- `503` if Listmonk is not configured.

---

### 4.2 Translation Utility (`section: "news"` + `can_create || can_edit`)

#### `POST /api/v1/admin/translate`
- **Request**: `{ "content": "<p>Hello</p>", "source": "en", "target": "fr" }`
- **Validation**: `source` and `target` in `["en", "fr"]` and `source !== target`; `content` byte length <= `200000` (`413` if exceeded). Empty/whitespace content returns `{ "translated": "" }`.
- **Response `200`**: `{ "translated": "<p>Bonjour</p>" }`
- `503` if `TRANSLATE_URL`/`TRANSLATE_API_KEY` not configured; `502` on upstream failure.

---

### 4.3 News Categories (`section: "categories"`)

- `GET /api/v1/admin/categories` -> `{ "items": [{ "id": 1, "nameEn": "News", "nameFr": "Actualités", "slug": "news", "isHidden": false, "sortOrder": 0, "newsCount": 12 }] }` (ordered by `sort_order, name_en`).
- `GET /api/v1/admin/categories/{id}` -> `{ "item": { ... } }`.
- `POST /api/v1/admin/categories` (`can_create`) -> Body `{ nameEn, nameFr, slug?, isHidden? }`. Auto-slugifies `nameEn` if `slug` omitted; `409` on duplicate slug. Returns `201 { "item": { ... } }`.
- `PUT /api/v1/admin/categories/{id}` (`can_edit`) -> Body `{ nameEn, nameFr, slug?, isHidden? }`. Returns `200 { "item": { ... } }`.
- `POST /api/v1/admin/categories/{id}/move` (`can_edit`) -> Body `{ "direction": "up" | "down" }`. Returns `200 { "ok": true }`.
- `DELETE /api/v1/admin/categories/{id}` (`can_delete`) -> Returns `200 { "ok": true }`.

---

### 4.4 RSS Feeds (`section: "rss"`)

- `GET /api/v1/admin/rss` -> `{ "items": [{ "id", "name", "url", "urlFr", "categoryId", "categoryName", "refreshMinutes", "mapTitle", "mapLink", "mapDescription", "mapImage", "mapDate", "isVisible", "sortOrder", "lastFetchedAt" }] }` (ordered `sort_order ASC, id ASC`).
- `GET /api/v1/admin/rss/{id}` -> `{ "item": { ... } }`.
- `POST /api/v1/admin/rss` (`can_create`) / `PUT /api/v1/admin/rss/{id}` (`can_edit`):
  - Body: `{ name, url, urlFr?, categoryId?, refreshMinutes, mapTitle, mapLink, mapDescription, mapImage, mapDate, isVisible, sortOrder }`.
  - Validation: `name` required; `url` required & `safeHttpUrl`; `urlFr` optional & `safeHttpUrl`; `refreshMinutes` clamped `[5..1440]`; `map_*` must match `^[a-zA-Z0-9_:-]{0,64}$`; `isVisible` forced `false` if `!can_publish`.
  - Returns `201` / `200 { "item": { ... } }`.
- `POST /api/v1/admin/rss/{id}/toggle` (`can_publish`) -> `{ "id": 1, "isVisible": true }`.
- `POST /api/v1/admin/rss/{id}/move` (`can_edit`) -> Body `{ "direction": "up" | "down" }`. Returns `{ "ok": true }`.
- `POST /api/v1/admin/rss/{id}/refresh` (`can_edit`) -> Fetches feed now (SSRF-safe). Returns `200 { "ok": true, "lastFetchedAt": "..." }` or `502` on fetch failure.
- `DELETE /api/v1/admin/rss/{id}` (`can_delete`) -> Returns `{ "ok": true }` (cascades `rss_cache`).

---

### 4.5 Homepage (`section: "homepage"`)

- `GET /api/v1/admin/homepage` -> `{ "contentEn": "...", "contentFr": "..." }`.
- `PUT /api/v1/admin/homepage` (`can_edit`) -> Body `{ "contentEn": "...", "contentFr": "..." }`. Sanitizes HTML (`allow_scripts = false`) and stores `homepage_content_en`, `homepage_content_fr`. Returns `200 { "contentEn": "...", "contentFr": "..." }`.

---

### 4.6 Pages (`section: "pages"`)

> **Important**: `type='code'` PHP pages are permanently removed. Custom pages are strictly `type='content'` HTML pages (`allow_scripts` is always `false`).

#### `GET /api/v1/admin/pages`
- **Query**: `q`, `status` (`"" | "visible" | "hidden"`).
- **Response `200`**:
```json
{
  "customPages": [
    {
      "id": 10,
      "slug": "about",
      "type": "content",
      "titleEn": "About",
      "titleFr": "À propos",
      "isVisible": true,
      "sortOrder": 10,
      "updatedAt": "2026-12-01T10:00:00"
    }
  ],
  "featurePages": [
    {
      "slug": "cards",
      "titleEn": "Cards",
      "titleFr": "Cartes",
      "featureId": "cards",
      "featureName": "Altered Cards",
      "featureIcon": "layers",
      "featureActive": true,
      "adminOnly": false,
      "hidden": false
    }
  ],
  "corePages": [
    {
      "id": 1,
      "slug": "news",
      "titleEn": "News",
      "titleFr": "Actualités",
      "isVisible": true,
      "sortOrder": 0,
      "isCoreSpa": true
    }
  ]
}
```
> `corePages` is non-empty ONLY when `isTrueSuperAdmin` is `true`.

#### `GET /api/v1/admin/pages/{id}`
- **Response `200`**: `{ "item": { "id", "slug", "type": "content", "titleEn", "titleFr", "contentEn", "contentFr", "isVisible", "sortOrder", "isCoreSpa": false } }`.
- Rejects protected core pages for non-Super-Admin (`403`).

#### `POST /api/v1/admin/pages` (`can_create`) / `PUT /api/v1/admin/pages/{id}` (`can_edit`)
- **Request**: `{ "slug": "about", "titleEn": "About", "titleFr": "À propos", "contentEn": "<p>...</p>", "contentFr": "<p>...</p>", "isVisible": true, "sortOrder": 10 }`
- **Validation**:
  - `slug`: lowercase `^[a-z0-9][a-z0-9-]*$`, must not collide with reserved/feature/core slugs (locked on `isCoreSpa` updates), unique (`409`).
  - `titleEn` required.
  - `isVisible`: forced `false` if `!can_publish`.
  - Sanitizes `contentEn`, `contentFr` (`allow_scripts = false`).
  - Rejects any attempt to create or edit a non-core-SPA `type='code'` row (`403`).
- **Response `201` / `200`**: `{ "item": { ... } }`.

#### `POST /api/v1/admin/pages/{id}/toggle` (`can_publish`)
- Toggles `isVisible` on custom content pages. Rejects core SPA pages (`400`) and core pages for non-Super-Admin (`403`).
- **Response `200`**: `{ "id": 10, "isVisible": false }`.

#### `POST /api/v1/admin/pages/feature-visibility` (`can_publish`)
- **Request**: `{ "slug": "playset" }` (toggles hidden state in `FeaturePolicy`, or optional explicit `"hidden": true|false`).
- Rejects `admin_only` feature pages (`400`) and unknown slugs (`404`).
- **Response `200`**: `{ "slug": "playset", "hidden": true }`.

#### `DELETE /api/v1/admin/pages/{id}` (`can_delete`)
- Rejects core pages and core SPA slugs (`403`).
- **Response `200`**: `{ "ok": true }`.

---

### 4.7 Media Library & Editor Upload

**Media-capable sections**: `media`, `news`, `pages`, `homepage`, `banner`, `logo`, `footer`, `privacy`, `projects`, `community-builders`.

#### `GET /api/v1/admin/media/folders`
- **RBAC**: Any media-capable section (read).
- **Response `200`**: `{ "folders": [{ "name": "news", "count": 14 }] }`.

#### `POST /api/v1/admin/media/folders`
- **RBAC**: Section `media` + `can_create`.
- **Request**: `{ "folder": "events" }` (`^[a-z0-9_-]{1,40}$`).
- **Response `201`**: `{ "folder": "events" }` (`409` if already exists).

#### `GET /api/v1/admin/media/files`
- **RBAC**: Any media-capable section (read).
- **Query**: `folder` (required, `^[a-z0-9_-]{1,40}$`).
- **Response `200`**:
```json
{
  "folder": "news",
  "images": [
    {
      "path": "uploads/news/20261201_101500_a1b2c3d4.webp",
      "url": "/uploads/news/20261201_101500_a1b2c3d4.webp",
      "name": "20261201_101500_a1b2c3d4.webp",
      "size": 48120
    }
  ]
}
```

#### `POST /api/v1/admin/media/files`
- **RBAC**: Any media-capable section with `can_create || can_edit` (creating a missing folder additionally requires `media` + `can_create`).
- **Request (`multipart/form-data`)**: `folder` (string), `file` (image: JPG/PNG/WebP/GIF <= 5 MB or sanitized SVG <= 2 MB).
- **Behavior**: Converts raster images to WebP when supported; generates `<YYYYmmdd_His>_<8hex>.<ext>`.
- **Response `201`**: `{ "path": "uploads/news/...", "url": "/uploads/news/...", "name": "...", "size": 48120 }`.

#### `DELETE /api/v1/admin/media/files`
- **RBAC**: Section `media` + `can_delete`.
- **Request**: `{ "folder": "news", "file": "20261201_101500_a1b2c3d4.webp" }` (strictly no path separators, dotfiles, or disallowed extensions).
- **Response `200`**: `{ "ok": true }`.

#### `POST /api/v1/admin/media/editor-upload`
- **RBAC**: Any media-capable section with `can_create || can_edit`.
- **Request (`multipart/form-data`)**: `file` (raster image only: JPG/PNG/WebP/GIF <= 5 MB; NO SVG). Saves under `uploads/editor/`.
- **Response `200`**: `{ "location": "/uploads/editor/20261220_100000_abcd1234.webp" }` (TinyMCE `images_upload_handler` format).

---

## 5. Community

### 5.1 Projects (`section: "projects"`)
- `GET /api/v1/admin/projects` — Query: `q`, `source` (`""|"admin"|"user"`), `status` (`""|"pending"|"hidden"`), `cat` (`""|"none"|"<id>"`), `page` (default 1), `pageSize` (default 20).
  - Returns `{ items: [{ id, categoryId, categoryName, title, url, image, source, submittedBy, isApproved, isVisible, sortOrder, createdAt }], total, page, pageSize, totalPages, pendingCount }`.
- `GET /api/v1/admin/projects/{id}` -> `{ "item": { ...including description } }`.
- `POST /api/v1/admin/projects` (`can_create`) / `PUT /api/v1/admin/projects/{id}` (`can_edit`):
  - Body: `{ categoryId?, title, description?, url, image?, submittedBy?, source: "admin"|"user", isApproved, isVisible, sortOrder }`.
  - Validation: `title` required; `url` required & `safeHttpUrl`; `image` validated under `uploads/projects/` (preserved on `PUT` if cleared without `can_delete`); `isApproved` forced `false` if `!can_publish`.
- `POST /api/v1/admin/projects/{id}/toggle-visible` (`can_publish`) -> `{ "id", "isVisible" }`.
- `POST /api/v1/admin/projects/{id}/toggle-approved` (`can_publish`) -> Flips `isApproved`; when moving `false -> true`, ALSO sets `isVisible = true`. Returns `{ "id", "isApproved", "isVisible" }`.
- `POST /api/v1/admin/projects/{id}/move` (`can_edit`) -> Body `{ "direction": "up"|"down" }` (renumbers `sort_order` 10, 20, 30…). Returns `{ "ok": true }`.
- `DELETE /api/v1/admin/projects/{id}` (`can_delete`) -> Safely unlinks local image under `uploads/projects/`. Returns `{ "ok": true }`.

### 5.2 Project Categories (`section: "project-categories"`)
- `GET /api/v1/admin/project-categories` -> `{ "items": [{ "id", "nameEn", "nameFr", "slug", "isHidden", "sortOrder", "projectCount" }] }`.
- `GET /api/v1/admin/project-categories/{id}` -> `{ "item": { ... } }`.
- `POST /api/v1/admin/project-categories` (`can_create`) / `PUT /api/v1/admin/project-categories/{id}` (`can_edit`) -> Body `{ nameEn, nameFr, slug?, isHidden? }`.
- `POST /api/v1/admin/project-categories/{id}/move` (`can_edit`) -> Body `{ "direction": "up"|"down" }`.
- `DELETE /api/v1/admin/project-categories/{id}` (`can_delete`) -> `{ "ok": true }`.

### 5.3 Community Builders (`section: "community-builders"`)
- `GET /api/v1/admin/community-builders` — Query: `q`, `page`, `pageSize` (default 20).
  - Returns `{ items: [{ id, title, descEn, descFr, url, image, deckbuilderUrl, deckbuilderLogo, deckbuilderEnabled, isVisible, sortOrder, createdAt }], total, page, pageSize, totalPages, featureActive }`.
- `GET /api/v1/admin/community-builders/{id}` -> `{ "item": { ... } }`.
- `POST /api/v1/admin/community-builders` (`can_create`) / `PUT /api/v1/admin/community-builders/{id}` (`can_edit`):
  - Body: `{ title, descEn?, descFr?, url, image?, deckbuilderUrl?, deckbuilderLogo?, deckbuilderEnabled, isVisible, sortOrder }`.
  - Validation: `title` required; `url` required & `safeHttpUrl`; `deckbuilderUrl` optional & `safeHttpUrl` after replacing `{deck_id}` with a dummy UUID; `image` and `deckbuilderLogo` validated inside `uploads/community-builders/`; `isVisible` forced `false` if `!can_publish`.
- `POST /api/v1/admin/community-builders/{id}/toggle-visible` (`can_publish`) -> `{ "id", "isVisible" }`.
- `POST /api/v1/admin/community-builders/{id}/move` (`can_edit`) -> Body `{ "direction": "up"|"down" }`.
- `DELETE /api/v1/admin/community-builders/{id}` (`can_delete`) -> Safely unlinks local `image` under `uploads/community-builders/`. Returns `{ "ok": true }`.

---

## 6. Chrome & Settings

### 6.1 Site Settings (`section: "settings"`)
- `GET /api/v1/admin/settings` ->
```json
{
  "siteName": "AlteredCore",
  "defaultSiteName": "AlteredCore",
  "cookieConsentEn": "",
  "cookieConsentFr": "",
  "metaDescriptionEn": "",
  "metaDescriptionFr": "",
  "defaultMetaDescriptionEn": "...",
  "defaultMetaDescriptionFr": "...",
  "ogImage": "",
  "twitterHandle": ""
}
```
- `PUT /api/v1/admin/settings` (`can_edit`) -> Body `{ siteName, cookieConsentEn, cookieConsentFr, metaDescriptionEn, metaDescriptionFr, ogImage, twitterHandle }`. Validates `ogImage` (relative path without `..`/`\`/control chars or `safeHttpUrl`). Returns updated settings.

### 6.2 Banner (`section: "banner"`)
- `GET /api/v1/admin/banner` -> `{ "titleEn", "titleFr", "subtitleEn", "subtitleFr", "btnLabelEn", "btnLabelFr", "btnUrl", "bgImage" }`.
- `PUT /api/v1/admin/banner` (`can_edit`) -> Body `{ titleEn, titleFr, subtitleEn, subtitleFr, btnLabelEn, btnLabelFr, btnUrl, bgImage }`. Validates `bgImage` in `uploads/banner/` (preserved if cleared without `can_delete`) and `btnUrl` via `safeUrl(allowRelative=true, allowHash=true, allowMailto=false)`. Returns updated banner.

### 6.3 Announcements (`section: "announcement"`)
- `GET /api/v1/admin/announcements` -> `{ "items": [{ "id", "titleEn", "titleFr", "textEn", "textFr", "color", "icon", "linkUrl", "linkTarget", "linkLabelEn", "linkLabelFr", "isActive", "sortOrder", "createdAt" }] }`.
- `GET /api/v1/admin/announcements/{id}` -> `{ "item": { ... } }`.
- `POST /api/v1/admin/announcements` (`can_create`) / `PUT /api/v1/admin/announcements/{id}` (`can_edit`):
  - Body: `{ titleEn, titleFr, textEn, textFr, color, icon, sortOrder, linkUrl?, linkTarget: "_self"|"_blank", linkLabelEn?, linkLabelFr? }`.
  - Validation: at least one of `titleEn`/`titleFr`/`textEn`/`textFr` non-empty; `color` in `primary|secondary|success|danger|warning|info|light|dark`; `linkUrl` safe URL (`allowRelative=true, allowHash=true, allowMailto=false`).
- `POST /api/v1/admin/announcements/{id}/toggle-active` (`can_publish`) -> Only one announcement active at a time (activating one deactivates all others). Returns `{ "id", "isActive" }`.
- `DELETE /api/v1/admin/announcements/{id}` (`can_delete`) -> `{ "ok": true }`.

### 6.4 Logo (`section: "logo"`)
- `GET /api/v1/admin/logo` -> `{ "logoPath": "uploads/logo/..." | null, "logoUrl": "/uploads/logo/..." | null }`.
- `PUT /api/v1/admin/logo` (`can_edit`) -> Body `{ "logoPath": "uploads/logo/..." }` (validated in `uploads/logo/`). Returns `{ "logoPath", "logoUrl" }`.
- `DELETE /api/v1/admin/logo` (`can_delete`) -> Unlinks file under `uploads/logo/` and clears `logo_path`. Returns `{ "ok": true }`.

### 6.5 Navigation (`section: "nav"`)
- `GET /api/v1/admin/nav` ->
```json
{
  "items": [
    {
      "id": 1,
      "parentId": null,
      "itemType": "link",
      "labelEn": "Home",
      "labelFr": "Accueil",
      "descriptionEn": "",
      "descriptionFr": "",
      "url": "/pages/index",
      "icon": "house",
      "sortOrder": 10,
      "isVisible": true,
      "isIframe": false,
      "isBlank": false,
      "isFullwidth": false,
      "hideLabel": false,
      "isSidebarToggle": false,
      "isSeparator": false,
      "isSectionHeader": false,
      "depth": 0
    }
  ]
}
```
- `GET /api/v1/admin/nav/{id}` -> `{ "item": { ... } }`.
- `POST /api/v1/admin/nav` (`can_create`) / `PUT /api/v1/admin/nav/{id}` (`can_edit`):
  - Body: `{ parentId?, itemType: "link"|"separator"|"section_header", labelEn, labelFr, descriptionEn?, descriptionFr?, url, icon, sortOrder, isVisible, isIframe, isBlank, isFullwidth, hideLabel }`.
  - Validation: labels required unless `separator`; `description_*` truncated to 160 chars (empty for separator/header); `url` forced to `#` for separator/header/sidebar-toggle, validated as `safeHttpUrl` if `isIframe`, else `safeUrl(true, true, false)`; `parentId` must be a valid top-level item `!= id`; `isVisible` forced `false` if `!can_publish`.
- `POST /api/v1/admin/nav/{id}/toggle` (`can_publish`) -> `{ "id", "isVisible" }`.
- `POST /api/v1/admin/nav/{id}/move` (`can_edit`) -> Body `{ "direction": "up"|"down" }` (scoped to same `parentId`).
- `DELETE /api/v1/admin/nav/{id}` (`can_delete`) -> Rejects `isSidebarToggle = true` with `400`.

### 6.6 Sidebar (`section: "sidebar"`)
- `GET /api/v1/admin/sidebar` -> `{ "items": [{ "id", "itemType": "link"|"separator"|"section_header", "labelEn", "labelFr", "url", "icon", "sortOrder", "isVisible", "isSeparator", "isSectionHeader", "isBlank" }] }`.
- `GET /api/v1/admin/sidebar/{id}` -> `{ "item": { ... } }`.
- `POST /api/v1/admin/sidebar` (`can_create`) / `PUT /api/v1/admin/sidebar/{id}` (`can_edit`) -> Body `{ itemType, labelEn, labelFr, url, icon, sortOrder, isVisible, isBlank }`.
- `POST /api/v1/admin/sidebar/{id}/toggle` (`can_publish`) -> `{ "id", "isVisible" }`.
- `POST /api/v1/admin/sidebar/{id}/move` (`can_edit`) -> Body `{ "direction": "up"|"down" }`.
- `DELETE /api/v1/admin/sidebar/{id}` (`can_delete`) -> `{ "ok": true }`.

### 6.7 User Menu (`section: "user-menu"`)
- `GET /api/v1/admin/user-menu` -> `{ "items": [{ "id", "type": "system"|"link"|"separator", "systemKey", "labelEn", "labelFr", "url", "icon", "sortOrder", "isVisible", "adminOnly" }] }`.
- `GET /api/v1/admin/user-menu/{id}` -> Only `type = "link"` (`404` otherwise).
- `POST /api/v1/admin/user-menu` (`can_create`) -> Body `{ type: "link"|"separator", labelEn?, labelFr?, url?, icon?, sortOrder?, adminOnly? }`. (`labelEn` required for `link`; `url` validated via `safeUrl(true, true, false)`).
- `PUT /api/v1/admin/user-menu/{id}` (`can_edit`) -> Only `type = "link"`. Body `{ labelEn, labelFr?, url?, icon?, sortOrder, adminOnly }`.
- `POST /api/v1/admin/user-menu/{id}/toggle` (`can_publish`) -> `{ "id", "isVisible" }`.
- `POST /api/v1/admin/user-menu/{id}/move` (`can_edit`) -> Body `{ "direction": "up"|"down" }` (renumbers `sort_order` 10, 20, 30…).
- `DELETE /api/v1/admin/user-menu/{id}` (`can_delete`) -> Refuses `type = "system"` (`400`).

### 6.8 Footer (`section: "footer"`)
- `GET /api/v1/admin/footer` ->
```json
{
  "tagline": { "en": "Your Altered TCG companion", "fr": "Votre compagnon Altered TCG" },
  "legal": {
    "rightsEn": "All rights reserved.",
    "rightsFr": "Tous droits réservés.",
    "fanLabelEn": "Altered TCG Fan Site",
    "fanLabelFr": "Altered TCG Fan Site",
    "unofficialEn": "Unofficial fan site — not affiliated with Equinox.",
    "unofficialFr": "Site fan non officiel — non affilié à Equinox."
  },
  "columns": [
    {
      "num": 1,
      "titleEn": "",
      "titleFr": "",
      "contentEn": "",
      "contentFr": "",
      "links": [
        { "id": 1, "labelEn": "News", "labelFr": "News", "url": "/pages/news", "icon": "newspaper", "columnNum": 1, "sortOrder": 1 }
      ]
    }
  ]
}
```
- `PUT /api/v1/admin/footer/tagline` (`can_edit`) -> Body `{ en, fr }`.
- `PUT /api/v1/admin/footer/legal` (`can_edit`) -> Body `{ rightsEn, rightsFr, fanLabelEn, fanLabelFr, unofficialEn, unofficialFr }`.
- `PUT /api/v1/admin/footer/columns/titles` (`can_edit`) -> Body `{ columns: [{ num: 1..4, titleEn, titleFr }] }`.
- `PUT /api/v1/admin/footer/columns/content` (`can_edit`) -> Body `{ columns: [{ num: 1..4, contentEn, contentFr }] }` (sanitizes HTML for each column).
- `POST /api/v1/admin/footer/links` (`can_create`) / `PUT /api/v1/admin/footer/links/{id}` (`can_edit`) -> Body `{ labelEn, labelFr, url, icon?, columnNum: 1..4, sortOrder }`. Validates `url` via `safeUrl(true, true, true)`.
- `POST /api/v1/admin/footer/links/{id}/move` (`can_edit`) -> Body `{ "direction": "up"|"down" }` (scoped to `columnNum`).
- `DELETE /api/v1/admin/footer/links/{id}` (`can_delete`) -> `{ "ok": true }`.

### 6.9 Privacy Policy (`section: "privacy"`)
- `GET /api/v1/admin/privacy` -> `{ "contentEn": "...", "contentFr": "..." }`.
- `PUT /api/v1/admin/privacy` (`can_edit`) -> Body `{ contentEn, contentFr }`. Sanitizes HTML (`allow_scripts = false`).

### 6.10 Shortcodes (`section: "shortcodes"`)
- `GET /api/v1/admin/shortcodes` — Allowed for `shortcodes` section OR any TinyMCE-capable editor section (`news`, `pages`, `homepage`, `footer`, `privacy`).
  - Returns `{ "shortcodes": [{ "tag": "btn", "buttonId": "altered_btn", "label": "Button / Link", "description": "...", "mceIcon": "link", "params": [...] }] }`.
- `GET /api/v1/admin/shortcodes/{tag}` (`section: "shortcodes"`) -> `{ "item": { ... } }`.
- `POST /api/v1/admin/shortcodes` (`section: "shortcodes"` + `can_create`) -> Body `{ tag, buttonId?, label, description?, mceIcon?, params: [...] }`. Validates `tag` `^[a-z][a-z0-9_-]{0,39}$`, unique (`409`), `label` required, `params` JSON array. Persists to `data/tinymce_shortcodes.json`.
- `PUT /api/v1/admin/shortcodes/{tag}` (`section: "shortcodes"` + `can_edit`) -> Same body (`tag` immutable).
- `DELETE /api/v1/admin/shortcodes/{tag}` (`section: "shortcodes"` + `can_delete`) -> `{ "ok": true }`.

### 6.11 Maintenance (`section: "maintenance"`)
- `GET /api/v1/admin/maintenance` -> `{ "enabled": false, "titleEn": "", "titleFr": "", "textEn": "", "textFr": "" }`.
- `PUT /api/v1/admin/maintenance` (`can_edit`) -> Body `{ enabled, titleEn, titleFr, textEn, textFr }`. Returns updated state.

---

## 7. Access & Features

### 7.1 Users (`section: "users"`)
- `GET /api/v1/admin/users` — Query: `q` (matches email/username/admin_username/kc_sub), `group` (`""|"none"|"<id>"`), `page` (default 1), `pageSize` (default 25).
  - Returns:
```json
{
  "items": [
    {
      "id": 1,
      "kcSub": "uuid-or-null",
      "email": "alice@example.com",
      "username": "alice",
      "isAdmin": true,
      "adminUsername": "admin",
      "langPref": "fr",
      "groupId": 1,
      "groupName": "Admin",
      "groupColor": "#f59e0b",
      "createdAt": "2026-05-13T14:21:02",
      "isSelf": true,
      "canEdit": true,
      "canSetGroup": true,
      "canDelete": false
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25,
  "totalPages": 1,
  "groups": [{ "id": 1, "name": "Admin", "color": "#f59e0b" }],
  "assignableGroups": [{ "id": 1, "name": "Admin", "color": "#f59e0b" }],
  "isTrueSuperAdmin": true,
  "storeKcUserData": true
}
```
- `GET /api/v1/admin/users/{id}` — Enforces privilege hierarchy (`403` if target is admin or higher-privileged group and caller is not true Super Admin). Returns `{ item, kcDataLocked, showAdminCreds, isSelf, assignableGroups }`.
- `POST /api/v1/admin/users` (`isTrueSuperAdmin && can_create`) — Creates local admin account.
  - Body: `{ username, email, langPref?, groupId?, adminUsername, password, confirmPassword }`.
  - Validation: `adminUsername` 3..50 chars; `password` 8 chars min & <= 72 UTF-8 bytes & matches `confirmPassword`; valid email; `409` on duplicate username/email/adminUsername.
- `PUT /api/v1/admin/users/{id}` (`can_edit`) — Enforces privilege hierarchy, self-demotion protection (`isAdmin` cannot be removed from self), self-group protection (non-SA cannot change own group), and `kcDataLocked` (when `!STORE_KC_USER_DATA` and target has `kc_sub`, `username`/`email` are ignored).
  - Body: `{ username?, email?, langPref?, isAdmin?, groupId?, adminUsername?, password?, confirmPassword? }`.
- `PATCH /api/v1/admin/users/{id}/group` (`can_edit`) — Body `{ "groupId": 2 | null }`. Enforces hierarchy & non-self check for non-SA. Returns `{ "id", "groupId", "groupName", "groupColor" }`.
- `DELETE /api/v1/admin/users/{id}` (`can_delete`) — Refuses self-delete (`400`) and higher-privilege delete (`403`). Cleans up `plugin_cac_favorites` & `plugin_dcv_votes`. Returns `{ "ok": true }`.
- `POST /api/v1/admin/users/force-logout-all` (`isTrueSuperAdmin` ONLY) — Clears all `kc_refresh_token`/`local_remember_token`, sets `kc_force_logout_at = now()`, purges active sessions. Returns `{ "ok": true }`.

### 7.2 Groups (`section: "groups"`)
- `GET /api/v1/admin/groups` ->
```json
{
  "items": [
    {
      "id": 1,
      "name": "Admin",
      "slug": "admin",
      "color": "#f59e0b",
      "icon": "crown",
      "canAccessAdmin": true,
      "canCreate": true,
      "canEdit": true,
      "canPublish": true,
      "canDelete": true,
      "canReadonlyAll": false,
      "canPreview": true,
      "sectionCount": 36,
      "userCount": 2,
      "canManage": true
    }
  ],
  "isTrueSuperAdmin": true
}
```
- `GET /api/v1/admin/groups/schema` -> Returns the permission matrix metadata (core sections + feature-grouped sections + caller grantability):
```json
{
  "coreSections": [
    { "key": "dashboard", "label": "Dashboard", "grantable": true }
  ],
  "featureGroups": [
    {
      "featureId": "card-referential",
      "name": "Card referential",
      "icon": "layers",
      "active": true,
      "sections": [
        { "key": "cardref-cards", "labelEn": "Referential · Cards", "labelFr": "Référentiel · Cartes", "grantable": true }
      ]
    }
  ],
  "grantableCapabilities": {
    "canAccessAdmin": true,
    "canCreate": true,
    "canEdit": true,
    "canPublish": true,
    "canDelete": true,
    "canReadonlyAll": true,
    "canPreview": true
  }
}
```
- `GET /api/v1/admin/groups/{id}` -> Returns `{ item: { ...group, sections: string[] }, isOwnGroup }`. Enforces hierarchy check (`403`).
- `POST /api/v1/admin/groups` (`can_create`) / `PUT /api/v1/admin/groups/{id}` (`can_edit`):
  - Body: `{ name, color, icon, canAccessAdmin, canCreate, canEdit, canPublish, canDelete, canReadonlyAll, canPreview, sections: string[] }`.
  - Validation: `name` required (max 100); `color` matches `^#[0-9a-fA-F]{6}$`; when `!canAccessAdmin`, all other capabilities and `sections` are zeroed; strict anti-escalation hierarchy guard for non-Super-Admin (`403` `privilege_escalation`); transactional write of `{user_groups}` + `{group_permissions}`.
- `DELETE /api/v1/admin/groups/{id}` (`can_delete`) -> Hierarchy guard (`403`); returns `409` if `userCount > 0`.

### 7.3 Features (`section: "features"`)
- `GET /api/v1/admin/features` — Query: `q`, `status` (`""|"active"|"inactive"`).
  - Returns:
```json
{
  "activeCount": 10,
  "totalCount": 10,
  "items": [
    {
      "id": "cards",
      "name": "Altered Cards",
      "descriptionEn": "...",
      "descriptionFr": "...",
      "icon": "layers",
      "core": true,
      "active": true,
      "pages": [
        { "slug": "cards", "titleEn": "Cards", "titleFr": "Cartes", "adminOnly": false, "hidden": false }
      ],
      "apiCount": 4,
      "services": [
        { "id": "collection", "label": "Collection", "ok": true, "optional": true }
      ],
      "adminSections": [
        { "section": "altered-json", "labelEn": "Altered JSON", "labelFr": "Altered JSON", "icon": "code", "accessible": true }
      ]
    }
  ]
}
```
- `PUT /api/v1/admin/features/{featureId}` (`can_edit`) -> Body `{ "active": true | false }`. Returns `200 { "id", "active" }` (`404` if unknown feature).

---

## 8. Feature Admin

### 8.1 Cards — Altered JSON (`section: "altered-json"`)
- `GET /api/v1/admin/features/cards/json` — Query: `file` (default first available from allowlist `["altered.json", "keyword_codes.json"]`).
  - Returns `{ "availableFiles": ["altered.json", "keyword_codes.json"], "selectedFile": "altered.json", "content": "{...}", "sizeBytes": 12345, "modifiedAt": "2026-12-01 12:00:00", "featureActive": true }`.
- `PUT /api/v1/admin/features/cards/json` (`can_edit`):
  - Body: `{ "file": "altered.json", "content": "{...}" }`.
  - Validation: `file` in allowlist; `content` <= 2 MiB; valid JSON object at top level (not array/primitive); atomic temp-file + rename write under lock.
  - Returns `200 { "file", "sizeBytes", "modifiedAt" }`.

### 8.2 Cards — Uniques Frontier Format (`section: "uniques-format"`)
- `GET /api/v1/admin/features/cards/uniques-format` ->
```json
{
  "current": "frontier",
  "isDefault": true,
  "cardApiDrives": true,
  "deckApiMaintenanceConfigured": true,
  "manifestUrl": "https://altered-reunion-formats-prod.s3.fr-par.scw.cloud/manifest.json",
  "manifest": [
    { "id": "frontier", "name": "Frontier S1", "version": 1 }
  ],
  "inManifest": true,
  "featureActive": true
}
```
- `PUT /api/v1/admin/features/cards/uniques-format` (`can_edit`):
  - Rejected (`409`) when `cardApiDrives === true`.
  - Body: `{ "formatId": "frontier-s2" }` (`^[A-Za-z0-9_.-]{1,32}$`).
  - Saves `uniques_frontier_format` and notifies Deck API maintenance endpoint if configured.
  - Returns `200 { "formatId": "frontier-s2", "deckApi": { "ok": true, "season": "frontier-s2", "error": null } | null }`.

### 8.3 Events Settings (`section: "events-settings"`)
- `GET /api/v1/admin/features/events` ->
```json
{
  "featureActive": true,
  "apiKeyConfigured": true,
  "bga": {
    "count": 42,
    "exportedAt": "2026-12-19T22:00:00Z",
    "uploadedAt": "2026-12-19 22:05:00",
    "formatOptions": ["Swiss", "Elimination"],
    "deckOptions": ["Standard All Uniques", "Standard No Unique", "Singleton No Unique", "Sandbox"],
    "paceOptions": ["Turn-Based", "Real-Time"]
  },
  "frontierSeasons": [
    { "id": "a1b2c3d4e5f60708", "name": "Season 3", "startDate": "2026-09-01", "endDate": "2026-12-31", "color": "#2f6fed" }
  ],
  "frontierLogoUrl": "/uploads/events/frontier.png",
  "frontierLogoCustom": true,
  "eventBrands": [
    {
      "id": "brand1234",
      "name": "Monday Night TOPCUT",
      "matchName": "monday night topcut",
      "matchSeries": "",
      "source": "bga",
      "showEveryWeekday": true,
      "logoUrl": "/uploads/events/brand1234.png"
    }
  ]
}
```
- `PUT /api/v1/admin/features/events/api-key` (`can_edit`) -> Body `{ "apiKey"?: string, "clear"?: boolean }`. Returns `{ "apiKeyConfigured": boolean }`.
- `POST /api/v1/admin/features/events/api-key/test` (`can_edit`) -> Body `{ "apiKey"?: string }` (uses stored key if blank). Tests ATT `tournaments/upcoming?limit=1`. Returns `200 { "ok": true }` or `400/502 { "ok": false, "error": "..." }`.
- `POST /api/v1/admin/features/events/bga/upload` (`can_edit`) -> `multipart/form-data`: `file` (JSON, max 2 MB). Returns `200 { "count": 42, "exportedAt": "...", "uploadedAt": "..." }`.
- `GET /api/v1/admin/features/events/bga/download` -> Downloads current `bga-tournaments.json`.
- `POST /api/v1/admin/features/events/bga/tournaments` (`can_create`) -> Body:
```json
{
  "id": "566604",
  "name": "Weekly Altered",
  "series": "Official Altered Reunion",
  "startDate": "2026-12-25",
  "startTime": "20:00",
  "tournamentFormat": "Swiss",
  "deckFormat": "Standard All Uniques",
  "gameMode": "Normal - Custom Decks & Starter Decks",
  "gamePace": "Turn-Based",
  "allowUndo": "1",
  "playersMax": 64,
  "url": "https://boardgamearena.com/tournament?id=566604"
}
```
  - Returns `201 { "count": 43 }` (`409` on duplicate BGA id).
- `POST /api/v1/admin/features/events/frontier-seasons` (`can_create`) / `PUT /api/v1/admin/features/events/frontier-seasons/{id}` (`can_edit`) -> Body `{ name, startDate, endDate, color }`. Validates `startDate <= endDate` and `#RRGGBB`. Returns `201`/`200 { "season": { ... } }`.
- `DELETE /api/v1/admin/features/events/frontier-seasons/{id}` (`can_delete`) -> `{ "ok": true }`.
- `POST /api/v1/admin/features/events/frontier-logo` (`can_edit`) -> `multipart/form-data`: `file` (PNG/JPG/WebP/GIF). Returns `{ "frontierLogoUrl": "...", "frontierLogoCustom": true }`.
- `DELETE /api/v1/admin/features/events/frontier-logo` (`can_delete`) -> `{ "frontierLogoUrl": "...", "frontierLogoCustom": false }`.
- `POST /api/v1/admin/features/events/brands` (`can_create`) / `PUT /api/v1/admin/features/events/brands/{id}` (`can_edit`) -> `multipart/form-data`: `name`, `matchName`, `matchSeries`, `source` (`all|bga|physical`), `showEveryWeekday` (`0|1`), `file` (required on create, optional on edit). Returns `201`/`200 { "brand": { ... } }`.
- `DELETE /api/v1/admin/features/events/brands/{id}` (`can_delete`) -> `{ "ok": true }`.

### 8.4 Tournaments
- `GET /api/v1/admin/features/tournaments` (`section: "tournament-manage"`):
  - Query: `mode`, `minPlayers` (`0|25|50|100`), `page` (default 1), `pageSize` (default 20).
  - Returns `{ configured, featureActive, error?, modes: [{ key, label, color }], items: [{ tournamentId, tournamentName, totalGames, mode: { key, label, color }, lastGameAt }], totalCount, page, pageSize, totalPages }`.
- `GET /api/v1/admin/features/tournaments/{tournamentId}/ranking` (`section: "tournament-ranking"`):
  - Returns `{ tournamentId, tournamentName, featureActive, standings: [{ id, name, hero, faction, wins, losses, gamesPlayed, adminWinsAdjustment, adminLossesAdjustment, adminAdjustmentNote }] }`.
- `POST /api/v1/admin/features/tournaments/{tournamentId}/ranking/adjustments` (`section: "tournament-ranking"` + `can_edit`):
  - Body: `{ "bgaUserId": "12345", "winsAdjustment": 1, "lossesAdjustment": -1, "adjustmentNote": "Round 2 fix" }` (`adjustmentNote` required).
  - Returns `200 { "ok": true }` (or `502` on GameApi error).
- `GET /api/v1/admin/features/tournaments/settings` (`section: "tournament-settings"`):
  - Returns `{ "apiUrl": "https://...", "apiUrlManagedByConfig": false, "apiKeyConfigured": true, "apiKeyManagedByConfig": false, "featureActive": true }`.
- `PUT /api/v1/admin/features/tournaments/settings` (`section: "tournament-settings"` + `can_edit`):
  - Body: `{ "apiUrl"?: "https://...", "apiKey"?: "...", "clearApiKey"?: false }`.
  - Validation: `apiUrl` must be valid `https://` (or blank to clear) when not config-managed; rejects control chars in `apiKey`; clears stored DB `apiKey` if `apiUrl` changed and no new `apiKey` supplied.
  - Returns updated settings object.

### 8.5 Deck Contest Vote (`section: "deck-vote"`)
- `GET /api/v1/admin/features/deck-vote` ->
```json
{
  "featureActive": true,
  "state": "open",
  "opensAt": "2026-11-05T12:00",
  "closesAt": "2026-11-09T23:59",
  "voters": 148,
  "factions": [
    {
      "faction": "Axiom",
      "decks": [
        {
          "id": "axiom-della-1",
          "faction": "Axiom",
          "hero": "Della",
          "author": "Luiginico",
          "difficulty": "Complex",
          "archetype": "Aggro",
          "url": "https://...",
          "active": true,
          "placed": 120,
          "points": 450,
          "mean": 3.75,
          "frustrating": 8,
          "share": 0.342
        }
      ]
    }
  ]
}
```
- `PUT /api/v1/admin/features/deck-vote/window` (`can_edit`) -> Body `{ "opensAt": "YYYY-MM-DDTHH:MM" | "", "closesAt": "YYYY-MM-DDTHH:MM" | "" }` (Europe/Paris). Validates `opensAt <= closesAt`. Returns `{ "state", "opensAt", "closesAt" }`.
- `POST /api/v1/admin/features/deck-vote/decks/{id}/toggle` (`can_edit`) -> Toggles `active`. Returns `{ "id", "active" }`.
- `POST /api/v1/admin/features/deck-vote/refresh` (`can_edit`) -> Refreshes decklist cache from Decks API. Returns `{ "refreshed": 25, "total": 25 }`.

---

## 9. Card Referential Endpoints (Existing Contract — Preserved)

The 10 absorbed Card Referential routes (`/admin/cardref/{cards,effects,catalog,lore,rulings,history,releases,index,formats,banlists}`) continue using the existing `/api/card-referential/*` proxy contract untouched:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/card-referential/context` | Admin context, effective CardRef permissions, CardApi readiness |
| `GET/POST/PUT/PATCH/DELETE` | `/api/card-referential/cardapi?path=<upstreamPath>&...` | Authenticated proxy to CardApi (`/api/referentials`, `/api/families`, `/api/admin/*`, etc.) |
| `GET` | `/api/card-referential/source-art?reference=<ref>` | Proxy source artwork image for Card Forge crop preview |
| `POST` | `/api/card-referential/upload-images?reference=<ref>` | Multipart upload of card print artwork |
| `POST` | `/api/card-referential/upload-logo?reference=<setRef>` | Multipart upload of set logo |
| `POST` | `/api/card-referential/revert` | Atomic history change/batch revert (`dryRun` supported) |
