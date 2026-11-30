<?php
require_once dirname(__DIR__, 3) . '/includes/listmonk.php';
require_once __DIR__ . '/_helpers.php';
initLang();

$uiLang = getUiLang();
$kcU = kcUser();
$db = getDB();
$userId = kcCurrentUserId();

$accountEmail = (string)($kcU['email'] ?? '');
if ($accountEmail === '' && $userId > 0) {
    $stmt = $db->prepare(q("SELECT email FROM {users} WHERE id = :id LIMIT 1"));
    $stmt->execute([':id' => $userId]);
    $accountEmail = (string)$stmt->fetchColumn();
}
$newsletterOn = listmonkEnabled() && filter_var($accountEmail, FILTER_VALIDATE_EMAIL) !== false;

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $in = spaSiteReadInput();
    $action = (string)($in['action'] ?? 'save_preferences');

    if ($action === 'delete_account') {
        if ($userId > 0) {
            $db->prepare(q("DELETE FROM {users} WHERE id = :id AND (kc_sub IS NOT NULL OR local_password_hash IS NOT NULL)"))
               ->execute([':id' => $userId]);
        }
        clearAuthSession();
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_destroy();
        }
        apiReply(200, ['ok' => true, 'deleted' => true]);
    }

    if ($action === 'newsletter_subscribe' || $action === 'newsletter_unsubscribe') {
        if (!$newsletterOn) {
            apiReply(400, ['ok' => false, 'error' => 'Newsletter unavailable']);
        }
        if ($action === 'newsletter_subscribe') {
            $stmt = $db->prepare(q("SELECT lang_pref FROM {users} WHERE id = :id"));
            $stmt->execute([':id' => $userId]);
            $nlLang = ($stmt->fetchColumn() ?: $uiLang) === 'fr' ? 'fr' : 'en';
            $res = listmonkSubscribe($accountEmail, (string)($kcU['username'] ?? ''), $nlLang, array_filter([
                'lang'          => $nlLang,
                'lang_source'   => 'website',
                'source'        => 'website_account',
                'keycloak_id'   => (string)($kcU['sub'] ?? ''),
                'subscribed_at' => gmdate('Y-m-d'),
            ]));
            $ok = in_array($res, ['subscribed', 'already'], true);
            apiReply($ok ? 200 : 502, [
                'ok'         => $ok,
                'subscribed' => $ok,
                'status'     => $res,
                'error'      => $ok ? null : 'Newsletter service error',
            ]);
        } else {
            $ok = listmonkUnsubscribe($accountEmail);
            apiReply($ok ? 200 : 502, [
                'ok'         => $ok,
                'subscribed' => !$ok,
                'error'      => $ok ? null : 'Newsletter service error',
            ]);
        }
    }

    // Default: save preferences (lang_pref)
    $rawPref = (string)($in['lang_pref'] ?? $in['langPref'] ?? '');
    $langPref = in_array($rawPref, ['en', 'fr', 'es', 'it', 'de'], true) ? $rawPref : null;
    if ($userId > 0) {
        $db->prepare(q("UPDATE {users} SET lang_pref = :l WHERE id = :id"))
           ->execute([':l' => $langPref, ':id' => $userId]);
    }
    $_SESSION['lang'] = $langPref
        ?: (strpos((string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? ''), 'fr') !== false ? 'fr' : DEFAULT_LANG);
    $newLang = getLang();
    $newUiLang = getUiLang();
    session_write_close();
    apiReply(200, [
        'ok'       => true,
        'langPref' => $langPref ?? '',
        'lang'     => $newLang,
        'uiLang'   => $newUiLang,
    ]);
}

$userRow = null;
if ($userId > 0) {
    $stmt = $db->prepare(q("SELECT username, email, lang_pref, kc_sub, admin_username, created_at FROM {users} WHERE id = :id LIMIT 1"));
    $stmt->execute([':id' => $userId]);
    $userRow = $stmt->fetch();
}

$accountType = !empty($userRow['kc_sub'])
    ? 'keycloak'
    : (!empty($userRow['admin_username']) ? 'local_admin' : 'local_user');

$newsletterSub = $newsletterOn ? listmonkFindSubscriber($accountEmail) : null;
$kcAccountUrl = (!empty($userRow['kc_sub']) && defined('KC_URL') && KC_URL !== '' && defined('KC_REALM'))
    ? rtrim((string)KC_URL, '/') . '/realms/' . rawurlencode((string)KC_REALM) . '/account/'
    : null;

$rawEmail = (string)($userRow['email'] ?? $kcU['email'] ?? '');
apiReply(200, [
    'username'     => (string)($userRow['username'] ?? $kcU['username'] ?? ''),
    'emailMasked'  => $rawEmail !== '' ? ac_masked_email($rawEmail) : '',
    'accountType'  => $accountType,
    'hasKcSub'     => !empty($userRow['kc_sub']),
    'kcSub'        => (isset($_GET['plus']) && !empty($userRow['kc_sub'])) ? (string)$userRow['kc_sub'] : null,
    'kcAccountUrl' => $kcAccountUrl,
    'memberSince'  => !empty($userRow['created_at']) ? date('d/m/Y', (int)strtotime((string)$userRow['created_at'])) : '—',
    'langPref'     => (string)($userRow['lang_pref'] ?? ''),
    'newsletter'   => [
        'enabled'     => $newsletterOn,
        'unavailable' => $newsletterOn && $newsletterSub === null,
        'blocklisted' => $newsletterOn && is_array($newsletterSub) && ($newsletterSub['status'] ?? '') === 'blocklisted',
        'subscribed'  => $newsletterOn && is_array($newsletterSub) && !empty($newsletterSub['subscribed']),
        'emailMasked' => $accountEmail !== '' ? ac_masked_email($accountEmail) : '',
    ],
]);
