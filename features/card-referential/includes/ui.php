<?php
// Shared helpers of the card referential admin pages: URLs, texts, formatting, change diffs, small UI pieces.
// The pure ones (no session, no HTTP) are covered by tests/UiTest.php.

const CR_FEATURE = 'card-referential';
const CR_LOCALES = ['en_US', 'fr_FR', 'es_ES', 'de_DE', 'it_IT'];
const CR_CARDSDATA_REPO_DEFAULT = 'https://github.com/Altered-Re-Union/CardsData';

function crAdminUrl(string $section, array $params = []): string {
    $params = array_filter($params, static fn($v) => $v !== null && $v !== '' && $v !== false);
    return BASE_URL . '/admin/feature?' . http_build_query(['section' => $section] + $params);
}

function crLang(): string {
    return function_exists('getUiLang') && getUiLang() === 'fr' ? 'fr' : 'en';
}

/** Translated text of the admin pages (includes/texts.php), sprintf-style arguments. */
function crT(string $key, mixed ...$args): string {
    static $texts = null;
    $texts ??= require __DIR__ . '/texts.php';
    $text = $texts[crLang()][$key] ?? $texts['en'][$key] ?? $key;
    return $args ? vsprintf($text, $args) : $text;
}

/** A localized CardApi text ({"en_US": …, "fr_FR": …}) in the UI language, else English, else any. */
function crLoc(mixed $dict, ?string $lang = null): string {
    if (!is_array($dict) || $dict === []) return '';
    $locale = ($lang ?? crLang()) === 'fr' ? 'fr_FR' : 'en_US';
    return (string) ($dict[$locale] ?? $dict['en_US'] ?? reset($dict));
}

/** Name of a referential entry (faction, set, rarity…) from /api/referentials, else its reference. */
function crRefName(array $entries, ?string $reference): string {
    if ($reference === null || $reference === '') return '';
    foreach ($entries as $e) {
        if (($e['reference'] ?? null) === $reference) {
            $name = crLoc($e['name'] ?? null);
            return $name !== '' ? $name : $reference;
        }
    }
    return $reference;
}

function crDate(?string $iso): string {
    if ($iso === null || $iso === '') return '';
    try {
        $d = new DateTimeImmutable($iso);
    } catch (Exception) {
        return $iso;
    }
    return $d->setTimezone(new DateTimeZone(date_default_timezone_get()))->format('d/m/Y H:i');
}

/** "1 min 05 s" between two ISO dates ('' when either is missing). */
function crDuration(?string $from, ?string $to): string {
    if (!$from || !$to) return '';
    try {
        $seconds = max(0, (new DateTimeImmutable($to))->getTimestamp() - (new DateTimeImmutable($from))->getTimestamp());
    } catch (Exception) {
        return '';
    }
    return $seconds >= 60 ? sprintf('%d min %02d s', intdiv($seconds, 60), $seconds % 60) : $seconds . ' s';
}

function crBytes(?int $bytes): string {
    if ($bytes === null) return '';
    $units = ['B', 'KB', 'MB', 'GB'];
    $i = 0;
    $value = (float) $bytes;
    while ($value >= 1024 && $i < count($units) - 1) { $value /= 1024; $i++; }
    return ($i === 0 ? (string) $bytes : number_format($value, 1, '.', ' ')) . ' ' . $units[$i];
}

/** JSON value flattened to dotted paths ("name.fr_FR", "0.triggerId") => scalar shown as text. */
function crFlatten(mixed $value, string $prefix = ''): array {
    if (!is_array($value)) {
        return [$prefix => match (true) {
            $value === null  => 'null',
            is_bool($value)  => $value ? 'true' : 'false',
            default          => (string) $value,
        }];
    }
    if ($value === []) return $prefix === '' ? [] : [$prefix => '[]'];
    $out = [];
    foreach ($value as $k => $v) {
        $out += crFlatten($v, $prefix === '' ? (string) $k : $prefix . '.' . $k);
    }
    return $out;
}

