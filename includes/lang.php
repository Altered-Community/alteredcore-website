<?php
/**
 * Language negotiation, session initialization, and user preference synchronization.
 * Standalone module (no top-level `config.php` or `db.php` dependency) so it can be
 * unit-tested in isolation and required by `includes/functions.php`.
 */

const SUPPORTED_LANGS = ['en', 'fr', 'es', 'it', 'de'];

/**
 * RFC 9110 q-weighted `Accept-Language` negotiation across `SUPPORTED_LANGS`.
 * Matches primary language subtags, respects `q=` quality values (rejecting `q=0`),
 * and preserves client order on ties before falling back to `$default`.
 */
function negotiateAcceptLanguage(string $accept, ?string $default = null): string {
    $fallback = $default ?? (defined('DEFAULT_LANG') ? DEFAULT_LANG : 'en');
    $bestLang = $fallback;
    $bestQ    = -1.0;

    foreach (explode(',', $accept) as $rawPart) {
        $part = trim($rawPart);
        if ($part === '') {
            continue;
        }
        $pieces = explode(';', $part);
        $tag    = strtolower(trim((string)array_shift($pieces)));
        if ($tag === '') {
            continue;
        }
        $primary = explode('-', $tag, 2)[0];
        $q       = 1.0;
        foreach ($pieces as $param) {
            $kv = explode('=', trim($param), 2);
            if (count($kv) === 2 && strtolower(trim($kv[0])) === 'q') {
                $rawQ = trim($kv[1]);
                if (is_numeric($rawQ)) {
                    $parsed = (float)$rawQ;
                    if (is_finite($parsed)) {
                        $q = max(0.0, min(1.0, $parsed));
                    }
                }
                break;
            }
        }
        if ($q <= 0.0) {
            continue;
        }
        if (in_array($primary, SUPPORTED_LANGS, true) && $q > $bestQ) {
            $bestQ    = $q;
            $bestLang = $primary;
        }
    }

    return $bestLang;
}

/**
 * Synchronizes `$_SESSION['lang']` with the authenticated user's persisted `{users}.lang_pref`.
 * If the user has an explicit preference, it overwrites any pre-login session language;
 * otherwise `$_SESSION['lang']` is cleared so `initLang()` re-negotiates from `Accept-Language`.
 */
function syncSessionLangForUser(int $userId, ?object $db = null): void {
    if ($userId <= 0) {
        return;
    }
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
        session_start();
    }
    try {
        $pdo = $db ?? (function_exists('getDB') ? getDB() : null);
        if (is_object($pdo) && method_exists($pdo, 'prepare')) {
            $sql = function_exists('q')
                ? q("SELECT lang_pref FROM {users} WHERE id = :id LIMIT 1")
                : "SELECT lang_pref FROM users WHERE id = :id LIMIT 1";
            $st = $pdo->prepare($sql);
            $st->execute([':id' => $userId]);
            $pref = $st->fetchColumn();
            if (is_string($pref) && in_array($pref, SUPPORTED_LANGS, true)) {
                $_SESSION['lang'] = $pref;
                return;
            }
        }
    } catch (Throwable $e) {
        // Ignore DB errors when loading optional language preference.
    }
    unset($_SESSION['lang']);
}

function initLang(): void {
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) session_start();

    // Validate the session first so stale session IDs neither read nor write DB preferences,
    // while a valid kc_remember/local_remember cookie restores $_SESSION['user_id'] in time.
    $userId     = function_exists('kcCurrentUserId') ? kcCurrentUserId() : 0;
    $isLoggedIn = $userId > 0;

    // Explicit lang change via ?lang= (session-only on GET; DB persistence uses CSRF-protected POST /api/v1/site/lang or /account)
    if (isset($_GET['lang']) && in_array($_GET['lang'], SUPPORTED_LANGS, true)) {
        $_SESSION['lang'] = $_GET['lang'];
        return;
    }

    if (isset($_SESSION['lang'])) return;

    // For logged-in users: load preference from DB (KC and local auth)
    if ($isLoggedIn) {
        try {
            $pdo = function_exists('getDB') ? getDB() : null;
            if (is_object($pdo) && method_exists($pdo, 'prepare')) {
                $sql = function_exists('q')
                    ? q("SELECT lang_pref FROM {users} WHERE id = :id")
                    : "SELECT lang_pref FROM users WHERE id = :id";
                $st = $pdo->prepare($sql);
                $st->execute([':id' => $userId]);
                $pref = $st->fetchColumn();
                if (is_string($pref) && in_array($pref, SUPPORTED_LANGS, true)) {
                    $_SESSION['lang'] = $pref;
                    return;
                }
            }
        } catch (Throwable $e) { /* ignore */ }
    }

    // Fall back to browser language header (RFC 9110 q-weighted negotiation)
    $accept   = (string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '');
    $_SESSION['lang'] = negotiateAcceptLanguage($accept);
}

function getLang(): string {
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) session_start();
    return $_SESSION['lang'] ?? (defined('DEFAULT_LANG') ? DEFAULT_LANG : 'en');
}

// UI lang : falls back to 'en' for languages without translation files (es, it, de)
function getUiLang(): string {
    $lang = getLang();
    return in_array($lang, ['en', 'fr'], true) ? $lang : 'en';
}
