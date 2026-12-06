<?php
require_once __DIR__ . '/_helpers.php';
require_once dirname(__DIR__, 3) . '/includes/FeaturePolicy.php';
require_once dirname(__DIR__, 3) . '/includes/service-client.php';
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
    'general' => ['gh_label' => 'general', 'body_name' => 'Général'],
];
$policy = FeaturePolicy::current();
foreach (FeaturePolicy::definitions() as $featureId => $featureDef) {
    if (!$policy->isFeatureActive((string)$featureId)) {
        continue;
    }
    foreach ((array)($featureDef['feedback_services'] ?? []) as $svcKey => $svcMeta) {
        if (is_array($svcMeta) && isset($svcMeta['gh_label'], $svcMeta['body_name'])) {
            $serviceMap[(string)$svcKey] = [
                'gh_label'  => (string)$svcMeta['gh_label'],
                'body_name' => (string)$svcMeta['body_name'],
            ];
        }
    }
}
$serviceMap['other'] = ['gh_label' => 'other', 'body_name' => 'Autres'];

$rateLimitSecs = 600;
$db = getDB();
$rlStmt = $db->prepare(q('SELECT last_at FROM {feedback_rate_limit} WHERE kc_sub = ?'));
$rlStmt->execute([$kcSub]);
$rlRow = $rlStmt->fetch();
$lastAt = $rlRow ? (int)$rlRow['last_at'] : 0;
$elapsed = $lastAt > 0 ? (time() - $lastAt) : PHP_INT_MAX;
$isRateLimited = $elapsed < $rateLimitSecs;
$waitSecondsLeft = $isRateLimited ? ($rateLimitSecs - $elapsed) : 0;

$replyRateLimited = static function (int $waitSecs) use ($uiLang): never {
    apiReply(429, [
        'ok'              => false,
        'error'           => $uiLang === 'fr'
            ? 'Vous avez soumis trop de demandes récemment. Veuillez patienter avant de réessayer.'
            : 'You have submitted too many requests recently. Please wait before trying again.',
        'waitSecondsLeft' => $waitSecs,
    ]);
    exit;
};

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $in = spaSiteReadInput();
    if (!empty($in['_hp'])) {
        apiReply(200, ['ok' => true, 'issueUrl' => '']);
    }
    if ($isRateLimited) {
        $replyRateLimited($waitSecondsLeft);
    }

    $type = trim(spaSiteStr($in['type'] ?? ''));
    $service = trim(spaSiteStr($in['service'] ?? ''));
    $title = trim((string)(preg_replace('/[\r\n]+/', ' ', spaSiteStr($in['title'] ?? '')) ?? ''));
    $desc = trim(spaSiteStr($in['description'] ?? ''));
    $link = trim(spaSiteStr($in['link'] ?? ''));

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
    if ($link !== '' && mb_strlen($link) > 500) {
        $errors[] = $uiLang === 'fr'
            ? 'Le lien ou la référence associé(e) ne doit pas dépasser 500 caractères.'
            : 'Related link or reference must not exceed 500 characters.';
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
        $replyRateLimited($rem);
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
    'services'        => array_keys($serviceMap),
]);

/**
 * Send an authenticated POST to GitHub's REST API (releasing the PHP session lock
 * before blocking I/O) and decode the 201 Created JSON payload (or null on failure).
 *
 * @return ?array<string, mixed>
 */
function spaFeedbackGitHubPost(string $url, string $payload, string $bearer): ?array
{
    $res = acServiceRequest(new AcHttpRequest(
        method: 'POST',
        url: $url,
        headers: [
            'Accept: application/vnd.github+json',
            'Content-Type: application/json',
            'User-Agent: alteredcore-website',
            'X-GitHub-Api-Version: 2022-11-28',
        ],
        body: $payload,
        timeout: 10,
        connectTimeout: 5,
        followLocation: false,
        userId: null,
        bearerToken: $bearer,
        retryOn401: false,
        releaseSessionLock: true,
    ));
    if ($res->status !== 201 || $res->body === null) {
        return null;
    }
    $data = json_decode($res->body, true);
    return is_array($data) ? $data : null;
}

/**
 * Collapse newlines and escape Markdown/HTML meta-characters for GitHub issue bodies.
 */
function spaFeedbackEscapeMarkdown(string $value): string
{
    $singleLine = preg_replace('/[\r\n]+/', ' ', trim($value)) ?? '';
    return (string)preg_replace('/([\\\\*_`\[\]<>&|#!])/', '\\\\$1', $singleLine);
}

function spaFeedbackGetGitHubToken(): ?string
{
    if (!defined('GITHUB_APP_ID') || GITHUB_APP_ID === '' || !defined('GITHUB_APP_INSTALLATION_ID') || GITHUB_APP_INSTALLATION_ID === '' || !defined('GITHUB_APP_PRIVATE_KEY') || GITHUB_APP_PRIVATE_KEY === '') {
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

    if (!openssl_sign($header . '.' . $payload, $sig, $key, OPENSSL_ALGO_SHA256) || !is_string($sig)) {
        return null;
    }
    $jwt = $header . '.' . $payload . '.' . $b64url($sig);

    $data = spaFeedbackGitHubPost(
        'https://api.github.com/app/installations/' . GITHUB_APP_INSTALLATION_ID . '/access_tokens',
        '{}',
        $jwt
    );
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
        $bodyParts[] = spaFeedbackEscapeMarkdown($link);
    }
    $bodyParts[] = '';
    $bodyParts[] = '---';
    $bodyParts[] = '*Submitted via ' . getSiteName() . ' by ' . spaFeedbackEscapeMarkdown($username) . '*';

    $payload = json_encode([
        'title'  => $titlePrefix . ' ' . $title,
        'body'   => implode("\n", $bodyParts),
        'labels' => [$typeMap[$type]['gh_label'], $serviceMap[$service]['gh_label']],
    ]);

    $data = spaFeedbackGitHubPost(
        'https://api.github.com/repos/' . GITHUB_REPO . '/issues',
        (string)$payload,
        $token
    );
    return isset($data['html_url']) ? (string)$data['html_url'] : null;
}