/**
 * What a change did: the fields that differ between its before and after JSON snapshots, as
 * [path, before|null, after|null] rows (a create has no before, a delete no after).
 */
function crDiff(?string $beforeJson, ?string $afterJson): array {
    $before = $beforeJson !== null ? crFlatten(json_decode($beforeJson, true)) : [];
    $after  = $afterJson !== null ? crFlatten(json_decode($afterJson, true)) : [];
    $rows = [];
    foreach (array_unique(array_merge(array_keys($before), array_keys($after))) as $path) {
        $b = $before[$path] ?? null;
        $a = $after[$path] ?? null;
        if ($b === $a || ($b === null && $a === 'null') || ($a === null && $b === 'null')) continue; // empty field created or deleted
        $rows[] = [(string) $path, $b, $a];
    }
    return $rows;
}

/** Where an admin edits a changed entity: [section, params], or null (other screens, later lots). */
function crChangeTarget(string $entityType, string $entityKey): ?array {
    return match ($entityType) {
        'cardFamily'                          => ['cardref-cards', ['family' => $entityKey]],
        'print', 'uniquePrint', 'printEffects' => ['cardref-cards', ['print' => $entityKey]],
        'loreStory'                           => ['cardref-lore', ['id' => $entityKey]],
        'ruling'                              => ['cardref-rulings', ['id' => $entityKey]],
        'banlist'                             => ['cardref-banlists', ['list' => $entityKey]],
        'organization', 'set', 'artist'       => ['cardref-catalog', []],
        default                               => null,
    };
}

/** Badge of a job status (release, index build). */
function crStatusBadge(string $status): string {
    $tone = match ($status) {
        'Published'                         => 'green',
        'Failed'                            => 'red',
        'Queued', 'Publishing', 'Building'  => 'orange',
        default                             => '',
    };
    $label = crT('status_' . strtolower($status));
    $icon  = in_array($status, ['Queued', 'Publishing', 'Building'], true) ? ac_icon('loader-circle', 'ac-icon--14 ac-icon--spin') . ' ' : '';
    return '<span class="ac-badge' . ($tone !== '' ? ' ac-badge--' . $tone : '') . '">' . $icon . h($label) . '</span>';
}

function crNotice(string $tone, string $text, ?string $title = null, string $icon = 'info'): string {
    return '<div class="ac-notice' . ($tone !== '' ? ' ac-notice--' . $tone : '') . '" role="status">' . ac_icon($icon)
        . '<div>' . ($title !== null ? '<p class="ac-notice__title">' . h($title) . '</p>' : '') . '<p>' . h($text) . '</p></div></div>';
}

function crPagination(int $total, int $page, int $pageSize, callable $url): string {
    $pages = max(1, (int) ceil($total / max(1, $pageSize)));
    if ($pages <= 1) return '';
    $items = [];
    if ($page > 1) $items[] = '<li><a href="' . h($url($page - 1)) . '" aria-label="' . h(crT('previous')) . '">' . ac_icon('chevron-left') . '</a></li>';
    $shown = array_unique(array_filter([1, $page - 2, $page - 1, $page, $page + 1, $page + 2, $pages], static fn($p) => $p >= 1 && $p <= $pages));
    sort($shown);
    $prev = 0;
    foreach ($shown as $p) {
        if ($p > $prev + 1) $items[] = '<li><span>…</span></li>';
        $items[] = $p === $page
            ? '<li><span aria-current="page">' . $p . '</span></li>'
            : '<li><a href="' . h($url($p)) . '">' . $p . '</a></li>';
        $prev = $p;
    }
    if ($page < $pages) $items[] = '<li><a href="' . h($url($page + 1)) . '" aria-label="' . h(crT('next')) . '">' . ac_icon('chevron-right') . '</a></li>';
    return '<nav aria-label="' . h(crT('pagination')) . '"><ul class="ac-pagination">' . implode('', $items) . '</ul></nav>';
}

