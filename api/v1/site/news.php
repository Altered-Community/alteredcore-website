<?php
require_once __DIR__ . '/_helpers.php';
initLang();

$rawCat = $_GET['cat'] ?? '';
$catId = is_scalar($rawCat) && $rawCat !== '' ? (int)$rawCat : null;
$rawPage = $_GET['page'] ?? $_GET['p'] ?? 1;
$page = max(1, min(10000, is_scalar($rawPage) ? (int)$rawPage : 1));
$defaultPerPage = defined('NEWS_PER_PAGE') ? (int)NEWS_PER_PAGE : 9;
$rawLimit = $_GET['limit'] ?? $defaultPerPage;
$perPage = max(1, min(48, is_scalar($rawLimit) ? (int)$rawLimit : $defaultPerPage));
$search = trim(spaSiteStr($_GET['q'] ?? ''));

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
