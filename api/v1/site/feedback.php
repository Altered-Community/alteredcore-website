<?php
require_once __DIR__ . '/_helpers.php';
initLang();

$uiLang = getUiLang();
$kcUser = kcUser();
$kcSub = ($kcUser['sub'] ?? '') !== '' ? (string)$kcUser['sub'] : ('user:' . kcCurrentUserId());
$kcUsername = ($kcUser['username'] ?? '') !== '' ? (string)$kcUser['username'] : $kcSub;

$typeMap = [
    'bug'      => ['gh_label' => 'bug',         'title_prefix' => '[Bug]'],
    'feature'  => ['gh_label' => 'enhancement', 'title_prefix' => '[Feature]'],
    'question' => ['gh_label' => 'question',    'title_prefix' => '[Question]'],
];
$serviceMap = [
    'general'     => ['gh_label' => 'general',     'body_name' => 'Général'],
    'card-search' => ['gh_label' => 'card-search', 'body_name' => 'Recherche de Cartes'],
    'deckbuilder' => ['gh_label' => 'deckbuilder', 'body_name' => 'Deckbuilder'],
    'collection'  => ['gh_label' => 'collection',  'body_name' => 'Collection'],
    'other'       => ['gh_label' => 'other',       'body_name' => 'Autres'],
];

$rateLimitSecs = 600;
$db = getDB();
$rlStmt = $db->prepare(q('SELECT last_at FROM {feedback_rate_limit} WHERE kc_sub = ?'));
$rlStmt->execute([$kcSub]);
$rlRow = $rlStmt->fetch();
$lastAt = $rlRow ? (int)$rlRow['last_at'] : 0;
$elapsed = $lastAt > 0 ? (time() - $lastAt) : PHP_INT_MAX;
$isRateLimited = $elapsed < $rateLimitSecs;
$waitSecondsLeft = $isRateLimited ? ($rateLimitSecs - $elapsed) : 0;

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $in = spaSiteReadInput();
    if (!empty($in['_hp'])) {
        apiReply(200, ['ok' => true, 'issueUrl' => '']);
    }
    if ($isRateLimited) {
        apiReply(429, [
            'ok'              => false,
            'error'           => $uiLang === 'fr'
                ? 'Vous avez soumis trop de demandes récemment. Veuillez patienter avant de réessayer.'
                : 'You have submitted too many requests recently. Please wait before trying again.',
            'waitSecondsLeft' => $waitSecondsLeft,
        ]);
    }

    $type = trim((string)($in['type'] ?? ''));
    $service = trim((string)($in['service'] ?? ''));
    $title = trim((string)($in['title'] ?? ''));
    $desc = trim((string)($in['description'] ?? ''));
    $link = trim((string)($in['link'] ?? ''));

    $errors = [];
    if (!isset($typeMap[$type])) {
        $errors[] = $uiLang === 'fr' ? 'Veuillez sélectionner un type de demande.' : 'Please select a request type.';
    }
    if (!isset($serviceMap[$service])) {
        $errors[] = $uiLang === 'fr' ? 'Veuillez sélectionner un service.' : 'Please select a service.';
    }
    if ($title === '' || mb_strlen($title) < 5 || mb_strlen($title) > 100) {
        $errors[] = $uiLang === 'fr'
            ? 'Le titre doit contenir entre 5 et 100 caractères.'
            : 'Title must be between 5 and 100 characters.';
    }
    if ($desc === '' || mb_strlen($desc) < 20 || mb_strlen($desc) > 5000) {
        $errors[] = $uiLang === 'fr'
            ? 'La description doit contenir entre 20 et 5000 caractères.'
            : 'Description must be between 20 and 5000 characters.';
    }
    if ($link !== '') {
        $linkScheme = strtolower((string)parse_url($link, PHP_URL_SCHEME));
        if (mb_strlen($link) > 500 || !filter_var($link, FILTER_VALIDATE_URL) || !in_array($linkScheme, ['http', 'https'], true)) {
            $errors[] = $uiLang === 'fr'
                ? 'Le lien associé doit être une URL http(s) valide (500 caractères max).'
                : 'Related link must be a valid http(s) URL (max 500 characters).';
        }
    }

    if ($errors) {
        apiReply(422, ['ok' => false, 'error' => $errors[0], 'errors' => $errors]);
    }

    // Atomically reserve the rate-limit slot before calling GitHub to prevent concurrent TOCTOU bypass.
    $now = time();
    $cutoff = $now - $rateLimitSecs;
    $insStmt = $db->prepare(q('INSERT IGNORE INTO {feedback_rate_limit} (kc_sub, last_at) VALUES (?, ?)'));
    $insStmt->execute([$kcSub, $now]);
    $reserved = $insStmt->rowCount() === 1;
    if (!$reserved) {
        $updStmt = $db->prepare(q('UPDATE {feedback_rate_limit} SET last_at = ? WHERE kc_sub = ? AND last_at <= ?'));
        $updStmt->execute([$now, $kcSub, $cutoff]);
        $reserved = $updStmt->rowCount() === 1;
    }
    if (!$reserved) {
        $rlStmt->execute([$kcSub]);
        $curRow = $rlStmt->fetch();
        $curLast = $curRow ? (int)$curRow['last_at'] : $now;
        $rem = max(1, $rateLimitSecs - max(0, $now - $curLast));
        apiReply(429, [
            'ok'              => false,
            'error'           => $uiLang === 'fr'
                ? 'Vous avez soumis trop de demandes récemment. Veuillez patienter avant de réessayer.'
                : 'You have submitted too many requests recently. Please wait before trying again.',
            'waitSecondsLeft' => $rem,
        ]);
    }

    $issueUrl = spaFeedbackCreateGitHubIssue($type, $service, $title, $desc, $link, $typeMap, $serviceMap, $kcUsername);
    if ($issueUrl === null) {
        // Restore previous timestamp (or remove row) so transient upstream errors don't lock the user out.
        if ($lastAt > 0) {
            $db->prepare(q('UPDATE {feedback_rate_limit} SET last_at = ? WHERE kc_sub = ?'))->execute([$lastAt, $kcSub]);
        } else {
            $db->prepare(q('DELETE FROM {feedback_rate_limit} WHERE kc_sub = ?'))->execute([$kcSub]);
        }
        apiReply(502, [
            'ok'    => false,
            'error' => $uiLang === 'fr'
                ? 'Une erreur est survenue lors de la soumission. Veuillez réessayer plus tard.'
                : 'An error occurred while submitting your request. Please try again later.',
        ]);
    }

    apiReply(201, [
        'ok'              => true,
        'issueUrl'        => $issueUrl,
        'waitSecondsLeft' => $rateLimitSecs,
    ]);
}