/** Page header, the feature stylesheet (the admin shell does not load feature assets) and the "not configured" notice. */
function crPageStart(string $title, string $icon, ?string $subtitle = null, string $actions = ''): bool {
    static $css = false;
    if (!$css) {
        echo '<link rel="stylesheet" href="' . h(BASE_URL . '/features/' . CR_FEATURE . '/assets/admin.css') . '">';
        $css = true;
    }
    echo '<div class="cr-admin ac-stack">';
    echo '<header class="ac-page-header"><div><h1 class="ac-page-header__title">' . ac_icon($icon, 'me-2') . h($title) . '</h1>'
        . ($subtitle !== null ? '<p class="ac-page-header__subtitle">' . h($subtitle) . '</p>' : '') . '</div>'
        . ($actions !== '' ? '<div class="ac-page-header__actions">' . $actions . '</div>' : '') . '</header>';
    if (!crConfigured()) {
        echo crNotice('warning', crT('not_configured_text'), crT('not_configured_title'), 'circle-alert');
        echo '</div>';
        return false;
    }
    return true;
}

function crPageEnd(): void {
    echo '</div>';
    echo '<script>document.addEventListener("click",function(e){var b=e.target.closest("[data-cr-open]");'
        . 'if(b){var d=document.getElementById(b.getAttribute("data-cr-open"));if(d){e.preventDefault();d.showModal();}}});</script>';
}

/** Error of a POST before calling CardApi: bad CSRF token or a read-only admin. null when it may proceed. */
function crPostError(): ?string {
    $token = is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '';
    if (!csrfValid($token)) return crT('err_token');
    if (!adminCanEdit()) return crT('err_readonly');
    return null;
}

function crCsrfField(): string {
    return '<input type="hidden" name="csrf_token" value="' . h(csrfToken()) . '">';
}

/** Reason field sent with every write (recorded in the history and the CardsData commit message). */
function crReasonField(string $id = 'cr-reason'): string {
    return '<div class="ac-field"><label class="ac-field__label" for="' . h($id) . '">' . h(crT('reason')) . '</label>'
        . '<input class="ac-input" id="' . h($id) . '" name="reason" maxlength="500" autocomplete="off" aria-describedby="' . h($id) . '-hint">'
        . '<p class="ac-field__hint" id="' . h($id) . '-hint">' . h(crT('reason_hint')) . '</p></div>';
}

/** Reloads the page every few seconds while a job runs (no reload while a field has the focus). */
function crAutoRefresh(int $seconds = 5): string {
    return '<p class="ac-text-small ac-text-muted">' . ac_icon('refresh-cw', 'ac-icon--14') . ' ' . h(crT('auto_refresh')) . '</p>'
        . '<script>setInterval(function(){var a=document.activeElement;if(!a||!/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))location.reload();},'
        . ($seconds * 1000) . ');</script>';
}

function crCardsDataRepoUrl(): string {
    return rtrim(defined('CARDAPI_CARDSDATA_REPO_URL') && CARDAPI_CARDSDATA_REPO_URL !== '' ? (string) CARDAPI_CARDSDATA_REPO_URL : CR_CARDSDATA_REPO_DEFAULT, '/');
}

/** A short integer from a form field: null when empty, false when invalid. */
function crShortInput(mixed $raw): int|null|false {
    if ($raw === null) return null;
    if (!is_scalar($raw)) return false;
    $raw = trim((string) $raw);
    if ($raw === '') return null;
    if (!preg_match('/^-?\d{1,5}$/', $raw)) return false;
    $value = (int) $raw;
    return $value >= -32768 && $value <= 32767 ? $value : false;
}

