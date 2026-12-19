<?php
/**
 * Server-side proxy helpers for the card-referential Angular admin SPA.
 *
 * Pure routing/auth-rule functions stay free of curl/session globals so they can be unit-tested
 * directly in tests/ProxyTest.php.
 */

require_once __DIR__ . '/client.php';

/** Sections allowed to read history endpoints via proxy/revert. */
const CR_HISTORY_READ_SECTIONS = ['cardref-history', 'cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-releases', 'cardref-lore', 'cardref-rulings', 'cardref-formats', 'cardref-banlists'];

/** Canonical mapping between CardApi business domains and website admin section slugs. */
const CR_DOMAIN_TO_SECTION = [
    'cards'    => 'cardref-cards',
    'effects'  => 'cardref-effects',
    'catalog'  => 'cardref-catalog',
    'lore'     => 'cardref-lore',
    'rulings'  => 'cardref-rulings',
    'banlists' => 'cardref-banlists',
    'formats'  => 'cardref-formats',
];

/** Maximum accepted JSON request body size on proxied CardApi write endpoints (1 MiB). */
const CR_PROXY_MAX_WRITE_BODY_BYTES = 1048576;

/** Strict 8-byte PNG file signature. */
const CR_PNG_MAGIC = "\x89PNG\r\n\x1a\n";

/** Allowed upstream media types relayed by source-art.php. */
const CR_SOURCE_ART_ALLOWED_MIMES = ['image/png', 'image/jpeg', 'image/webp'];

/** Allowed upstream X-Source-Color-Space header values relayed by source-art.php. */
const CR_SOURCE_ART_ALLOWED_COLOR_SPACES = ['adobe-rgb', 'srgb'];

/** Allowed multipart file keys accepted by upload-images.php. */
const CR_UPLOAD_IMAGE_FILE_KEYS = [
    'sd_en', 'sd_fr', 'sd_es', 'sd_de', 'sd_it',
    'hd_en', 'hd_fr', 'hd_es', 'hd_de', 'hd_it',
    'asset', 'hero', 'source',
];

/**
 * Computes the actor's readable & editable CardApi business domains plus card publish capability.
 *
 * @param array<string, mixed>|null $group
 * @return array{readable: list<string>, editable: list<string>, canPublishCards: bool}
 */
function crProxyEvaluateActorCapabilities(?array $group, bool $isSuperAdmin): array
{
    $allDomains = array_keys(CR_DOMAIN_TO_SECTION);
    if ($isSuperAdmin) {
        return ['readable' => $allDomains, 'editable' => $allDomains, 'canPublishCards' => true];
    }
    if ($group === null || empty($group['can_access_admin'])) {
        return ['readable' => [], 'editable' => [], 'canPublishCards' => false];
    }
    $sections = (array) ($group['sections'] ?? []);
    $hasHistory = in_array('cardref-history', $sections, true);
    $hasReadonlyAll = !empty($group['can_readonly_all']);
    $canEdit = !empty($group['can_edit']);
    $canPublish = !empty($group['can_publish']);

    $readable = [];
    $editable = [];
    foreach (CR_DOMAIN_TO_SECTION as $domain => $section) {
        $hasSection = in_array($section, $sections, true);
        if ($hasSection || $hasHistory || $hasReadonlyAll) {
            $readable[] = $domain;
        }
        if ($canEdit && $hasSection) {
            $editable[] = $domain;
        }
    }
    return [
        'readable'        => $readable,
        'editable'        => $editable,
        'canPublishCards' => $canEdit && $canPublish && in_array('cardref-cards', $sections, true),
    ];
}

/**
 * Formats upstream capability headers for libcurl.
 * IMPORTANT: libcurl silently strips headers with an empty value after ':', which CardApi would interpret
 * as unrestricted. Always emit the non-empty sentinel 'none' when a domain list is empty.
 *
 * @param array{readable: list<string>, editable: list<string>, canPublishCards: bool} $caps
 * @return list<string>
 */
function crProxyFormatCapabilityHeaders(array $caps, bool $includeEditable = false): array
{
    $readable = $caps['readable'] !== [] ? implode(',', $caps['readable']) : 'none';
    $headers = ['X-Actor-Readable-Domains: ' . $readable];
    if ($includeEditable) {
        $editable = $caps['editable'] !== [] ? implode(',', $caps['editable']) : 'none';
        $headers[] = 'X-Actor-Editable-Domains: ' . $editable;
        $headers[] = 'X-Actor-Can-Publish-Cards: ' . ($caps['canPublishCards'] ? 'true' : 'false');
    }
    return $headers;
}

