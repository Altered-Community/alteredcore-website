<?php
require_once dirname(__DIR__, 3) . '/includes/listmonk.php';
require_once __DIR__ . '/_helpers.php';
initLang();

$nlLang = getUiLang();
$in = spaSiteReadInput();
$useAccount = !empty($in['useAccount']) || !empty($in['nl_use_account']);
$nlEmail = $useAccount && kcIsLoggedIn()
    ? (string)(kcUser()['email'] ?? '')
    : trim((string)($in['email'] ?? $in['nl_email'] ?? ''));

if (!filter_var($nlEmail, FILTER_VALIDATE_EMAIL)) {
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
    $nlResult = listmonkSubscribe(
        $nlEmail,
        ($nlUser['username'] ?? '') ?: (string)strstr($nlEmail, '@', true),
        $nlLang,
        array_filter([
            'lang'          => $nlLang,
            'lang_source'   => 'website',
            'source'        => 'website_home',
            'keycloak_id'   => (string)($nlUser['sub'] ?? ''),
            'subscribed_at' => gmdate('Y-m-d'),
        ])
    );
    if ($nlResult === 'subscribed') {
        apiReply(200, [
            'ok'      => true,
            'status'  => 'subscribed',
            'message' => $nlLang === 'fr' ? 'Inscription confirmée, merci !' : 'Subscription confirmed, thank you!',
        ]);
    }
    if ($nlResult === 'already') {
        apiReply(200, [
            'ok'      => true,
            'status'  => 'already',
            'message' => $nlLang === 'fr' ? 'Cette adresse est déjà inscrite.' : 'This email is already subscribed.',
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
$inserted = $nlStmt->rowCount() > 0;
apiReply(200, [
    'ok'      => true,
    'status'  => $inserted ? 'subscribed' : 'already',
    'message' => $inserted
        ? ($nlLang === 'fr' ? 'Inscription confirmée, merci !' : 'Subscription confirmed, thank you!')
        : ($nlLang === 'fr' ? 'Cette adresse est déjà inscrite.' : 'This email is already subscribed.'),
]);