/** Locales whose text changed between $current (CardApi dict) and $posted (locale => text): "" removes a locale. */
function crLocaleChanges(array $current, array $posted): array {
    $changes = [];
    foreach (CR_LOCALES as $locale) {
        if (!array_key_exists($locale, $posted) || !is_string($posted[$locale])) continue;
        $new = str_replace("\r\n", "\n", trim($posted[$locale]));
        if ($new !== (string) ($current[$locale] ?? '')) $changes[$locale] = $new;
    }
    return $changes;
}

/** Flags stored on a print directly (isPublic, isOwnerless, and stored/editable isErrated). */
const CR_PRINT_FLAGS = ['isPublic', 'isOwnerless'];

/**
 * Badges of a print's notable flags and derived status (a public, plain print has none). $status is CardApi's derived
 * status (`status` of /api/cards/{ref}, `statuses[ref]` of /api/families/{id}): suspended / banned when in the list of a
 * group of formats (a hint: legality depends on the format, see Referential · Ban lists),
 * errated from stored `isErrated` (maintained automatically on correction/balancing edits and editable directly),
 * serialized from the reference. Without it (the uniques list), only the stored flags.
 */
function crFlagBadges(array $print, ?array $status = null): string {
    $badges = [];
    if (empty($print['isPublic'])) $badges[] = ['', 'flag_not_public'];
    if (!empty($status['banned'])) $badges[] = ['red', 'flag_isBanned'];
    if (!empty($status['suspended'])) $badges[] = ['orange', 'flag_isSuspended'];
    if (!empty($status['errated'])) $badges[] = ['blue', 'flag_isErrated'];
    if (!empty($status['serialized'])) $badges[] = ['violet', 'flag_isSerialized'];
    if (!empty($print['isOwnerless'])) $badges[] = ['', 'flag_isOwnerless'];
    return implode(' ', array_map(
        static fn($b) => '<span class="ac-badge' . ($b[0] !== '' ? ' ac-badge--' . $b[0] : '') . '">' . h(crT($b[1])) . '</span>',
        $badges
    ));
}

function crSafeHttpUrl(mixed $url): ?string {
    if (!is_string($url)) return null;
    $trimmed = trim($url);
    if ($trimmed === '' || preg_match('#^https?://[^\s\x00-\x1f<>"\']+$#i', $trimmed) !== 1) return null;
    $host = parse_url($trimmed, PHP_URL_HOST);
    return is_string($host) && $host !== '' ? $trimmed : null;
}

/**
 * Store a session value even after crRequest()/crGetMany() released the PHP session lock.
 */
function crSessionSet(string $key, mixed $value): void {
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
        session_start();
    }
    $_SESSION[$key] = $value;
}

/**
 * Read and remove a one-shot session value, reopening the session first if needed.
 */
function crSessionPull(string $key): mixed {
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
        session_start();
    }
    if (!isset($_SESSION[$key])) {
        return null;
    }
    $value = $_SESSION[$key];
    unset($_SESSION[$key]);
    return $value;
}

function crOperationBadge(string $operation): string {
    $tone = match ($operation) { 'create' => 'green', 'delete' => 'red', default => 'blue' };
    return '<span class="ac-badge ac-badge--' . $tone . '">' . h(crT('op_' . $operation)) . '</span>';
}

/**
 * Changes (CardApi history rows), each a <details>: one summary line, then the fields that changed, before → after.
 * $releaseVersions: release id => version, to name the release a published change belongs to.
 */
