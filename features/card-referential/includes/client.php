<?php
// Server-side client config & actor-header helpers for CardApi (the card referential, https://cardapi.altered.re).
// Every admin call sends X-Api-Key (CARDAPI_ADMIN_KEY, never exposed to the browser) and names the acting admin:
// X-Actor-Id (their Keycloak user id, stored with every change) and X-Actor (their pseudo, shown in the history).
// CardApi runs in production only: without CARDAPI_URL the admin pages say so and do nothing.

// Loads AcServiceClient and spaPublicServiceUrl() helpers shared with the rest of the website.
require_once dirname(__DIR__, 3) . '/includes/service-client.php';

/** Default CardsData GitHub repository URL when CARDAPI_CARDSDATA_REPO_URL is unset. */
const CR_CARDSDATA_REPO_DEFAULT = 'https://github.com/Altered-Re-Union/CardsData';

function crBaseUrl(): string {
    return defined('CARDAPI_URL') ? rtrim((string) CARDAPI_URL, '/') : '';
}

function crConfigured(): bool {
    return crBaseUrl() !== '' && defined('CARDAPI_ADMIN_KEY') && (string) CARDAPI_ADMIN_KEY !== '';
}

function crCardsDataRepoUrl(): string {
    $configured = defined('CARDAPI_CARDSDATA_REPO_URL') ? trim((string) CARDAPI_CARDSDATA_REPO_URL) : '';
    return rtrim($configured !== '' ? $configured : CR_CARDSDATA_REPO_DEFAULT, '/');
}

/** One header value: no line breaks (header injection), at most 100 characters (CardApi's limit). */
function crHeaderValue(string $value): string {
    $value = trim(preg_replace('/[\x00-\x1F\x7F]+/', ' ', $value) ?? '');
    return mb_substr($value, 0, 100);
}

/**
 * X-Actor-Id / X-Actor for the admin in $session: the Keycloak id and pseudo of a signed-in user, or a fixed name
 * for the local (non-Keycloak) admin login, which has no stable id.
 */
function crActorHeaders(array $session): array {
    $sub = crHeaderValue((string) ($session['kc_sub'] ?? ''));
    if ($sub !== '') {
        $pseudo = crHeaderValue((string) ($session['kc_username'] ?? ''));
        return ['X-Actor-Id: ' . $sub, 'X-Actor: ' . ($pseudo !== '' ? $pseudo : $sub)];
    }
    return !empty($session['admin_logged_in']) ? ['X-Actor: local-admin'] : [];
}

/** The Keycloak id of the current admin (filters "my changes"), '' for the local admin. */
function crActorId(): string {
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
        session_start();
    }
    return crHeaderValue((string) ($_SESSION['kc_sub'] ?? ''));
}

function crUrl(string $path, array $query = []): string {
    $query = array_filter($query, static fn($v) => $v !== null && $v !== '');
    return crBaseUrl() . $path . ($query ? '?' . http_build_query($query) : '');
}

function crReadActorHeadersFromSession(): array {
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) session_start();
    $headers = crActorHeaders(is_array($_SESSION ?? null) ? $_SESSION : []);
    if (session_status() === PHP_SESSION_ACTIVE && !headers_sent()) {
        session_write_close();
    }
    return $headers;
}
