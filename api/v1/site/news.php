<?php
require_once __DIR__ . '/_helpers.php';
initLang();

$catId = isset($_GET['cat']) && $_GET['cat'] !== '' ? (int)$_GET['cat'] : null;
$page = max(1, (int)($_GET['page'] ?? $_GET['p'] ?? 1));
$defaultPerPage = defined('NEWS_PER_PAGE') ? (int)NEWS_PER_PAGE : 9;
$perPage = max(1, min(48, (int)($_GET['limit'] ?? $defaultPerPage)));
$search = trim((string)($_GET['q'] ?? ''));

$categories = array_map(
    static fn(array $c): array => [
        'id'   => (int)($c['id'] ?? 0),
        'name' => (string)($c['name'] ?? ''),
    ],
    getCategories()
);

if ($search !== '') {
    $all = getNewsList(500, $catId, 0);
    $needle = mb_strtolower($search);
    $filtered = array_values(array_filter(
        $all,
        static fn(array $n): bool => mb_stripos((string)($n['title'] ?? ''), $needle) !== false
            || mb_stripos((string)($n['excerpt'] ?? ''), $needle) !== false
            || mb_stripos((string)($n['category_name'] ?? ''), $needle) !== false
    ));
    $total = count($filtered);
    $offset = ($page - 1) * $perPage;
    $items = array_map('spaSerializeNewsItem', array_slice($filtered, $offset, $perPage));
} else {
    $offset = ($page - 1) * $perPage;
    $items = array_map('spaSerializeNewsItem', getNewsList($perPage, $catId, $offset));
    $total = countNews($catId);
}

spaReplyAndRefreshRss(200, [
    'items'      => $items,
    'total'      => $total,
    'page'       => $page,
    'perPage'    => $perPage,
    'totalPages' => max(1, (int)ceil($total / $perPage)),
    'perRow'     => defined('NEWS_PER_ROW') ? (int)NEWS_PER_ROW : 3,
    'categories' => $categories,
]);