function crChangeList(array $changes, array $releaseVersions = []): string {
    if ($changes === []) return '<div class="ac-empty"><p class="ac-empty__title">' . h(crT('changes_none')) . '</p></div>';
    $out = '<div class="cr-changes">';
    foreach ($changes as $c) {
        $type   = (string) ($c['entityType'] ?? '');
        $key    = (string) ($c['entityKey'] ?? '');
        $label  = h(crT('entity_' . $type)) . ' <code>' . h($key) . '</code>';
        $target = crChangeTarget($type, $key);
        if ($target !== null) $label = '<a href="' . h(crAdminUrl($target[0], $target[1])) . '">' . $label . '</a>';
        $meta = [h(crDate($c['createdAt'] ?? null))];
        if (!empty($c['actor'])) $meta[] = h((string) $c['actor']);
        if (!empty($c['releaseId'])) $meta[] = 'v' . h((string) ($releaseVersions[$c['releaseId']] ?? '#' . $c['releaseId']));
        $reason = trim((string) ($c['reason'] ?? ''));

        $out .= '<details class="cr-change"><summary>'
            . crOperationBadge((string) ($c['operation'] ?? 'update')) . ' <span class="cr-change__entity">' . $label . '</span>'
            . ($reason !== '' ? ' <span class="cr-change__reason">' . h($reason) . '</span>' : '')
            . ' <span class="cr-change__meta">' . implode(' · ', $meta) . '</span></summary>';
        $rows = crDiff($c['before'] ?? null, $c['after'] ?? null);
        if ($rows === []) {
            $out .= '<p class="ac-text-small ac-text-muted">' . h(crT('diff_none')) . '</p>';
        } else {
            $out .= '<div class="ac-table-wrap"><table class="ac-table cr-diff"><thead><tr><th scope="col">' . h(crT('diff_field'))
                . '</th><th scope="col">' . h(crT('diff_before')) . '</th><th scope="col">' . h(crT('diff_after')) . '</th></tr></thead><tbody>';
            foreach ($rows as [$path, $before, $after]) {
                $out .= '<tr><td><code>' . h($path) . '</code></td>'
                    . '<td class="cr-diff__before">' . ($before === null ? '' : h($before)) . '</td>'
                    . '<td class="cr-diff__after">' . ($after === null ? '' : h($after)) . '</td></tr>';
            }
            $out .= '</tbody></table></div>';
        }
        $out .= '</details>';
    }
    return $out . '</div>';
}

/**
 * A confirmation dialog whose confirm button submits the form $formId. Opened by a button with
 * data-cr-open="<dialog id>" (see the script in crPageEnd()).
 */
function crConfirmDialog(string $id, string $title, string $text, string $formId, string $confirmLabel, string $icon, bool $danger = false): string {
    return '<dialog class="ac-dialog" id="' . h($id) . '" aria-labelledby="' . h($id) . '-title"><div class="ac-dialog__header">'
        . '<h2 class="ac-dialog__title" id="' . h($id) . '-title">' . h($title) . '</h2>'
        . '<button type="button" class="ac-icon-button ac-icon-button--ghost" aria-label="' . h(crT('close')) . '" onclick="this.closest(\'dialog\').close()">' . ac_icon('x') . '</button></div>'
        . '<div class="ac-dialog__body"><p>' . h($text) . '</p></div>'
        . '<div class="ac-dialog__footer"><button type="button" class="ac-button ac-button--ghost" onclick="this.closest(\'dialog\').close()">' . h(crT('cancel')) . '</button>'
        . '<button type="submit" form="' . h($formId) . '" class="ac-button' . ($danger ? ' ac-button--danger' : '') . '">' . ac_icon($icon) . ' ' . h($confirmLabel) . '</button></div></dialog>';
}

function crErrors(array $errors): string {
    if ($errors === []) return '';
    return '<div class="ac-notice ac-notice--danger" role="alert">' . ac_icon('circle-alert') . '<div><ul>'
        . implode('', array_map(static fn($e) => '<li>' . h((string) $e) . '</li>', $errors)) . '</ul></div></div>';
}

/**
 * Frontier pools a season of $formats (GET /api/formats) uses that are not in the search manifest yet, as
 * "id (format season)": CardApi refuses to publish the formats until they are. $allowlists: GET /api/admin/allowlists.
 */