apiReply(200, [
    'isRateLimited'   => $isRateLimited,
    'waitSecondsLeft' => $waitSecondsLeft,
    'githubRepo'      => defined('GITHUB_REPO') ? (string)GITHUB_REPO : '',
]);

function spaFeedbackGetGitHubToken(): ?string
{
    if (!defined('GITHUB_APP_ID') || !defined('GITHUB_APP_INSTALLATION_ID') || !defined('GITHUB_APP_PRIVATE_KEY') || GITHUB_APP_PRIVATE_KEY === '') {
        return null;
    }
    $key = openssl_pkey_get_private(GITHUB_APP_PRIVATE_KEY);
    if ($key === false) {
        return null;
    }

    $now = time();
    $b64url = static fn(string $s): string => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    $header = $b64url((string)json_encode(['alg' => 'RS256', 'typ' => 'JWT']));
    $payload = $b64url((string)json_encode(['iat' => $now - 60, 'exp' => $now + 300, 'iss' => (int)GITHUB_APP_ID]));

    openssl_sign($header . '.' . $payload, $sig, $key, OPENSSL_ALGO_SHA256);
    $jwt = $header . '.' . $payload . '.' . $b64url($sig);

    $ch = curl_init('https://api.github.com/app/installations/' . GITHUB_APP_INSTALLATION_ID . '/access_tokens');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => '{}',
        CURLOPT_HTTPHEADER     => [
            'Accept: application/vnd.github+json',
            'Authorization: Bearer ' . $jwt,
            'Content-Type: application/json',
            'User-Agent: alteredcore-website',
            'X-GitHub-Api-Version: 2022-11-28',
        ],
        CURLOPT_TIMEOUT        => 10,
    ]);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode !== 201 || $response === false) {
        return null;
    }
    $data = json_decode((string)$response, true);
    return isset($data['token']) ? (string)$data['token'] : null;
}

function spaFeedbackCreateGitHubIssue(
    string $type,
    string $service,
    string $title,
    string $desc,
    string $link,
    array $typeMap,
    array $serviceMap,
    string $username
): ?string {
    if (!defined('GITHUB_REPO')) {
        return null;
    }
    $token = spaFeedbackGetGitHubToken();
    if ($token === null) {
        return null;
    }

    $titlePrefix = $typeMap[$type]['title_prefix'] ?? '[' . $type . ']';
    $serviceBodyName = $serviceMap[$service]['body_name'] ?? $service;

    $bodyParts = [
        '### Service',
        $serviceBodyName,
        '',
        '### Description',
        $desc,
    ];
    if ($link !== '') {
        $bodyParts[] = '';
        $bodyParts[] = '### Related link';
        $bodyParts[] = preg_replace('/([\\\\*_`\[\]<>&|#!])/', '\\\\$1', $link);
    }
    $bodyParts[] = '';
    $bodyParts[] = '---';
    $bodyParts[] = '*Submitted via ' . getSiteName() . ' by ' . preg_replace('/([\\\\*_`\[\]<>&|#!])/', '\\\\$1', $username) . '*';

    $payload = json_encode([
        'title'  => $titlePrefix . ' ' . $title,
        'body'   => implode("\n", $bodyParts),
        'labels' => [$typeMap[$type]['gh_label'], $serviceMap[$service]['gh_label']],
    ]);

    $ch = curl_init('https://api.github.com/repos/' . GITHUB_REPO . '/issues');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $payload,
        CURLOPT_HTTPHEADER     => [
            'Accept: application/vnd.github+json',
            'Authorization: Bearer ' . $token,
            'Content-Type: application/json',
            'User-Agent: alteredcore-website',
            'X-GitHub-Api-Version: 2022-11-28',
        ],
        CURLOPT_TIMEOUT        => 10,
    ]);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode !== 201 || $response === false) {
        return null;
    }

    $data = json_decode((string)$response, true);
    return isset($data['html_url']) ? (string)$data['html_url'] : null;
}
