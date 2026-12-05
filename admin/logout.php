<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/functions.php';
if (session_status() === PHP_SESSION_NONE) session_start();

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    exit;
}

$csrf = (string)($_POST['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (!csrfValid($csrf)) {
    http_response_code(403);
    exit('Invalid form token.');
}

if (!empty($_SESSION['kc_logged_in'])) {
    header('Location: ' . BASE_URL . '/auth/keycloak-logout.php');
    exit;
}

require dirname(__DIR__) . '/auth/local-logout.php';