function crUnpublishedPools(array $formats, array $allowlists): array {
    $published = [];
    foreach ($allowlists as $a) $published[(string) ($a['id'] ?? '')] = ($a['publishedVersion'] ?? null) !== null;
    $out = [];
    foreach ($formats as $f) {
        foreach ($f['seasons'] ?? [] as $s) {
            $id = (string) ($s['allowlistId'] ?? '');
            if (isset($published[$id]) && !$published[$id]) $out[] = $id . ' (' . ($f['code'] ?? '') . ' ' . ($s['code'] ?? '') . ')';
        }
    }
    return $out;
}

/**
 * What POST /api/admin/formats/publish did, as [tone, text]: published and reloaded by DeckApi, published but DeckApi
 * did not reload it (not configured, unreachable, or refused: its answer), or nothing changed since the last version.
 */
function crFormatsPublishOutcome(array $data): array {
    $version = (int) ($data['version'] ?? 0);
    if (empty($data['changed'])) return ['neutral', crT('formats_unchanged', $version)];
    $deckApi = is_array($data['deckApi'] ?? null) ? $data['deckApi'] : [];
    $status  = isset($deckApi['status']) ? (int) $deckApi['status'] : 0;
    if (!empty($deckApi['sent']) && $status >= 200 && $status < 300) return ['success', crT('formats_published_reloaded', $version)];
    $why = rtrim(mb_strimwidth(trim((string) ($deckApi['message'] ?? '')), 0, 300, '…'), '.');
    if ($status > 0) $why = 'HTTP ' . $status . ($why !== '' ? ' — ' . $why : '');
    return ['warning', crT('formats_published_not_reloaded', $version, $why)];
}

/**
 * The seasons of a format (GET /api/formats) an admin can make current: code, label, pool (allowlistId), whether the
 * pool is in the search manifest (CardApi refuses the others) and whether it is the current season. Oldest first.
 */
function crSeasonOptions(array $format, array $allowlists): array {
    $published = [];
    foreach ($allowlists as $a) $published[(string) ($a['id'] ?? '')] = ($a['publishedVersion'] ?? null) !== null;
    $current = (string) ($format['currentSeason'] ?? '');
    $out = [];
    foreach ($format['seasons'] ?? [] as $s) {
        $pool = (string) ($s['allowlistId'] ?? '');
        $out[] = [
            'code'      => (string) ($s['code'] ?? ''),
            'label'     => (string) ($s['label'] ?? $s['code'] ?? ''),
            'pool'      => $pool,
            'published' => $pool !== '' && !empty($published[$pool]),
            'current'   => ($s['code'] ?? null) === $current,
        ];
    }
    return $out;
}

/**
 * What POST /api/admin/formats/{code}/seasons/{season}/activate did, as [tone, text]: the season is current in CardApi
 * (the search filter follows), and DeckApi switched too, or not (its answer).
 */
function crSeasonActivationOutcome(array $data): array {
    $season  = (string) ($data['season'] ?? '');
    $pool    = (string) ($data['allowlistId'] ?? '');
    $deckApi = is_array($data['deckApi'] ?? null) ? $data['deckApi'] : [];
    $status  = isset($deckApi['status']) ? (int) $deckApi['status'] : 0;
    if (!empty($deckApi['sent']) && $status >= 200 && $status < 300) return ['success', crT('season_activated', $season, $pool)];
    $why = rtrim(mb_strimwidth(trim((string) ($deckApi['message'] ?? '')), 0, 300, '…'), '.');
    if ($status > 0) $why = 'HTTP ' . $status . ($why !== '' ? ' — ' . $why : '');
    return ['warning', crT('season_activated_deckapi_not', $season, $pool, $why)];
}

/** Badge of what the public bucket holds: up to date, changes not published yet, or never published. */
function crPublicationBadge(bool $upToDate, bool $everPublished): string {
    [$tone, $icon, $key] = match (true) {
        $upToDate       => ['green', 'circle-check', 'pub_up_to_date'],
        $everPublished  => ['orange', 'circle-alert', 'pub_pending'],
        default         => ['red', 'circle-alert', 'pub_never'],
    };
    return '<span class="ac-badge ac-badge--' . $tone . '">' . ac_icon($icon, 'ac-icon--14') . ' ' . h(crT($key)) . '</span>';
}

