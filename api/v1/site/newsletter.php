<?php
require_once dirname(__DIR__, 3) . '/includes/listmonk.php';
require_once __DIR__ . '/_helpers.php';
initLang();

$nlLang = getUiLang();
if (!(defined('SHOW_NEWSLETTER') && SHOW_NEWSLETTER)) {
    apiReply(404, [
        'ok'     => false,
        'status' => 'disabled',
        'error'  => $nlLang === 'fr'
            ? 'La newsletter est désactivée.'
            : 'The newsletter is disabled.',
    ]);
}

$doubleOptIn = listmonkDoubleOptIn();
$statusMessages = [
    'subscribed' => $nlLang === 'fr' ? 'Inscription confirmée, merci !' : 'Subscription confirmed, thank you!',
    'pending'    => $nlLang === 'fr'
        ? 'Si cette adresse peut être inscrite, un e-mail de confirmation vient d\'être envoyé.'
        : 'If this address can be subscribed, a confirmation email has been sent.',
    'already'    => $nlLang === 'fr' ? 'Cette adresse est déjà inscrite.' : 'This email is already subscribed.',
];

$in = spaSiteReadInput();
if (!empty($in['_hp'])) {
    $hpStatus = $doubleOptIn ? 'pending' : 'subscribed';
    apiReply(200, [
        'ok'      => true,
        'status'  => $hpStatus,
        'message' => $statusMessages[$hpStatus],
    ]);
}
$cooldown = spaSiteCooldownRemaining('newsletter', 15);
if ($cooldown > 0) {
    apiReply(429, [
        'ok'              => false,
        'status'          => 'rate_limited',
        'error'           => $nlLang === 'fr'
            ? 'Veuillez patienter quelques secondes avant de réessayer.'
            : 'Please wait a few seconds before trying again.',
        'waitSecondsLeft' => $cooldown,
    ], ['Retry-After: ' . $cooldown]);
}
$useAccount = !empty($in['useAccount']) || !empty($in['nl_use_account']);
$nlEmail = $useAccount && kcIsLoggedIn()
    ? (string)(kcUser()['email'] ?? '')
    : trim(spaSiteStr($in['email'] ?? $in['nl_email'] ?? ''));

if (strlen($nlEmail) > 254 || !filter_var($nlEmail, FILTER_VALIDATE_EMAIL)) {
    apiReply(422, [
        'ok'     => false,
        'status' => 'invalid_email',
        'error'  => $nlLang === 'fr'
            ? 'Veuillez saisir une adresse e-mail valide.'
            : 'Please enter a valid email address.',
    ]);
}

if (listmonkEnabled()) {
    $nlUser = kcIsLoggedIn() ? kcUser() : [];
    $isOwnAccount = $nlUser !== []
        && ($useAccount || strcasecmp($nlEmail, (string)($nlUser['email'] ?? '')) === 0);
    // Mark cooldown BEFORE calling listmonkSubscribe(): listmonkRequest() releases the PHP
    // session lock via session_write_close(), which would make post-call writes a silent no-op.
    // This also enforces cooldown on `blocklisted` responses.
    spaSiteMarkCooldown('newsletter');
    $nlResult = listmonkSubscribe(
        $nlEmail,
        ($isOwnAccount ? ($nlUser['username'] ?? '') : '') ?: (string)strstr($nlEmail, '@', true),
        $nlLang,
        array_filter([
            'lang'          => $nlLang,
            'lang_source'   => 'website',
            'source'        => 'website_home',
            'keycloak_id'   => $isOwnAccount ? (string)($nlUser['sub'] ?? '') : '',
            'subscribed_at' => gmdate('Y-m-d'),
        ]),
        $doubleOptIn
    );
    // In opt-in double opt-in mode, normalize unauthenticated replies to avoid email enumeration.
    if ($doubleOptIn && !$isOwnAccount && in_array($nlResult, ['pending', 'subscribed', 'already', 'blocklisted'], true)) {
        apiReply(200, [
            'ok'      => true,
            'status'  => 'pending',
            'message' => $statusMessages['pending'],
        ]);
    }
    if (isset($statusMessages[$nlResult])) {
        apiReply(200, [
            'ok'      => true,
            'status'  => $nlResult,
            'message' => $statusMessages[$nlResult],
        ]);
    }
    if ($nlResult === 'blocklisted') {
        apiReply(403, [
            'ok'     => false,
            'status' => 'blocklisted',
            'error'  => $nlLang === 'fr'
                ? 'Cette adresse ne peut pas être inscrite. Contactez-nous s\'il s\'agit d\'une erreur.'
                : 'This address cannot be subscribed. Contact us if this is a mistake.',
        ]);
    }
    apiReply(502, [
        'ok'     => false,
        'status' => 'error',
        'error'  => $nlLang === 'fr'
            ? 'Le service de newsletter n\'a pas répondu. Réessayez plus tard.'
            : 'The newsletter service did not answer. Please try again later.',
    ]);
}

$nlStmt = getDB()->prepare(q("INSERT IGNORE INTO {newsletter_sub} (email) VALUES (:email)"));
$nlStmt->execute([':email' => $nlEmail]);
$status = $nlStmt->rowCount() > 0 ? 'subscribed' : 'already';
spaSiteMarkCooldown('newsletter');
apiReply(200, [
    'ok'      => true,
    'status'  => $status,
    'message' => $statusMessages[$status],
]);