/**
 * Pure check of whether an admin group can edit at least one CardApi business domain.
 * Non-domain sections (cardref-history, cardref-releases, cardref-index) do NOT grant domain write rights.
 *
 * @param array<string, mixed>|null $group
 */
function crProxyGroupCanEditAnyDomain(?array $group, bool $isSuperAdmin): bool
{
    if ($isSuperAdmin) {
        return true;
    }
    if ($group === null || empty($group['can_access_admin']) || empty($group['can_edit'])) {
        return false;
    }
    foreach ((array) ($group['sections'] ?? []) as $sec) {
        if (is_string($sec) && in_array($sec, CR_DOMAIN_TO_SECTION, true)) {
            return true;
        }
    }
    return false;
}

/**
 * Reads actor capability headers from session (releases PHP session lock promptly if started here).
 *
 * @return list<string>
 */
function crProxyCapabilityHeaders(bool $includeEditable = false): array
{
    $startedHere = false;
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
        session_start();
        $startedHere = true;
    }
    $isSuper = adminSessionIsValid() && !saIsPreviewingGroup();
    $group = $isSuper ? null : adminGetUserGroup();
    if ($startedHere) {
        session_write_close();
    }
    $caps = crProxyEvaluateActorCapabilities($group, $isSuper);
    return crProxyFormatCapabilityHeaders($caps, $includeEditable);
}

/** Strict lowercase/uppercase RFC-style UUID pattern (8-4-4-4-12 hex). */
const CR_UUID_PATTERN = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/** Strict positive 64-bit decimal ID pattern (rejects 0 and overflow lengths). */
const CR_POSITIVE_ID_PATTERN = '[1-9]\\d{0,18}';

/**
 * Resolves the public community CDN base URL, falling back to the primary official CDN URL.
 */
function crCommunityCdnUrl(string $fallbackCdnUrl = ''): string
{
    foreach (['COMMUNITY_CDN_PUBLIC_URL', 'COMMUNITY_CDN_URL'] as $constName) {
        if (defined($constName) && (string) constant($constName) !== '') {
            return rtrim((string) constant($constName), '/');
        }
    }
    return $fallbackCdnUrl;
}

/**
 * Resolves a CardApi path + HTTP method into its authorization rule, or null when disallowed.
 *
 * @return array{section: string, write: bool, anyOfSections?: list<string>}|null
 */