/** What POST /api/admin/deckfmt/publish did: how many tables the manifest lists, and the table it created if any. */
function crDeckfmtPublishOutcome(array $data): string {
    $tables  = count($data['manifest']['versions'] ?? []);
    $latest  = (int) ($data['manifest']['latest'] ?? 0);
    $created = (string) ($data['created'] ?? '');
    return $created !== '' ? crT('deckfmt_published_new', $tables, $latest, $created) : crT('deckfmt_published', $tables, $latest);
}

function crBreadcrumb(array $items): string {
    $parts = [];
    foreach ($items as [$label, $url]) {
        $parts[] = $url !== null ? '<a href="' . h($url) . '">' . h($label) . '</a>' : '<span aria-current="page">' . h($label) . '</span>';
    }
    return '<nav class="ac-breadcrumb" aria-label="' . h(crT('breadcrumb')) . '">' . implode(ac_icon('chevron-right', 'ac-icon--14'), $parts) . '</nav>';
}

// ── Ban lists ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Every ban list of GET /api/formats, in the order the ban-list screen shows them: each group's list (the formats
 * sharing it, e.g. NUC + Standard + Frontier), then each format's own list followed by its seasons' lists.
 * key: what CardApi names the list in the history ("group:constructed", "standard", "frontier:S2"); tab: the top
 * tab it sits under; route: where CardApi edits it; season: null or its code; group: the group code for a group's
 * list, the format's group (or null) otherwise; members: a group's format labels; kinds: the kinds that apply.
 * A format that allows both banned and suspended cards (sandbox, sealed) has no list here: none would apply.
 */
function crBanlists(array $document): array {
    $formats = array_values(array_filter($document['formats'] ?? [], static fn($f) => (string) ($f['code'] ?? '') !== ''));
    $labels  = [];
    foreach ($formats as $f) $labels[(string) $f['code']] = (string) ($f['label'] ?? $f['code']);
    $lists = [];
    foreach ($document['banlistGroups'] ?? [] as $g) {
        $code = (string) ($g['code'] ?? '');
        if ($code === '') continue;
        $lists[] = [
            'key' => 'group:' . $code, 'tab' => 'group:' . $code, 'route' => '/api/admin/banlist-groups/' . rawurlencode($code) . '/banlist',
            'season' => null, 'group' => $code, 'label' => (string) ($g['label'] ?? $code), 'formatLabel' => null,
            'members' => array_map(static fn($m) => $labels[(string) $m] ?? (string) $m, array_values($g['formats'] ?? [])),
            'banned' => array_values($g['banned'] ?? []), 'suspended' => array_values($g['suspended'] ?? []),
            'kinds' => ['Banned', 'Suspended'], 'allowBanned' => false, 'allowSuspended' => false,
        ];
    }
    foreach ($formats as $f) {
        $code  = (string) $f['code'];
        $rules = ['allowBanned' => !empty($f['allowBanned']), 'allowSuspended' => !empty($f['allowSuspended'])];
        $kinds = array_values(array_filter(['Banned', 'Suspended'], static fn($k) => !$rules['allow' . $k]));
        if ($kinds === []) continue;
        $label = $labels[$code];
        $base  = ['tab' => $code, 'route' => '/api/admin/formats/' . rawurlencode($code) . '/banlist', 'formatLabel' => $label,
                  'group' => isset($f['banlistGroup']) ? (string) $f['banlistGroup'] : null, 'members' => [], 'kinds' => $kinds] + $rules;
        $lists[] = ['key' => $code, 'season' => null, 'label' => $label,
                    'banned' => array_values($f['banned'] ?? []), 'suspended' => array_values($f['suspended'] ?? [])] + $base;
        foreach ($f['seasons'] ?? [] as $s) {
            $season = (string) ($s['code'] ?? '');
            if ($season === '') continue;
            $lists[] = ['key' => $code . ':' . $season, 'season' => $season, 'label' => (string) ($s['label'] ?? $season),
                        'banned' => array_values($s['banned'] ?? []), 'suspended' => array_values($s['suspended'] ?? [])] + $base;
        }
    }
    return $lists;
}

