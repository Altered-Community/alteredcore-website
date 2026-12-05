<?php
if (session_status() === PHP_SESSION_NONE) {
    session_start();
}
$body = apiJsonBody();
$lang = is_string($body['lang'] ?? null) ? $body['lang'] : '';
if (!in_array($lang, ['en', 'fr', 'es', 'it', 'de'], true)) {
    apiReply(400, ['error' => 'Unsupported language']);
}
$_SESSION['lang'] = $lang;
$userId = kcCurrentUserId();
if ($userId > 0) {
    try {
        getDB()->prepare(q("UPDATE {users} SET lang_pref = :l WHERE id = :id"))
               ->execute([':l' => $lang, ':id' => $userId]);
    } catch (Exception $e) {
        // Ignore DB errors when updating optional user preference.
    }
}
$uiLang = getUiLang();
session_write_close();
apiReply(200, ['ok' => true, 'lang' => $lang, 'uiLang' => $uiLang]);
