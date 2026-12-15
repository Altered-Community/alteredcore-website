<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/functions.php';

header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
header('Content-Type: application/json; charset=UTF-8');

adminSetSection('news');
if (!canViewAdminPanelEffective() || !adminHasSection('news') || (!adminCanCreate() && !adminCanEdit())) {
    http_response_code(403);
    echo json_encode(['error' => 'Forbidden']);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

$csrfToken = is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '';
if (!csrfValid($csrfToken)) {
    http_response_code(403);
    echo json_encode(['error' => 'Invalid CSRF token']);
    exit;
}

if (!defined('TRANSLATE_URL') || !defined('TRANSLATE_API_KEY') || TRANSLATE_URL === '' || TRANSLATE_API_KEY === '') {
    http_response_code(503);
    echo json_encode(['error' => 'Translation service not configured']);
    exit;
}

$content = $_POST['content'] ?? '';
$source  = $_POST['source']  ?? '';
$target  = $_POST['target']  ?? '';
if (!is_string($content) || !is_string($source) || !is_string($target)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid input']);
    exit;
}
if (strlen($content) > 200000) {
    http_response_code(413);
    echo json_encode(['error' => 'Content too large']);
    exit;
}

$allowed = ['en', 'fr'];
if (!in_array($source, $allowed, true) || !in_array($target, $allowed, true) || $source === $target) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid language pair']);
    exit;
}

if (trim($content) === '') {
    echo json_encode(['translated' => '']);
    exit;
}

require_once dirname(__DIR__) . '/includes/service-client.php';

$req = AcHttpRequest::json('POST', TRANSLATE_URL, [
    'q'       => $content,
    'source'  => $source,
    'target'  => $target,
    'format'  => 'html',
    'api_key' => TRANSLATE_API_KEY,
], null, 'application/json', [], 30);
$res = AcServiceClient::default()->send($req);

if ($res->curlError !== '' || $res->body === null || $res->status !== 200) {
    http_response_code(502);
    $decoded = $res->json();
    echo json_encode(['error' => $decoded['error'] ?? 'Translation service unavailable (HTTP ' . $res->status . ')']);
    exit;
}

$data = $res->json();
if (!isset($data['translatedText'])) {
    http_response_code(502);
    echo json_encode(['error' => 'Unexpected response from translation service']);
    exit;
}

echo json_encode(['translated' => $data['translatedText']]);