/** The label of the group named $code in crBanlists(), the code itself when unknown. */
function crBanlistGroupLabel(array $lists, ?string $code): string {
    foreach ($lists as $l) if ($l['key'] === 'group:' . $code) return $l['label'];
    return (string) $code;
}

/** The list named $key in crBanlists(), null when there is none. */
function crFindBanlist(array $lists, string $key): ?array {
    foreach ($lists as $l) if ($l['key'] === $key) return $l;
    return null;
}

/** Entries typed in the "add" field: one per line, or separated by commas, semicolons or spaces. Uppercased, no duplicates. */
function crParseBanEntries(string $raw): array {
    $parts = preg_split('/[\s,;]+/', strtoupper(trim($raw))) ?: [];
    return array_values(array_unique(array_filter($parts, static fn($p) => $p !== '')));
}

/** What a ban-list entry designates: unique, print (a reference), family (BR_06) or familyRarity (OR_27_R1). */
function crBanEntryKind(string $entry): string {
    if (str_starts_with($entry, 'ALT_') || str_starts_with($entry, 'FAN_')) return preg_match('/_U_\d+$/', $entry) === 1 ? 'unique' : 'print';
    return preg_match('/^[A-Z]{2}_\d+_[A-Z0-9]+$/', $entry) === 1 ? 'familyRarity' : 'family';
}

/**
 * JSON body of POST /api/admin/releases from the releases.php publish form.
 * 'autoIndex' => true is kept for rolling deploys: an older CardApi still reads it (and would otherwise default to
 * false, silently disabling the post-release index build), while the current CardApi ignores it. The UI checkbox
 * stays removed: auto-indexing is always on.
 *
 * @param array<string, mixed> $post
 * @return array{notes: ?string, autoIndex: true, allowStaleVisuals: bool}
 */
function crReleaseCreatePayload(array $post): array {
    $notes = is_string($post['notes'] ?? null) ? trim($post['notes']) : '';
    return [
        'notes'             => $notes !== '' ? $notes : null,
        'autoIndex'         => true,
        'allowStaleVisuals' => !empty($post['allowStaleVisuals']),
    ];
}

/**
 * Release confirmation copy: 'visuals' when stale visuals get regenerated, 'skip' when the admin keeps them stale.
 * A release with no pending data change but stale visuals gets dedicated copy instead of "0 pending changes".
 *
 * @return array{visuals: string, skip: string}
 */
function crReleaseConfirmTexts(int $pending, int $staleCount, int $next): array {
    if ($pending === 0 && $staleCount > 0) {
        return [
            'visuals' => crT('publish_confirm_text_visuals_only', $staleCount, $next),
            'skip'    => crT('publish_confirm_text_stale_skip', $staleCount, $next),
        ];
    }
    return [
        'visuals' => crT('publish_confirm_text_visuals', $staleCount, $pending, $next),
        'skip'    => crT('publish_confirm_text', $pending, $next),
    ];
}

/**
 * The Published search-index build with the highest release version (newest build first on ties, as CardApi lists
 * builds newest first). A manual rebuild of an older release therefore never hides a newer published index.
 *
 * @param list<array<string, mixed>> $builds
 * @return array<string, mixed>|null
 */
function crLatestPublishedBuild(array $builds): ?array {
    $best = null;
    foreach ($builds as $b) {
        if (!is_array($b) || ($b['status'] ?? '') !== 'Published') continue;
        if ($best === null || (int) ($b['releaseVersion'] ?? 0) > (int) ($best['releaseVersion'] ?? 0)) {
            $best = $b;
        }
    }
    return $best;
}
