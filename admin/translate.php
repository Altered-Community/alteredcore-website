<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/functions.php';

header('Content-Type: application/json');

if (!adminCanEdit()) {
    http_response_code(403);
    echo json_encode(['error' => 'Forbidden']);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

if (!csrfValid($_POST['csrf_token'] ?? '')) {
    http_response_code(403);
    echo json_encode(['error' => 'Invalid CSRF token']);
    exit;
}

if (!defined('TRANSLATE_URL') || !defined('TRANSLATE_API_KEY')) {
    http_response_code(503);
    echo json_encode(['error' => 'Translation service not configured']);
    exit;
}

$content = $_POST['content'] ?? '';
$source  = $_POST['source']  ?? '';
$target  = $_POST['target']  ?? '';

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