function crProxyMatchRoute(string $method, string $path): ?array
{
    $method = strtoupper($method);
    if ($path === '' || $path[0] !== '/' || strpos($path, '..') !== false || strpos($path, "\0") !== false) {
        return null;
    }

    if ($method === 'GET') {
        $reads = [
            '#^/api/referentials$#'                                          => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-lore', 'cardref-rulings', 'cardref-history', 'cardref-releases', 'cardref-index', 'cardref-formats', 'cardref-banlists']],
            '#^/api/artists$#'                                               => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-history']],
            '#^/api/families$#'                                              => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-lore', 'cardref-rulings', 'cardref-history']],
            '#^/api/families/\d+$#'                                          => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-lore', 'cardref-rulings', 'cardref-history', 'cardref-releases']],
            '#^/api/families/\d+/uniques$#'                                  => ['section' => 'cardref-cards'],
            '#^/api/families/\d+/history$#'                                  => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history']],
            '#^/api/cards/[A-Za-z0-9_-]+$#'                                  => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history', 'cardref-releases']],
            '#^/api/sets/[A-Za-z0-9]+/prints$#'                              => ['section' => 'cardref-cards'],
            '#^/api/admin/sets/[A-Za-z0-9]+/next-number$#'                   => ['section' => 'cardref-cards'],
            '#^/api/admin/prints/stale$#'                                    => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-releases']],
            '#^/api/admin/effect-fragments$#'                                => ['section' => 'cardref-effects', 'anyOfSections' => ['cardref-cards', 'cardref-effects']],
            '#^/api/admin/effect-fragments/-?\d+/usage$#'                    => ['section' => 'cardref-effects', 'anyOfSections' => ['cardref-cards', 'cardref-effects']],
            '#^/api/admin/lore$#'                                            => ['section' => 'cardref-lore'],
            '#^/api/admin/lore/' . CR_UUID_PATTERN . '$#'                    => ['section' => 'cardref-lore'],
            '#^/api/admin/rulings$#'                                         => ['section' => 'cardref-rulings'],
            '#^/api/admin/rulings/scope-choices$#'                           => ['section' => 'cardref-rulings'],
            '#^/api/admin/rulings/' . CR_UUID_PATTERN . '$#'                 => ['section' => 'cardref-rulings'],
            '#^/api/formats$#'                                               => ['section' => 'cardref-formats', 'anyOfSections' => ['cardref-formats', 'cardref-banlists']],
            '#^/api/admin/allowlists$#'                                      => ['section' => 'cardref-formats'],
            '#^/api/admin/deckfmt/plan$#'                                    => ['section' => 'cardref-formats'],
            '#^/api/admin/formats/publication$#'                             => ['section' => 'cardref-formats', 'anyOfSections' => ['cardref-formats', 'cardref-banlists']],
            '#^/api/admin/deckfmt/publication$#'                             => ['section' => 'cardref-formats'],
            '#^/api/admin/formats/banlist-entries$#'                         => ['section' => 'cardref-banlists'],
            '#^/api/admin/history$#'                                         => ['section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
            '#^/api/admin/history/schema$#'                                  => ['section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
            '#^/api/admin/history/changes/' . CR_POSITIVE_ID_PATTERN . '$#'  => ['section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
            '#^/api/admin/history/batches/' . CR_UUID_PATTERN . '$#'         => ['section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
            '#^/api/admin/releases$#'                                        => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history', 'cardref-releases', 'cardref-index']],
            '#^/api/admin/releases/\d+$#'                                    => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history', 'cardref-releases']],
            '#^/api/admin/search-index$#'                                    => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-index', 'cardref-releases']],
            '#^/api/admin/search-index/\d+$#'                                => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-index']],
        ];
        foreach ($reads as $pattern => $rule) {
            if (preg_match($pattern, $path) === 1) {
                return ['write' => false] + $rule;
            }
        }
        return null;
    }

    $writes = [
        ['POST',   '#^/api/admin/families$#',                                                   'cardref-cards'],
        ['PATCH',  '#^/api/admin/families/\d+$#',                                               'cardref-cards'],
        ['POST',   '#^/api/admin/families/\d+/variants$#',                                      'cardref-cards'],
        ['PUT',    '#^/api/admin/families/\d+/variants/[A-Za-z0-9]+$#',                         'cardref-cards'],
        ['POST',   '#^/api/admin/prints$#',                                                     'cardref-cards'],
        ['PATCH',  '#^/api/admin/prints/[A-Za-z0-9_-]+$#',                                      'cardref-cards'],
        ['PATCH',  '#^/api/admin/effect-fragments/-?\d+$#',                                     'cardref-effects'],
        ['POST',   '#^/api/admin/organizations$#',                                              'cardref-catalog'],
        ['PATCH',  '#^/api/admin/organizations/[A-Za-z0-9_]+$#',                                'cardref-catalog'],
        ['POST',   '#^/api/admin/sets$#',                                                       'cardref-catalog'],
        ['PATCH',  '#^/api/admin/sets/[A-Za-z0-9]+$#',                                          'cardref-catalog'],
        ['POST',   '#^/api/admin/artists$#',                                                    'cardref-catalog'],
        ['PATCH',  '#^/api/admin/artists/\d+$#',                                                'cardref-catalog'],
        ['POST',   '#^/api/admin/lore$#',                                                       'cardref-lore'],
        ['PUT',    '#^/api/admin/lore/' . CR_UUID_PATTERN . '$#',                               'cardref-lore'],
        ['DELETE', '#^/api/admin/lore/' . CR_UUID_PATTERN . '$#',                               'cardref-lore'],
        ['POST',   '#^/api/admin/rulings$#',                                                    'cardref-rulings'],
        ['PUT',    '#^/api/admin/rulings/' . CR_UUID_PATTERN . '$#',                            'cardref-rulings'],
        ['DELETE', '#^/api/admin/rulings/' . CR_UUID_PATTERN . '$#',                            'cardref-rulings'],
        ['POST',   '#^/api/admin/formats/publish$#',                                            'cardref-formats'],
        ['POST',   '#^/api/admin/deckfmt/publish$#',                                            'cardref-formats'],
        ['POST',   '#^/api/admin/formats/[A-Za-z0-9_-]{1,40}/seasons/[A-Za-z0-9_-]{1,40}/activate$#', 'cardref-formats'],
        ['POST',   '#^/api/admin/banlist-groups/[A-Za-z0-9_-]{1,40}/banlist$#',                 'cardref-banlists'],
        ['POST',   '#^/api/admin/formats/[A-Za-z0-9_-]{1,40}/banlist$#',                        'cardref-banlists'],
        ['POST',   '#^/api/admin/releases$#',                                                   'cardref-releases'],
        ['POST',   '#^/api/admin/search-index$#',                                               'cardref-index'],
    ];
    foreach ($writes as [$m, $pattern, $section]) {
        if ($method === $m && preg_match($pattern, $path) === 1) {
            return ['section' => $section, 'write' => true];
        }
    }
    return null;
}

/**
 * Recursively checks whether a decoded JSON write payload (array or stdClass object) tries to set
 * isPublic = true at any nesting depth using case-insensitive key matching (requires adminCanPublish()).
 *
 * @param array<mixed>|object $payload
 */
function crProxyRequestsPublish(array|object $payload): bool
{
    foreach ($payload as $k => $v) {
        if (strtolower((string) $k) === 'ispublic' && $v === true) {
            return true;
        }
        if ((is_array($v) || is_object($v)) && crProxyRequestsPublish($v)) {
            return true;
        }
    }
    return false;
}

/**
 * Recursively checks whether a decoded JSON write payload carries a non-null isPublic key (true OR false)
 * at any nesting depth using case-insensitive key matching. Used to gate publication status changes in
 * BOTH directions (publish and unpublish) on routes listed in CR_PUBLISH_FLAG_GUARDED_ROUTES.
 *
 * @param array<mixed>|object $payload
 */
function crProxyTouchesPublicFlag(array|object $payload): bool
{
    foreach ($payload as $k => $v) {
        if (strtolower((string) $k) === 'ispublic' && $v !== null) {
            return true;
        }
        if ((is_array($v) || is_object($v)) && crProxyTouchesPublicFlag($v)) {
            return true;
        }
    }
    return false;
}

/**
 * Write routes on which ANY isPublic value (true OR false) requires publish permission: unpublishing an
 * existing print immediately removes it from the public site & search, so it is as sensitive as publishing.
 * Creation routes (POST) keep allowing `isPublic: false` (a new draft) for editors without can_publish.
 *
 * @var list<array{0: string, 1: string}>
 */
const CR_PUBLISH_FLAG_GUARDED_ROUTES = [
    ['PATCH', '#^/api/admin/prints/[A-Za-z0-9_-]+$#'],
];

/**
 * Pure decision: does this proxied write need publish permission?
 * - any route: a payload setting isPublic = true (publishing / creating a public print);
 * - guarded routes (PATCH /api/admin/prints/*): any non-null isPublic (publish OR unpublish).
 */
function crProxyWriteRequiresPublish(string $method, string $path, bool $requestsPublish, bool $touchesPublicFlag): bool
{
    if ($requestsPublish) {
        return true;
    }
    if (!$touchesPublicFlag) {
        return false;
    }
    $method = strtoupper($method);
    foreach (CR_PUBLISH_FLAG_GUARDED_ROUTES as [$m, $pattern]) {
        if ($method === $m && preg_match($pattern, $path) === 1) {
            return true;
        }
    }
    return false;
}

/**
 * Single shared authorization evaluator for proxied CardApi writes (used by api/cardapi.php and
 * tests/ProxyTest.php, so the tested gate IS the production gate). Pure: no session/curl globals.
 *
 * Checks section edit permission, validates + re-encodes the JSON body, then requires publish permission
 * when crProxyWriteRequiresPublish() says so.
 *
 * @param array<string, mixed>|null $group
 * @param array{section: string, write: bool} $rule Result of crProxyMatchRoute($method, $path).
 * @return array{ok: true, json: string, requiresPublish: bool}|array{ok: false, status: int, error: string, detail: string}
 */
function crProxyAuthorizeWrite(?array $group, bool $isSuperAdmin, string $method, string $path, array $rule, string $rawInput): array
{
    $section = (string) ($rule['section'] ?? '');
    if (!$isSuperAdmin && !crProxyEvaluateWritePerm($group, $section, false)) {
        return [
            'ok'     => false,
            'status' => 403,
            'error'  => 'forbidden',
            'detail' => 'You do not have permission to edit this section.',
        ];
    }
    if ($rawInput === '') {
        return ['ok' => true, 'json' => '', 'requiresPublish' => false];
    }
    $parsed = crProxyParseAndReencodeWriteJson($rawInput);
    if (!$parsed['ok']) {
        return $parsed;
    }
    $requiresPublish = crProxyWriteRequiresPublish($method, $path, $parsed['requestsPublish'], $parsed['touchesPublicFlag']);
    if ($requiresPublish && !$isSuperAdmin && !crProxyEvaluateWritePerm($group, $section, true)) {
        return [
            'ok'     => false,
            'status' => 403,
            'error'  => 'publish_forbidden',
            'detail' => $parsed['requestsPublish']
                ? 'Publishing (isPublic = true) requires publish permission.'
                : 'Changing publication status (isPublic) requires publish permission.',
        ];
    }
    return ['ok' => true, 'json' => $parsed['json'], 'requiresPublish' => $requiresPublish];
}

/**
 * Validates size & JSON syntax of a proxied write body, inspects it for isPublic (=true, or any value)
 * in a single decode pass, and re-encodes it from the decoded AST to eliminate duplicate-key parser
 * differentials while preserving empty JSON objects `{}` vs arrays `[]` and float zero fractions.
 *
 * @return array{ok: true, json: string, requestsPublish: bool, touchesPublicFlag: bool}|array{ok: false, status: int, error: string, detail: string}
 */
function crProxyParseAndReencodeWriteJson(string $rawBody, int $maxBytes = CR_PROXY_MAX_WRITE_BODY_BYTES): array
{
    if (strlen($rawBody) > $maxBytes) {
        return [
            'ok'     => false,
            'status' => 413,
            'error'  => 'payload_too_large',
            'detail' => 'Request body exceeds the maximum allowed size.',
        ];
    }
    $decodedObj = json_decode($rawBody, false, 64);
    if (json_last_error() !== JSON_ERROR_NONE || (!is_object($decodedObj) && !is_array($decodedObj))) {
        return [
            'ok'     => false,
            'status' => 400,
            'error'  => 'invalid_json',
            'detail' => 'Expected a valid JSON object or array body.',
        ];
    }
    $reencoded = json_encode($decodedObj, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    if ($reencoded === false) {
        return [
            'ok'     => false,
            'status' => 400,
            'error'  => 'invalid_json',
            'detail' => 'Unable to encode JSON payload.',
        ];
    }
    return [
        'ok'              => true,
        'json'            => $reencoded,
        'requestsPublish'   => crProxyRequestsPublish($decodedObj),
        'touchesPublicFlag' => crProxyTouchesPublicFlag($decodedObj),
    ];
}

/**
 * Classifies and validates a set logo upload (SVG or PNG).
 * Never trusts filename extensions alone for PNG (requires 8-byte PNG magic + finfo image/png);
 * scans the full payload (case-insensitive) for '<svg' before running validateSvgUpload().
 *
 * @return array{ok: true, mime: 'image/svg+xml'|'image/png'}|array{ok: false, error: string, detail: string}
 */
function crProxyValidateLogoUpload(string $content, string $finfoMime, string $filename = '', ?callable $svgValidator = null): array
{
    if ($content === '') {
        return ['ok' => false, 'error' => 'upload_error', 'detail' => 'Logo file is empty.'];
    }
    $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    $normalizedMime = strtolower(trim(explode(';', $finfoMime, 2)[0]));
    $isStrictPng = str_starts_with($content, CR_PNG_MAGIC) && $normalizedMime === 'image/png';
    $hasSvgTag = stripos($content, '<svg') !== false;

    if ($ext === 'svg' || $normalizedMime === 'image/svg+xml' || (!$isStrictPng && $hasSvgTag)) {
        $validator = $svgValidator ?? (function_exists('validateSvgUpload') ? 'validateSvgUpload' : null);
        if ($validator === null || !$validator($content)) {
            return ['ok' => false, 'error' => 'unsafe_svg', 'detail' => 'SVG contains disallowed elements or attributes.'];
        }
        return ['ok' => true, 'mime' => 'image/svg+xml'];
    }
    if ($isStrictPng) {
        return ['ok' => true, 'mime' => 'image/png'];
    }
    return ['ok' => false, 'error' => 'unsupported_format', 'detail' => 'Only SVG or PNG set logos are supported.'];
}

/**
 * Validates and normalizes an upstream source-art Content-Type header against the image allowlist.
 */
function crProxyNormalizeSourceArtMime(string $headerValue): ?string
{
    $mime = strtolower(trim(explode(';', $headerValue, 2)[0]));
    return in_array($mime, CR_SOURCE_ART_ALLOWED_MIMES, true) ? $mime : null;
}

/**
 * Validates and normalizes an upstream X-Source-Color-Space header against the allowlist.
 */
function crProxyNormalizeSourceColorSpace(string $headerValue): ?string
{
    $space = strtolower(trim($headerValue));
    return in_array($space, CR_SOURCE_ART_ALLOWED_COLOR_SPACES, true) ? $space : null;
}

/**
 * Validates RBAC and multipart structure for upload-images.php without touching globals.
 * Enforces cardref-cards edit permission for raw `source` uploads and non-empty `artConfig`,
 * and rejects array upload fields (e.g. `sd_en[]`) cleanly with HTTP 422 and no PHP warnings.
 *
 * @param array<string, mixed> $post
 * @param array<string, mixed> $files
 * @return array{ok: true, fields: array<string, mixed>}|array{ok: false, status: int, error: string, detail: string}
 */
function crProxyPrepareImageUploadFields(
    bool $canEditCards,
    array $post,
    array $files,
    ?callable $fileBuilder = null
): array {
    if (!empty($files['source']) && is_array($files['source'])) {
        $sourceErr = $files['source']['error'] ?? UPLOAD_ERR_NO_FILE;
        if ((!is_int($sourceErr) || $sourceErr !== UPLOAD_ERR_NO_FILE) && !$canEditCards) {
            return [
                'ok'     => false,
                'status' => 403,
                'error'  => 'forbidden',
                'detail' => 'Uploading raw source artwork requires cardref-cards edit permission.',
            ];
        }
    }

    if (array_key_exists('artConfig', $post) && $post['artConfig'] !== null) {
        $artConfigRaw = $post['artConfig'];
        $hasArtConfig = is_array($artConfigRaw) || (is_string($artConfigRaw) && trim($artConfigRaw) !== '') || (!is_string($artConfigRaw) && trim((string) $artConfigRaw) !== '');
        if ($hasArtConfig && !$canEditCards) {
            return [
                'ok'     => false,
                'status' => 403,
                'error'  => 'forbidden',
                'detail' => 'Updating artConfig requires cardref-cards edit permission.',
            ];
        }
    }

    $postFields = [];
    if (isset($post['artConfig']) && !is_array($post['artConfig'])) {
        $artConfigStr = trim((string) $post['artConfig']);
        if ($artConfigStr !== '') {
            $postFields['artConfig'] = $artConfigStr;
        }
    }
    if (isset($post['reason']) && !is_array($post['reason'])) {
        $postFields['reason'] = (string) $post['reason'];
    }

    $buildFile = $fileBuilder ?? static function (array $file): CURLFile {
        $mime = mime_content_type($file['tmp_name']) ?: ($file['type'] ?: 'application/octet-stream');
        return new CURLFile($file['tmp_name'], $mime, basename((string) $file['name']));
    };

    foreach (CR_UPLOAD_IMAGE_FILE_KEYS as $key) {
        if (empty($files[$key]) || !is_array($files[$key])) {
            continue;
        }
        $file = $files[$key];
        $fileError = $file['error'] ?? UPLOAD_ERR_NO_FILE;
        if (!is_int($fileError)) {
            return [
                'ok'     => false,
                'status' => 422,
                'error'  => 'upload_error',
                'detail' => "Invalid upload structure for {$key}.",
            ];
        }
        if ($fileError === UPLOAD_ERR_NO_FILE) {
            continue;
        }
        if ($fileError !== UPLOAD_ERR_OK) {
            return [
                'ok'     => false,
                'status' => 422,
                'error'  => 'upload_error',
                'detail' => "Upload failed for {$key} (code {$fileError}).",
            ];
        }
        if (!is_string($file['tmp_name'] ?? null) || $file['tmp_name'] === '' || !is_string($file['name'] ?? null)) {
            return [
                'ok'     => false,
                'status' => 422,
                'error'  => 'upload_error',
                'detail' => "Invalid upload payload for {$key}.",
            ];
        }
        $postFields[$key] = $buildFile($file);
    }

    if ($postFields === []) {
        return [
            'ok'     => false,
            'status' => 422,
            'error'  => 'empty_upload',
            'detail' => 'No files or artConfig supplied.',
        ];
    }

    return ['ok' => true, 'fields' => $postFields];
}

/**
 * Pure permission evaluator for proxy write operations, mirroring includes/functions.php's
 * adminCanEdit()/adminCanPublish() (RAA-033 fail-closed on empty/unowned section) without
 * relying on global adminCurrentSection() state (which is empty on /api/ requests).
 *
 * @param array<string, mixed>|null $group
 */
function crProxyEvaluateWritePerm(?array $group, string $section, bool $publish = false): bool
{
    if ($group === null || empty($group['can_access_admin']) || empty($group['can_edit'])) {
        return false;
    }
    if ($section === '' || !in_array($section, (array) ($group['sections'] ?? []), true)) {
        return false;
    }
    return $publish ? !empty($group['can_publish']) : true;
}

/**
 * Checks whether the current admin session has edit or publish permission on $section.
 */
function crProxyHasWritePerm(string $section, bool $publish = false): bool
{
    $actor = crProxyCurrentActor();
    return $actor['isSuper'] || crProxyEvaluateWritePerm($actor['group'], $section, $publish);
}

/**
 * Reads the current admin actor (super-admin flag + effective group) from the session.
 *
 * @return array{group: array<string, mixed>|null, isSuper: bool}
 */
function crProxyCurrentActor(): array
{
    if (session_status() === PHP_SESSION_NONE) session_start();
    $isSuper = adminSessionIsValid() && !saIsPreviewingGroup();
    return ['group' => $isSuper ? null : adminGetUserGroup(), 'isSuper' => $isSuper];
}

/**
 * Validates and normalizes a revert request payload.
 *
 * @param array<string, mixed> $body
 * @return array{ok: true, path: string, dryRun: bool, reason: ?string, expectedMode: ?string}|array{ok: false, error: string, detail: string}
 */
function crProxyValidateRevertPayload(array $body): array
{
    $kind       = isset($body['kind']) && is_string($body['kind']) ? $body['kind'] : '';
    $idRaw      = $body['id'] ?? '';
    $id         = is_string($idRaw) || is_int($idRaw) ? trim((string) $idRaw) : '';
    $dryRun     = ($body['dryRun'] ?? false) === true;

    $expectedMode = null;
    if (array_key_exists('expectedMode', $body) && $body['expectedMode'] !== null) {
        if (!is_string($body['expectedMode'])) {
            return ['ok' => false, 'error' => 'invalid_mode', 'detail' => 'Expected expectedMode to be a string or null.'];
        }
        $m = trim($body['expectedMode']);
        if ($m !== '') {
            if ($m !== 'discard_draft' && $m !== 'create_revert_draft') {
                return ['ok' => false, 'error' => 'invalid_mode', 'detail' => 'Expected expectedMode to be discard_draft or create_revert_draft.'];
            }
            $expectedMode = $m;
        }
    }

    $reason = null;
    if (array_key_exists('reason', $body) && $body['reason'] !== null) {
        if (!is_string($body['reason'])) {
            return ['ok' => false, 'error' => 'invalid_reason', 'detail' => 'Expected reason to be a string or null.'];
        }
        $trimmed = trim($body['reason']);
        if ($trimmed !== '') {
            if (mb_strlen($trimmed, 'UTF-8') > 500) {
                return ['ok' => false, 'error' => 'invalid_reason', 'detail' => 'Reason must not exceed 500 characters.'];
            }
            $reason = $trimmed;
        }
    }

    if ($kind === 'change' && preg_match('#^' . CR_POSITIVE_ID_PATTERN . '$#', $id) === 1) {
        $targetPath = '/api/admin/history/changes/' . $id . '/revert';
    } elseif ($kind === 'batch' && preg_match('#^' . CR_UUID_PATTERN . '$#', $id) === 1) {
        $targetPath = '/api/admin/history/batches/' . $id . '/revert';
    } else {
        return ['ok' => false, 'error' => 'invalid_target', 'detail' => 'Expected kind=change with positive numeric id or kind=batch with UUID id.'];
    }

    return ['ok' => true, 'path' => $targetPath, 'dryRun' => $dryRun, 'reason' => $reason, 'expectedMode' => $expectedMode];
}

/**
 * Checks whether the current admin session can edit at least one CardApi business domain.
 */
function crProxyCanEditAnyCardrefSection(): bool
{
    $startedHere = false;
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
        session_start();
        $startedHere = true;
    }
    $isSuper = adminSessionIsValid() && !saIsPreviewingGroup();
    $group = $isSuper ? null : adminGetUserGroup();
    if ($startedHere) {
        session_write_close();
    }
    return crProxyGroupCanEditAnyDomain($group, $isSuper);
}

/**
 * Strips any header line containing CR/LF/NUL characters before passing to libcurl.
 *
 * @param list<string> $headers
 * @return list<string>
 */
function crProxySanitizeExtraHeaders(array $headers): array
{
    $clean = [];
    foreach ($headers as $h) {
        if (is_string($h) && $h !== '' && preg_match('/[\r\n\0]/', $h) !== 1) {
            $clean[] = $h;
        }
    }
    return $clean;
}

/**
 * Executes a JSON HTTP request to CardApi and returns status + raw/decoded payload without exiting.
 * Uses crReadActorHeadersFromSession() so PHP's session lock is released BEFORE curl_exec().
 *
 * @param list<string> $extraHeaders
 * @return array{status: int, raw: string, data: array<string, mixed>|null, error: string}
 */
function crProxyCallJson(string $method, string $path, array $query = [], ?string $rawBody = null, array $extraHeaders = []): array
{
    crProxyRequireConfigured();
    $headers = array_merge(
        ['Accept: application/json', 'X-Api-Key: ' . (string) CARDAPI_ADMIN_KEY],
        crReadActorHeadersFromSession(),
        crProxySanitizeExtraHeaders($extraHeaders)
    );
    $ch = curl_init();
    $options = [
        CURLOPT_URL            => crUrl($path, $query),
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT        => 30,
    ];
    if ($rawBody !== null && $rawBody !== '') {
        $headers[] = 'Content-Type: application/json';
        $options[CURLOPT_POSTFIELDS] = $rawBody;
    }
    $options[CURLOPT_HTTPHEADER] = $headers;
    curl_setopt_array($ch, $options);

    $response = curl_exec($ch);
    $status   = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr  = curl_error($ch);
    unset($ch);

    $raw = is_string($response) ? $response : '';
    $decoded = $raw !== '' ? json_decode($raw, true) : null;
    return [
        'status' => $status,
        'raw'    => $raw,
        'data'   => is_array($decoded) ? $decoded : null,
        'error'  => $curlErr,
    ];
}

function crProxySendJsonHeaders(): void
{
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=UTF-8');
        header('Cache-Control: private, no-store');
    }
}

function crProxyJsonError(int $status, string $error, ?string $detail = null): never
{
    crProxySendJsonHeaders();
    http_response_code($status);
    $body = ['error' => $error];
    if ($detail !== null && $detail !== '') {
        $body['detail'] = $detail;
    }
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function crProxyRequireAdminSession(): void
{
    $allowed = function_exists('canViewAdminPanelEffective') ? canViewAdminPanelEffective() : canViewAdminPanel();
    if (!$allowed) {
        $loggedIn = function_exists('kcIsLoggedIn') && kcIsLoggedIn();
        crProxyJsonError($loggedIn ? 403 : 401, $loggedIn ? 'forbidden' : 'unauthenticated');
    }
}

function crProxyRequireSection(string $section): void
{
    if (!adminHasSection($section)) {
        crProxyJsonError(403, 'forbidden', 'Missing permission for section ' . $section);
    }
}

function crProxyRequireAnySection(array $sections): void
{
    foreach ($sections as $s) {
        if (adminHasSection($s)) return;
    }
    crProxyJsonError(403, 'forbidden', 'Missing section permission');
}

function crProxyRequireConfigured(): void
{
    if (!crConfigured()) {
        crProxyJsonError(503, 'cardapi_not_configured', 'CARDAPI_URL and CARDAPI_ADMIN_KEY are not configured.');
    }
}

/**
 * Forwards a raw JSON or empty-body HTTP request to CardApi and relays its status + JSON body.
 *
 * @param list<string> $extraHeaders
 */
function crProxyForwardJson(string $method, string $path, array $query = [], ?string $rawBody = null, array $extraHeaders = []): never
{
    $res = crProxyCallJson($method, $path, $query, $rawBody, $extraHeaders);
    if ($res['status'] === 0) {
        crProxyJsonError(502, 'cardapi_unreachable', $res['error'] !== '' ? $res['error'] : 'Unable to reach CardApi.');
    }
    if ($res['status'] === 204 || $res['raw'] === '') {
        crProxySendJsonHeaders();
        http_response_code($res['status']);
        exit;
    }
    crProxySendJsonHeaders();
    http_response_code($res['status']);
    echo $res['raw'];
    exit;
}

/**
 * Forwards a multipart/form-data POST request with uploaded files and scalar fields to CardApi.
 * Releases PHP's session lock before the upload starts.
 *
 * @param array<string, CURLFile|string> $postFields
 * @param list<string> $extraHeaders
 */
function crProxyForwardMultipart(string $path, array $postFields, array $extraHeaders = []): never
{
    crProxyRequireConfigured();
    $headers = array_merge(
        ['Accept: application/json', 'X-Api-Key: ' . (string) CARDAPI_ADMIN_KEY],
        crReadActorHeadersFromSession(),
        crProxySanitizeExtraHeaders($extraHeaders)
    );
    $ch = curl_init();
    curl_setopt_array($ch, [
        CURLOPT_URL            => crUrl($path),
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $postFields,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT        => 60,
    ]);

    $response = curl_exec($ch);
    $status   = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr  = curl_error($ch);
    unset($ch);

    if ($status === 0) {
        crProxyJsonError(502, 'cardapi_unreachable', $curlErr !== '' ? $curlErr : 'Unable to reach CardApi.');
    }
    crProxySendJsonHeaders();
    http_response_code($status);
    if ($response !== '' && $response !== false) {
        echo $response;
    }
    exit;
}
