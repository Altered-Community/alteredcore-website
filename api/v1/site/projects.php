<?php
require_once __DIR__ . '/_helpers.php';
initLang();

$uiLang = getUiLang();

$isHttpUrl = static function (string $url): bool {
    if ($url === '' || !filter_var($url, FILTER_VALIDATE_URL)) {
        return false;
    }
    $scheme = strtolower((string)parse_url($url, PHP_URL_SCHEME));
    return in_array($scheme, ['http', 'https'], true);
};

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $in = spaSiteReadInput();
    if (!empty($in['_hp'])) {
        apiReply(200, ['ok' => true]);
    }
    $cooldown = spaSiteCooldownRemaining('projects', 60);
    if ($cooldown > 0) {
        apiReply(429, [
            'ok'              => false,
            'error'           => $uiLang === 'fr'
                ? 'Veuillez patienter avant de soumettre un autre projet.'
                : 'Please wait before submitting another project.',
            'waitSecondsLeft' => $cooldown,
        ], ['Retry-After: ' . $cooldown]);
    }
    $pTitle = trim(spaSiteStr($in['title'] ?? $in['p_title'] ?? ''));
    $pUrl = trim(spaSiteStr($in['url'] ?? $in['p_url'] ?? ''));
    $pDesc = trim(spaSiteStr($in['description'] ?? $in['p_desc'] ?? ''));
    $pContact = trim(spaSiteStr($in['contact'] ?? $in['p_contact'] ?? ''));
    $pScreenshot = trim(spaSiteStr($in['screenshot'] ?? $in['p_screenshot'] ?? ''));

    $errors = [];
    if ($pTitle === '' || mb_strlen($pTitle) > 200) {
        $errors[] = $uiLang === 'fr' ? 'Le nom du projet est requis (200 caractères max).' : 'Project name is required (max 200 characters).';
    }
    if (mb_strlen($pDesc) > 4000) {
        $errors[] = $uiLang === 'fr' ? 'La description ne doit pas dépasser 4000 caractères.' : 'Description must not exceed 4000 characters.';
    }
    if (mb_strlen($pUrl) > 500 || !$isHttpUrl($pUrl)) {
        $errors[] = $uiLang === 'fr' ? 'Une URL http(s) valide est requise (500 caractères max).' : 'A valid http(s) URL is required (max 500 characters).';
    }
    if ($pContact === '' || mb_strlen($pContact) > 200) {
        $errors[] = $uiLang === 'fr' ? 'Veuillez indiquer un moyen de vous contacter (200 caractères max).' : 'Please tell us how to reach you (max 200 characters).';
    }
    if ($pScreenshot !== '' && (mb_strlen($pScreenshot) > 500 || !$isHttpUrl($pScreenshot))) {
        $errors[] = $uiLang === 'fr' ? 'L\'URL de la capture d\'écran n\'est pas valide (500 caractères max).' : 'The screenshot URL is not valid (max 500 characters).';
    }

    if ($errors) {
        apiReply(422, ['ok' => false, 'error' => $errors[0], 'errors' => $errors]);
    }

    try {
        getDB()->prepare(q(
            "INSERT INTO {projects} (title, description, url, image, submitted_by, source, is_approved, is_visible)
             VALUES (:title, :desc, :url, :image, :contact, 'user', 0, 0)"
        ))->execute([
            ':title'   => $pTitle,
            ':desc'    => $pDesc !== '' ? $pDesc : null,
            ':url'     => $pUrl,
            ':image'   => $pScreenshot !== '' ? $pScreenshot : null,
            ':contact' => $pContact,
        ]);
        spaSiteMarkCooldown('projects');
        apiReply(201, ['ok' => true]);
    } catch (Exception $e) {
        apiReply(500, ['ok' => false, 'error' => 'An error occurred. Please try again.']);
    }
}

if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

$projectCats = [];
try {
    $projectCats = array_map(
        static fn(array $pc): array => [
            'id'   => (int)($pc['id'] ?? 0),
            'slug' => (string)($pc['slug'] ?? ''),
            'name' => (string)($pc['name'] ?? ''),
        ],
        getProjectCategories()
    );
} catch (Exception $e) {
    error_log('[projects] failed to load project categories: ' . $e->getMessage());
}

$catSlug = trim(spaSiteStr($_GET['cat'] ?? ''));
$activeCatId = null;
foreach ($projectCats as $pc) {
    if ($pc['slug'] === $catSlug) {
        $activeCatId = $pc['id'];
        break;
    }
}

$projects = [];
try {
    $db = getDB();
    $colName = 'name_' . $uiLang;
    $where = 'WHERE p.is_approved = 1 AND p.is_visible = 1 AND (c.is_hidden = 0 OR c.id IS NULL)';
    $params = [];
    if ($activeCatId !== null) {
        $where .= ' AND p.category_id = :cat';
        $params[':cat'] = $activeCatId;
    }
    $maskSubmittedBy = static function (string $value, string $source): string {
        // User-submitted projects store private contact info in submitted_by; never publish it.
        if ($source === 'user' || $value === '') {
            return '';
        }
        // Suppress emails / @handles, legacy Discord tags (user#1234), URLs, explicit contact labels, and phone numbers.
        if (strpos($value, '@') !== false
            || preg_match('/#\d{4}\b/', $value) === 1
            || preg_match('#(?:https?://|www\.|t\.me/|discord\.gg/)#i', $value) === 1
            || preg_match('/\b(?:discord|telegram|whatsapp|e-?mail|mail|tel|phone|contact)\s*[:\-]/i', $value) === 1
        ) {
            return '';
        }
        $digitsOnly = (string)preg_replace('/\D+/', '', $value);
        if (strlen($digitsOnly) >= 6) {
            return '';
        }
        return $value;
    };

    $stmt = $db->prepare(q(
        "SELECT p.id, p.title, p.description, p.url, p.image, p.submitted_by, p.source,
                c.{$colName} AS category_name, c.slug AS category_slug
         FROM {projects} p
         LEFT JOIN {project_categories} c ON c.id = p.category_id
         {$where}
         ORDER BY p.sort_order ASC, p.created_at ASC"
    ));
    $stmt->execute($params);
    foreach ($stmt->fetchAll() as $p) {
        $rawUrl = (string)($p['url'] ?? '');
        $rawSubmitted = trim((string)($p['submitted_by'] ?? ''));
        $rawSource = strtolower(trim((string)($p['source'] ?? '')));
        $projects[] = [
            'id'           => (int)($p['id'] ?? 0),
            'title'        => (string)($p['title'] ?? ''),
            'description'  => (string)($p['description'] ?? ''),
            'url'          => $isHttpUrl($rawUrl) ? $rawUrl : '',
            'imageUrl'     => !empty($p['image']) ? assetUrl((string)$p['image']) : null,
            // Never expose private contact info collected via public project submissions.
            'submittedBy'  => $maskSubmittedBy($rawSubmitted, $rawSource),
            'categoryName' => (string)($p['category_name'] ?? ''),
            'categorySlug' => (string)($p['category_slug'] ?? ''),
        ];
    }
} catch (Exception $e) {
    error_log('[projects] failed to load projects: ' . $e->getMessage());
}

apiReply(200, [
    'categories' => $projectCats,
    'activeCat'  => $catSlug,
    'projects'   => $projects,
]);
