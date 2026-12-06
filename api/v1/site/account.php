<?php
require_once dirname(__DIR__, 3) . '/includes/listmonk.php';
require_once __DIR__ . '/_helpers.php';
initLang();

$uiLang = getUiLang();
$kcU = kcUser();
$db = getDB();
$userId = kcCurrentUserId();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $in = spaSiteReadInput();
    $action = spaSiteStr($in['action'] ?? null, 'save_preferences');

    if ($action === 'delete_account') {
        if ($userId <= 0) {
            apiReply(403, ['ok' => false, 'deleted' => false, 'error' => 'Account cannot be deleted.']);
        }
        $kcSub = is_string($kcU['sub'] ?? null) ? $kcU['sub'] : '';
        $inTx = method_exists($db, 'beginTransaction') && $db->beginTransaction();
        try {
            $delStmt = $db->prepare(q("DELETE FROM {users} WHERE id = :id AND (kc_sub IS NOT NULL OR local_password_hash IS NOT NULL)"));
            $delStmt->execute([':id' => $userId]);
            if ($delStmt->rowCount() <= 0) {
                if ($inTx && method_exists($db, 'rollBack')) {
                    $db->rollBack();
                }
                apiReply(403, ['ok' => false, 'deleted' => false, 'error' => 'Admin-only accounts cannot be self-deleted.']);
            }
            foreach (['plugin_cac_favorites', 'plugin_dcv_votes', 'plugin_hc_finds', 'rebuilder_deck_alt_arts'] as $tbl) {
                try {
                    $db->prepare(q("DELETE FROM {{$tbl}} WHERE user_id = :id"))->execute([':id' => $userId]);
                } catch (\Throwable $e) {
                    // Optional feature table may be absent in minimal/older schemas.
                }
            }
            try {
                if ($kcSub !== '') {
                    $db->prepare(q("DELETE FROM {feedback_rate_limit} WHERE kc_sub = :sub OR kc_sub = :uid"))
                       ->execute([':sub' => $kcSub, ':uid' => 'user:' . $userId]);
                } else {
                    $db->prepare(q("DELETE FROM {feedback_rate_limit} WHERE kc_sub = :uid"))
                       ->execute([':uid' => 'user:' . $userId]);
                }
            } catch (\Throwable $e) {
                // Optional table in minimal/older schemas.
            }
            if ($inTx && method_exists($db, 'commit')) {
                $db->commit();
            }
        } catch (\Throwable $e) {
            if ($inTx && method_exists($db, 'rollBack')) {
                try {
                    $db->rollBack();
                } catch (\Throwable $ignored) {
                }
            }
            apiReply(500, ['ok' => false, 'deleted' => false, 'error' => 'Account deletion failed.']);
        }
        clearAuthSession();
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_destroy();
        }
        apiReply(200, ['ok' => true, 'deleted' => true]);
    }

    if ($action === 'newsletter_subscribe' || $action === 'newsletter_unsubscribe') {
        $accountEmail = (string)($kcU['email'] ?? '');
        $userLangPref = null;
        if ($userId > 0 && ($accountEmail === '' || $action === 'newsletter_subscribe')) {
            $stmt = $db->prepare(q("SELECT email, lang_pref FROM {users} WHERE id = :id LIMIT 1"));
            $stmt->execute([':id' => $userId]);
            $row = $stmt->fetch();
            if (is_array($row)) {
                if ($accountEmail === '') {
                    $accountEmail = (string)($row['email'] ?? '');
                }
                $userLangPref = $row['lang_pref'] ?? null;
            }
        }
        $newsletterOn = listmonkEnabled() && filter_var($accountEmail, FILTER_VALIDATE_EMAIL) !== false;
        if (!$newsletterOn) {
            apiReply(400, ['ok' => false, 'error' => 'Newsletter unavailable']);
        }
        if ($action === 'newsletter_subscribe') {
            $nlLang = ($userLangPref ?: $uiLang) === 'fr' ? 'fr' : 'en';
            $res = listmonkSubscribe($accountEmail, (string)($kcU['username'] ?? ''), $nlLang, array_filter([
                'lang'          => $nlLang,
                'lang_source'   => 'website',
                'source'        => 'website_account',
                'keycloak_id'   => (string)($kcU['sub'] ?? ''),
                'subscribed_at' => gmdate('Y-m-d'),
            ]));
            $ok = in_array($res, ['subscribed', 'already', 'pending'], true);
            $httpStatus = $ok ? 200 : ($res === 'blocklisted' ? 403 : 502);
            $errMsg = $ok
                ? null
                : ($res === 'blocklisted' ? 'Newsletter address is blocklisted' : 'Newsletter service error');
            apiReply($httpStatus, [
                'ok'         => $ok,
                'subscribed' => $ok,
                'status'     => $res,
                'error'      => $errMsg,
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
    $rawPref = spaSiteStr($in['lang_pref'] ?? $in['langPref'] ?? null);
    $langPref = in_array($rawPref, ['en', 'fr', 'es', 'it', 'de'], true) ? $rawPref : null;
    if ($userId > 0) {
        $db->prepare(q("UPDATE {users} SET lang_pref = :l WHERE id = :id"))
           ->execute([':l' => $langPref, ':id' => $userId]);
    }
    $acceptLang = spaSiteStr($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '');
    $browserLang = preg_match('/\b(en|fr|es|it|de)\b/i', $acceptLang, $langMatch)
        ? strtolower($langMatch[1])
        : DEFAULT_LANG;
    $_SESSION['lang'] = $langPref ?: $browserLang;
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

$dbEmail = is_array($userRow) ? (string)($userRow['email'] ?? '') : '';
$kcEmail = (string)($kcU['email'] ?? '');
$rawEmail = $dbEmail !== '' ? $dbEmail : $kcEmail;
$accountEmail = $kcEmail !== '' ? $kcEmail : $dbEmail;
$newsletterOn = listmonkEnabled() && filter_var($accountEmail, FILTER_VALIDATE_EMAIL) !== false;

$accountType = !empty($userRow['kc_sub'])
    ? 'keycloak'
    : (!empty($userRow['admin_username']) ? 'local_admin' : 'local_user');

$newsletterSub = $newsletterOn ? listmonkFindSubscriber($accountEmail) : null;
$kcAccountUrl = (!empty($userRow['kc_sub']) && defined('KC_URL') && KC_URL !== '' && defined('KC_REALM'))
    ? rtrim((string)KC_URL, '/') . '/realms/' . rawurlencode((string)KC_REALM) . '/account/'
    : null;

apiReply(200, [
    'username'     => (string)($userRow['username'] ?? $kcU['username'] ?? ''),
    'emailMasked'  => $rawEmail !== '' ? dsMaskEmail($rawEmail) : '',
    'emailFull'    => $rawEmail,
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
        'emailMasked' => $accountEmail !== '' ? dsMaskEmail($accountEmail) : '',
        'emailFull'   => $accountEmail,
    ],
]);
