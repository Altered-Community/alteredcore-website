<?php
// Regression tests for PHP BFF site endpoints and feature APIs:
// - account.php: plain dsMaskEmail (no HTML), emailFull exposure, no duplicate {users} query
// - home.php / news.php / _helpers.php: post-response RSS auto-refresh
// - newsletter.php: SHOW_NEWSLETTER guard + deduplicated FR/EN messages
// - page.php: draft visibility respects !saIsPreviewingGroup()
// - projects.php: single deduplicated SELECT, no unused $lang
// - feedback.php: free-text link up to 500 chars (deck ID / card ref / URL), Markdown escaping, named AcHttpRequest args + releaseSessionLock: true
// - features/events/api/state.php: BGA allow_undo, game_duration, progress, status fields
// - features/tournaments/inc/functions.php & detail.php: hero field, authExpired -> 401 + X-Ac-Auth-State, upstream errors -> 502/503
// - features/deck-vote/api/state.php: localized FR/EN tier labels matching preprod
// - features/cards/includes/favorites.php: English-only comments/docblocks

if (!defined('BASE_URL')) {
    define('BASE_URL', '');
}
if (!defined('DEFAULT_LANG')) {
    define('DEFAULT_LANG', 'en');
}
if (!defined('SITE_NAME')) {
    define('SITE_NAME', 'AlteredCore');
}

require_once __DIR__ . '/../design-system/php/ui.php';
require_once __DIR__ . '/../includes/service-client.php';
require_once __DIR__ . '/../api/v1/site/_helpers.php';
require_once __DIR__ . '/../features/tournaments/inc/functions.php';

$rootDir = dirname(__DIR__);

/**
 * Execute an endpoint script inside an isolated PHP subprocess with custom stubs.
 * The stub defines `apiReply` / `apiAuthExpiredReply` (capturing status, headers, body).
 *
 * @return array{exitCode: int, stdout: string, stderr: string, reply: ?array}
 */
$runEndpoint = static function (string $setupPhp, string $endpointRelPath) use ($rootDir): array {
    $absEndpoint = $rootDir . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $endpointRelPath);
    $marker = '__AC_REPLY_JSON__';
    $script = <<<'PHP'
<?php
$__acReplyMarker = %s;
$__acCaptured = null;
function apiReply(int $status, array $body, array $headers = []): void {
    global $__acReplyMarker;
    echo $__acReplyMarker . json_encode(['status' => $status, 'body' => $body, 'headers' => $headers], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit(0);
}
function apiAuthExpiredReply(array $body = ['error' => 'Unauthorized']): void {
    apiReply(401, $body, ['X-Ac-Auth-State: unauthenticated']);
}
%s
require %s;
PHP;
    $code = sprintf(
        $script,
        var_export($marker, true),
        $setupPhp,
        var_export($absEndpoint, true)
    );

    $tmpFile = tempnam(sys_get_temp_dir(), 'ac-bff-test-');
    file_put_contents($tmpFile, $code);

    $descriptors = [
        0 => ['pipe', 'r'],
        1 => ['pipe', 'w'],
        2 => ['pipe', 'w'],
    ];
    $loadedIni = php_ini_loaded_file();
    $cmd = [PHP_BINARY];
    if (is_string($loadedIni) && $loadedIni !== '') {
        $cmd[] = '-c';
        $cmd[] = $loadedIni;
    }
    $cmd[] = '-d';
    $cmd[] = 'date.timezone=' . date_default_timezone_get();
    $cmd[] = $tmpFile;
    $proc = proc_open($cmd, $descriptors, $pipes);
    fclose($pipes[0]);
    $stdout = (string)stream_get_contents($pipes[1]);
    $stderr = (string)stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    $exitCode = proc_close($proc);
    @unlink($tmpFile);

    $reply = null;
    $pos = strpos($stdout, $marker);
    if ($pos !== false) {
        $json = substr($stdout, $pos + strlen($marker));
        $decoded = json_decode($json, true);
        if (is_array($decoded)) {
            $reply = $decoded;
        }
    }

    return [
        'exitCode' => $exitCode,
        'stdout'   => $stdout,
        'stderr'   => $stderr,
        'reply'    => $reply,
    ];
};

// ── 1. dsMaskEmail & api/v1/site/account.php ──────────────────────────────────

assertSame('c•••@gmail.com', dsMaskEmail('camille@gmail.com'), 'dsMaskEmail returns plain masked email without HTML');
assertSame(dsMaskEmail('camille@gmail.com'), strip_tags(dsMaskEmail('camille@gmail.com')), 'dsMaskEmail has no HTML tags');

$accountStubBase = <<<'PHP'
define('BASE_URL', '');
define('DEFAULT_LANG', 'en');
define('KC_URL', 'https://auth.example.test');
define('KC_REALM', 'altered');
define('LISTMONK_URL', '');
require_once %s . '/design-system/php/ui.php';
function initLang(): void {}
function getUiLang(): string { return 'fr'; }
function getLang(): string { return 'fr'; }
function q(string $sql): string { return $sql; }
function kcCurrentUserId(): int { return 42; }
function kcUser(): array { return ['username' => 'camille', 'email' => '', 'sub' => 'kc-42']; }
function apiJsonBody(): array { return $GLOBALS['__jsonBody'] ?? []; }
function clearAuthSession(): void {}
class FakeAccountStmt {
    private $row;
    public function __construct($row) { $this->row = $row; }
    public function execute(array $params = []): bool { return true; }
    public function fetch() { return $this->row; }
    public function fetchColumn() { return is_array($this->row) ? ($this->row['email'] ?? $this->row['lang_pref'] ?? '') : ''; }
}
class FakeAccountDb {
    public array $queries = [];
    public function prepare(string $sql): FakeAccountStmt {
        $this->queries[] = $sql;
        return new FakeAccountStmt([
            'username'       => 'camille',
            'email'          => 'camille@gmail.com',
            'lang_pref'      => 'fr',
            'kc_sub'         => 'kc-42',
            'admin_username' => null,
            'created_at'     => '2025-03-10 12:00:00',
        ]);
    }
}
$GLOBALS['__fakeDb'] = new FakeAccountDb();
function getDB(): FakeAccountDb { return $GLOBALS['__fakeDb']; }
PHP;
$accountStubBase = sprintf($accountStubBase, var_export($rootDir, true));

// 1a. GET /api/v1/site/account: plain emailMasked, emailFull, newsletter.emailMasked/emailFull, single {users} query
$accountGet = $runEndpoint(
    $accountStubBase . "\n" . '$_SERVER["REQUEST_METHOD"] = "GET";' . "\n"
    . 'register_shutdown_function(static function (): void { fwrite(STDERR, "QUERIES=" . count($GLOBALS["__fakeDb"]->queries) . "\n"); });',
    'api/v1/site/account.php'
);
assertSame(200, $accountGet['reply']['status'] ?? null, 'account GET returns 200');
$accBody = $accountGet['reply']['body'] ?? [];
assertSame('c•••@gmail.com', $accBody['emailMasked'] ?? null, 'account emailMasked uses plain dsMaskEmail (no HTML span)');
assertSame('camille@gmail.com', $accBody['emailFull'] ?? null, 'account emailFull returns raw DB fallback email');
assertSame('c•••@gmail.com', $accBody['newsletter']['emailMasked'] ?? null, 'account newsletter.emailMasked uses plain dsMaskEmail');
assertSame('camille@gmail.com', $accBody['newsletter']['emailFull'] ?? null, 'account newsletter.emailFull returns raw account email');
assertTrue(str_contains($accountGet['stderr'], 'QUERIES=1'), 'account GET queries {users} only once (no duplicate email query)');

// 1b. POST save_preferences does not run a SELECT email query on {users}
$accountSavePref = $runEndpoint(
    $accountStubBase . "\n" . '$_SERVER["REQUEST_METHOD"] = "POST"; $GLOBALS["__jsonBody"] = ["action" => "save_preferences", "lang_pref" => "fr"];' . "\n"
    . 'register_shutdown_function(static function (): void { fwrite(STDERR, "SQL=" . implode("|", $GLOBALS["__fakeDb"]->queries) . "\n"); });',
    'api/v1/site/account.php'
);
assertSame(200, $accountSavePref['reply']['status'] ?? null, 'account POST save_preferences returns 200');
assertSame(false, str_contains($accountSavePref['stderr'], 'SELECT email'), 'account POST save_preferences skips unnecessary SELECT email query');

// ── 2. RSS auto-refresh in home.php, news.php, _helpers.php ───────────────────

assertTrue(function_exists('spaReplyAndRefreshRss'), 'spaReplyAndRefreshRss helper is defined in api/v1/site/_helpers.php');

$rssLogFile = tempnam(sys_get_temp_dir(), 'ac-rss-log-');
$homeRssSetup = sprintf(<<<'PHP'
define('BASE_URL', '');
define('HOME_NEWS_COUNT', 6);
define('NEWS_PER_ROW', 3);
define('SHOW_NEWSLETTER', true);
define('SITE_NAME', 'AlteredCore');
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function getBanner(): array { return ['title' => 'Hi', 'subtitle' => 'Sub', 'btn_label' => '', 'btn_url' => '', 'bg_image' => '']; }
function getAnnouncement(string $lang): ?array { return null; }
function getNewsList(int $limit = 0, ?int $cat = null, int $offset = 0): array { return []; }
function getSetting(string $k, string $d = ''): string { return $d; }
function kcIsLoggedIn(): bool { return false; }
function kcUser(): array { return []; }
class FeaturePolicy {
    public static function current(): self { return new self(); }
    public function sanitizeBanner(array $b): array { return $b; }
    public function sanitizeAnnouncement(?array $a): ?array { return $a; }
    public function isUrlBlocked(string $u): bool { return false; }
    public function sanitizeHtmlLinks(string $h): string { return $h; }
}
function getRssFeedsNeedingRefresh(): array { return [['id' => 7], ['id' => 11]]; }
function fetchRssFeed(int $id): bool {
    file_put_contents(%s, $id . "\n", FILE_APPEND);
    return true;
}
PHP, var_export($rssLogFile, true));

$homeRssRun = $runEndpoint($homeRssSetup, 'api/v1/site/home.php');
$homeJson = json_decode($homeRssRun['stdout'], true);
assertTrue(is_array($homeJson) && isset($homeJson['banner']), 'home.php outputs valid JSON payload when RSS feeds need refresh');
assertSame("7\n11\n", (string)file_get_contents($rssLogFile), 'home.php refreshes all stale RSS feeds after sending response');
@unlink($rssLogFile);

$rssLogFile2 = tempnam(sys_get_temp_dir(), 'ac-rss-log2-');
$newsRssSetup = sprintf(<<<'PHP'
define('BASE_URL', '');
define('NEWS_PER_PAGE', 9);
define('NEWS_PER_ROW', 3);
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function getCategories(): array { return []; }
function getNewsList(int $limit = 0, ?int $cat = null, int $offset = 0): array { return []; }
function countNews(?int $cat = null): int { return 0; }
function getRssFeedsNeedingRefresh(): array { return [['id' => 23]]; }
function fetchRssFeed(int $id): bool {
    file_put_contents(%s, $id . "\n", FILE_APPEND);
    return true;
}
PHP, var_export($rssLogFile2, true));

$newsRssRun = $runEndpoint($newsRssSetup, 'api/v1/site/news.php');
$newsJson = json_decode($newsRssRun['stdout'], true);
assertTrue(is_array($newsJson) && isset($newsJson['items']), 'news.php outputs valid JSON payload when RSS feeds need refresh');
assertSame("23\n", (string)file_get_contents($rssLogFile2), 'news.php refreshes stale RSS feeds after sending response');
@unlink($rssLogFile2);

// ── 3. api/v1/site/newsletter.php SHOW_NEWSLETTER guard & deduplication ───────

$nlDisabled = $runEndpoint(<<<'PHP'
define('SHOW_NEWSLETTER', false);
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function apiJsonBody(): array { return ['email' => 'player@example.com']; }
PHP, 'api/v1/site/newsletter.php');
assertTrue(
    in_array($nlDisabled['reply']['status'] ?? null, [403, 404], true),
    'newsletter.php rejects requests with 403/404 when SHOW_NEWSLETTER is false'
);
assertSame(false, $nlDisabled['reply']['body']['ok'] ?? null, 'newsletter.php disabled reply has ok=false');

$nlEnabled = $runEndpoint(<<<'PHP'
define('SHOW_NEWSLETTER', true);
define('LISTMONK_URL', '');
function initLang(): void {}
function getUiLang(): string { return 'fr'; }
function kcIsLoggedIn(): bool { return false; }
function apiJsonBody(): array { return ['email' => 'player@example.com']; }
function q(string $sql): string { return $sql; }
class FakeNlStmt {
    public function execute(array $p = []): bool { return true; }
    public function rowCount(): int { return 1; }
}
class FakeNlDb {
    public function prepare(string $sql): FakeNlStmt { return new FakeNlStmt(); }
}
function getDB(): FakeNlDb { return new FakeNlDb(); }
PHP, 'api/v1/site/newsletter.php');
assertSame(200, $nlEnabled['reply']['status'] ?? null, 'newsletter.php succeeds when SHOW_NEWSLETTER is true');
assertSame('subscribed', $nlEnabled['reply']['body']['status'] ?? null, 'newsletter.php returns subscribed status');
assertSame('Inscription confirmée, merci !', $nlEnabled['reply']['body']['message'] ?? null, 'newsletter.php returns FR confirmation message');

$nlSrc = (string)file_get_contents($rootDir . '/api/v1/site/newsletter.php');
assertSame(1, substr_count($nlSrc, 'Subscription confirmed, thank you!'), 'newsletter.php deduplicates confirmation message');
assertSame(1, substr_count($nlSrc, 'This email is already subscribed.'), 'newsletter.php deduplicates already-subscribed message');

// ── 4. api/v1/site/page.php draft visibility under group preview ──────────────

$pageStub = static fn(bool $isAdmin, bool $isPreviewing): string => sprintf(<<<'PHP'
$_GET['slug'] = 'draft-page';
function initLang(): void {}
function getLang(): string { return 'en'; }
function getUiLang(): string { return 'en'; }
function q(string $sql): string { return $sql; }
function canViewAdminPanel(): bool { return %s; }
function saIsPreviewingGroup(): bool { return %s; }
class FakePageStmt {
    public function execute(array $p = []): bool { return true; }
    public function fetch() {
        return ['title_en' => 'Secret Draft', 'title_fr' => 'Brouillon', 'content_en' => '<p>Hello</p>', 'content_fr' => '', 'is_visible' => 0];
    }
}
class FakePageDb {
    public function prepare(string $sql): FakePageStmt { return new FakePageStmt(); }
}
function getDB(): FakePageDb { return new FakePageDb(); }
PHP, $isAdmin ? 'true' : 'false', $isPreviewing ? 'true' : 'false');

$pageAdmin = $runEndpoint($pageStub(true, false), 'api/v1/site/page.php');
assertSame(200, $pageAdmin['reply']['status'] ?? null, 'page.php allows real admin to view is_visible=0 draft');
assertSame(false, $pageAdmin['reply']['body']['allowScripts'] ?? null, 'page.php defaults allowScripts to false when column omitted/0');

$pageScriptsStub = static fn(string $slug, int $allowScripts): string => sprintf(<<<'PHP'
$_GET['slug'] = %s;
function initLang(): void {}
function getLang(): string { return 'en'; }
function getUiLang(): string { return 'en'; }
function getSetting(string $k): string { return '<p>Privacy</p>'; }
function q(string $sql): string { return $sql; }
function canViewAdminPanelEffective(): bool { return false; }
class FakePageScriptStmt {
    public function execute(array $p = []): bool { return true; }
    public function fetch() {
        return ['title_en' => 'Interactive', 'title_fr' => 'Interactif', 'content_en' => '<p>Chart</p>', 'content_fr' => '', 'is_visible' => 1, 'allow_scripts' => %d];
    }
}
class FakePageScriptDb {
    public function prepare(string $sql): FakePageScriptStmt { return new FakePageScriptStmt(); }
}
function getDB(): FakePageScriptDb { return new FakePageScriptDb(); }
PHP, var_export($slug, true), $allowScripts);

assertSame(true, $runEndpoint($pageScriptsStub('format-contest-2026-vote', 1), 'api/v1/site/page.php')['reply']['body']['allowScripts'] ?? null, 'page.php emits allowScripts=true when DB allow_scripts=1');
assertSame(false, $runEndpoint($pageScriptsStub('faq', 0), 'api/v1/site/page.php')['reply']['body']['allowScripts'] ?? null, 'page.php emits allowScripts=false when DB allow_scripts=0');
assertSame(null, $runEndpoint($pageScriptsStub('privacy', 1), 'api/v1/site/page.php')['reply']['body']['allowScripts'] ?? null, 'page.php never enables allowScripts on privacy page');

$pageEditSrc = (string)file_get_contents($rootDir . '/admin/page-edit.php');
assertTrue(str_contains($pageEditSrc, "\$allowScript = (\$slug !== 'privacy' && \$allowScripts === 1);"), 'admin/page-edit.php strips scripts when allow_scripts toggle is unchecked');

foreach (['includes/header.php', 'includes/functions.php'] as $themeFile) {
    $themeSrc = (string)file_get_contents($rootDir . '/' . $themeFile);
    assertTrue(str_contains($themeSrc, "localStorage.getItem('acTheme')"), "{$themeFile} syncs dark/light theme from localStorage acTheme");
}

$boosters204Stub = <<<'PHP'
define('KC_URL', 'https://kc.example.test');
define('BASE_URL', '');
function kcCurrentUserId(): int { return 7; }
function apiServiceUrl(string $s): string { return 'https://ownership.example.test'; }
class AcHttpRequest {
    public static function json(string $m, string $u, $b, ?int $uid = null): self { return new self(); }
}
class FakeResp204 {
    public int $status = 204;
    public bool $authExpired = false;
    public function isOk(): bool { return true; }
    public function json() { return null; }
}
function acServiceRequest($req): FakeResp204 { return new FakeResp204(); }
PHP;
$boosters204 = $runEndpoint($boosters204Stub, 'features/ownership/api/boosters-list.php');
assertSame(200, $boosters204['reply']['status'] ?? null, 'boosters-list.php returns 200 on upstream 204 No Content');
assertSame([], $boosters204['reply']['body'] ?? null, 'boosters-list.php returns empty array on upstream 204 No Content');

$pagePreview = $runEndpoint($pageStub(true, true), 'api/v1/site/page.php');
assertSame(404, $pagePreview['reply']['status'] ?? null, 'page.php hides is_visible=0 draft when saIsPreviewingGroup() is true');

// ── 5. api/v1/site/projects.php deduplication & hygiene ───────────────────────

$projectsSrc = (string)file_get_contents($rootDir . '/api/v1/site/projects.php');
assertSame(false, str_contains($projectsSrc, '$lang = getLang();'), 'projects.php removes unused $lang variable');
assertSame(1, substr_count($projectsSrc, 'FROM {projects} p'), 'projects.php uses a single deduplicated SELECT query');

$projectsStub = static fn(string $cat): string => sprintf(<<<'PHP'
$_SERVER['REQUEST_METHOD'] = 'GET';
$_GET['cat'] = %s;
define('BASE_URL', '');
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function assetUrl(string $p): string { return '/' . ltrim($p, '/'); }
function q(string $sql): string { return $sql; }
function getProjectCategories(): array {
    return [['id' => 3, 'slug' => 'tools', 'name' => 'Tools']];
}
class FakeProjStmt {
    public array $lastParams = [];
    public function execute(array $params = []): bool {
        $this->lastParams = $params;
        return true;
    }
    public function fetchAll(): array {
        return [[
            'id'            => 10,
            'title'         => 'Deck Tracker',
            'description'   => 'Tracks matches',
            'url'           => 'https://tracker.example.test',
            'image'         => '',
            'submitted_by'  => 'private@example.test',
            'category_name' => 'Tools',
            'category_slug' => 'tools',
        ]];
    }
}
class FakeProjDb {
    public ?FakeProjStmt $stmt = null;
    public function prepare(string $sql): FakeProjStmt {
        $this->stmt = new FakeProjStmt();
        return $this->stmt;
    }
}
$GLOBALS['__projDb'] = new FakeProjDb();
function getDB(): FakeProjDb { return $GLOBALS['__projDb']; }
register_shutdown_function(static function (): void {
    fwrite(STDERR, 'PARAMS=' . json_encode($GLOBALS['__projDb']->stmt?->lastParams) . "\n");
});
PHP, var_export($cat, true));

$projFiltered = $runEndpoint($projectsStub('tools'), 'api/v1/site/projects.php');
assertSame(200, $projFiltered['reply']['status'] ?? null, 'projects.php filtered GET returns 200');
assertSame('', $projFiltered['reply']['body']['projects'][0]['submittedBy'] ?? null, 'projects.php hides email addresses in submittedBy');
assertTrue(str_contains($projFiltered['stderr'], 'PARAMS={":cat":3}'), 'projects.php binds :cat when filtering by category');

$projAll = $runEndpoint($projectsStub(''), 'api/v1/site/projects.php');
assertSame(200, $projAll['reply']['status'] ?? null, 'projects.php unfiltered GET returns 200');
assertTrue(str_contains($projAll['stderr'], 'PARAMS=[]'), 'projects.php executes single query with empty params when unfiltered');

// ── 6. api/v1/site/feedback.php free-text link, Markdown escape & session lock ─

$fbStub = static function (string $link): string {
    return sprintf(<<<'PHP'
define('GITHUB_REPO', 'alteredcore/website');
define('GITHUB_APP_ID', '123');
define('GITHUB_APP_INSTALLATION_ID', '456');
$_SERVER['REQUEST_METHOD'] = 'POST';
$GLOBALS['__jsonBody'] = [
    'type'        => 'bug',
    'service'     => 'deckbuilder',
    'title'       => 'Card count mismatch',
    'description' => 'When I add a unique card the counter stays at zero in my deck.',
    'link'        => %s,
];
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function getSiteName(): string { return 'AlteredCore'; }
function kcUser(): array { return ['sub' => 'kc-1', 'username' => 'alice_test']; }
function kcCurrentUserId(): int { return 1; }
function apiJsonBody(): array { return $GLOBALS['__jsonBody']; }
function q(string $sql): string { return $sql; }
class FakeFbStmt {
    private string $sql;
    public function __construct(string $sql) { $this->sql = $sql; }
    public function execute(array $p = []): bool { return true; }
    public function fetch() { return false; }
    public function rowCount(): int { return 1; }
}
class FakeFbDb {
    public function prepare(string $sql): FakeFbStmt { return new FakeFbStmt($sql); }
}
function getDB(): FakeFbDb { return new FakeFbDb(); }
$res = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
openssl_pkey_export($res, $pem);
define('GITHUB_APP_PRIVATE_KEY', $pem);
require_once %s . '/includes/service-client.php';
$GLOBALS['__capturedRequests'] = [];
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token): AcHttpResponse {
        $GLOBALS['__capturedRequests'][] = [
            'url'                => $req->url,
            'body'               => $req->body,
            'releaseSessionLock' => $req->releaseSessionLock,
        ];
        if (str_contains($req->url, '/access_tokens')) {
            return new AcHttpResponse(201, json_encode(['token' => 'ghs_test']));
        }
        return new AcHttpResponse(201, json_encode(['html_url' => 'https://github.com/alteredcore/website/issues/99']));
    },
    static fn(int $u, bool $f): ?string => null,
    static function (bool $r): void {}
));
register_shutdown_function(static function (): void {
    fwrite(STDERR, 'REQS=' . json_encode($GLOBALS['__capturedRequests']) . "\n");
});
PHP, var_export($link, true), var_export(dirname(__DIR__), true));
};

$fbDeckId = $runEndpoint($fbStub('01J9XYZDECK123'), 'api/v1/site/feedback.php');
assertSame(201, $fbDeckId['reply']['status'] ?? null, 'feedback.php accepts a non-URL deck ID as link');

$fbCardRef = $runEndpoint($fbStub('ALT_CORE_B_AX_01_C'), 'api/v1/site/feedback.php');
assertSame(201, $fbCardRef['reply']['status'] ?? null, 'feedback.php accepts a card reference as link');
if (preg_match('/REQS=(.+)/', $fbCardRef['stderr'], $m)) {
    $reqs = json_decode($m[1], true);
    $issueReq = $reqs[1] ?? null;
    $issuePayload = is_array($issueReq) ? json_decode((string)$issueReq['body'], true) : null;
    assertSame(true, $reqs[0]['releaseSessionLock'] ?? null, 'feedback.php releases session lock on GitHub token request');
    assertSame(true, $issueReq['releaseSessionLock'] ?? null, 'feedback.php releases session lock on GitHub issue request');
    assertTrue(
        is_array($issuePayload) && str_contains((string)$issuePayload['body'], 'ALT\_CORE\_B\_AX\_01\_C'),
        'feedback.php escapes Markdown characters in Related link'
    );
} else {
    assertTrue(false, 'feedback.php captured outbound GitHub requests');
}

$fbMdInject = $runEndpoint($fbStub('[click](https://evil.test) <script>'), 'api/v1/site/feedback.php');
assertSame(201, $fbMdInject['reply']['status'] ?? null, 'feedback.php accepts free-text link with special chars and escapes it');
if (preg_match('/REQS=(.+)/', $fbMdInject['stderr'], $m)) {
    $reqs = json_decode($m[1], true);
    $issuePayload = isset($reqs[1]['body']) ? json_decode((string)$reqs[1]['body'], true) : null;
    assertTrue(
        is_array($issuePayload) && str_contains((string)$issuePayload['body'], '\[click\](https://evil.test) \<script\>'),
        'feedback.php escapes Markdown brackets and HTML angle brackets in Related link'
    );
}

$fbTooLong = $runEndpoint($fbStub(str_repeat('a', 501)), 'api/v1/site/feedback.php');
assertSame(422, $fbTooLong['reply']['status'] ?? null, 'feedback.php rejects link longer than 500 chars');

$fbSrc = (string)file_get_contents($rootDir . '/api/v1/site/feedback.php');
assertTrue(str_contains($fbSrc, 'releaseSessionLock: true'), 'feedback.php uses named argument releaseSessionLock: true');

// ── 7. features/events/api/state.php BGA fields ───────────────────────────────

$eventsSetup = <<<'PHP'
define('BASE_URL', '');
define('RE_TOURNAMENT_BASE_URL', 'https://altered-tournament-tools.com/tournaments/');
function getUiLang(): string { return 'en'; }
function reGetUpcomingTournaments(): ?array { return ['tournaments' => []]; }
function reSearchTournaments(array $p): array { return ['tournaments' => [], 'total' => 0]; }
function reGeocodeCity(string $c): ?array { return null; }
function reFormatDate(string $d, string $l): string { return $d; }
function rePhysStartInstantIso(string $d, string $loc): ?string { return null; }
function rePhysBeginTzCacheBatch(): void {}
function rePhysFlushTzCacheBatch(): void {}
function reFormatTournamentFormat(string $f, string $l): string { return $f; }
function reLoadBgaTournamentsJson(): array {
    return [
        'exported_at' => '2026-12-01T10:00:00Z',
        'tournaments' => [
            [
                'id'                => 777,
                'name'              => 'Winter Cup',
                'championship_name' => 'Altered League',
                'status'            => 'progress',
                'format'            => 'Swiss System',
                'deck_format'       => 'Standard All Uniques',
                'game_mode'         => 'Normal',
                'game_pace'         => 'Turn-Based',
                'max_players'       => 64,
                'allow_undo'        => false,
                'game_duration'     => '3 days / table, 24h / day',
                'progress'          => 0.65,
                'start_date'        => '2099-12-20',
                'start_instant_iso' => '2099-12-20T17:00:00Z',
                'start_has_time'    => true,
                'url'               => 'https://boardgamearena.com/tournament?id=777',
            ],
            [
                'id'                => 778,
                'name'              => 'Open Qualifier',
                'championship_name' => '',
                'status'            => 'register',
                'format'            => 'Round Robin',
                'deck_format'       => 'Frontier',
                'game_mode'         => 'Normal',
                'game_pace'         => 'Real-Time',
                'max_players'       => null,
                'allow_undo'        => null,
                'game_duration'     => null,
                'progress'          => 0.0,
                'start_date'        => '2099-12-25',
                'start_instant_iso' => null,
                'start_has_time'    => false,
                'url'               => 'https://boardgamearena.com/tournament?id=778',
            ],
        ],
    ];
}
function reFilterBgaUpcomingTournaments(array $rows): array { return $rows; }
function reCollectBgaFilterOptions(array $rows): array { return ['formats' => [], 'decks' => [], 'paces' => []]; }
function reLoadFrontierSeasons(): array { return []; }
function reBgaDeckFormatLabel(?string $df): string { return (string)$df; }
function reIsBgaFrontierFormat(?string $df): bool { return false; }
function reFrontierSeasonForDate(string $d, array $s): ?array { return null; }
function reFrontierLogoUrl(): string { return ''; }
function reEventBrandsForJs(): array { return []; }
PHP;
$eventsRun = $runEndpoint($eventsSetup, 'features/events/api/state.php');
assertSame(200, $eventsRun['reply']['status'] ?? null, 'events/api/state.php returns 200');
$bgaRows = $eventsRun['reply']['body']['bga'] ?? [];
assertSame(2, count($bgaRows), 'events/api/state.php returns both BGA rows');
if (count($bgaRows) === 2) {
    assertSame(false, $bgaRows[0]['allow_undo'] ?? 'missing', 'events BGA preserves boolean false for allow_undo');
    assertSame('3 days / table, 24h / day', $bgaRows[0]['game_duration'] ?? null, 'events BGA preserves game_duration string');
    assertSame(0.65, $bgaRows[0]['progress'] ?? null, 'events BGA preserves float progress');
    assertSame('progress', $bgaRows[0]['status'] ?? null, 'events BGA preserves status string');
    assertTrue(array_key_exists('allow_undo', $bgaRows[1]) && $bgaRows[1]['allow_undo'] === null, 'events BGA preserves null allow_undo');
    assertTrue(array_key_exists('game_duration', $bgaRows[1]) && $bgaRows[1]['game_duration'] === null, 'events BGA preserves null game_duration');
    assertTrue($bgaRows[1]['progress'] !== null && (float)$bgaRows[1]['progress'] === 0.0, 'events BGA preserves 0.0 progress without treating as empty');
    assertSame('register', $bgaRows[1]['status'] ?? null, 'events BGA preserves register status');
}

// ── 8. features/tournaments/inc/functions.php & detail.php ────────────────────

if (!defined('TOURNAMENTS_API_URL')) {
    define('TOURNAMENTS_API_URL', 'https://gameapi.example.test');
}

// 8a. trGameApiGet & trFetchLiveTournament propagate authExpired and status
AcServiceClient::setDefault(new AcServiceClient(
    static fn(AcHttpRequest $req, ?string $tok): AcHttpResponse => new AcHttpResponse(401, '{"error":"expired"}', 'application/json', '', true),
    static fn(int $uid, bool $force): ?string => null,
    static function (bool $r): void {}
));
$expiredRes = trGameApiGet('/api/tournaments', 5);
assertSame(false, $expiredRes['ok'], 'trGameApiGet returns ok=false on expired auth');
assertSame(true, $expiredRes['authExpired'] ?? null, 'trGameApiGet propagates authExpired=true');
assertSame(401, $expiredRes['status'] ?? null, 'trGameApiGet propagates status=401');

$expiredLive = trFetchLiveTournament('t-123', 5);
assertSame(false, $expiredLive['ok'], 'trFetchLiveTournament returns ok=false on expired auth');
assertSame(true, $expiredLive['authExpired'] ?? null, 'trFetchLiveTournament propagates authExpired=true');
assertSame(401, $expiredLive['status'] ?? null, 'trFetchLiveTournament propagates status=401');

// 8b. Upstream 500 error propagates status=500 and authExpired=false
AcServiceClient::setDefault(new AcServiceClient(
    static fn(AcHttpRequest $req, ?string $tok): AcHttpResponse => new AcHttpResponse(500, 'Internal Server Error'),
    static fn(int $uid, bool $force): ?string => 'valid-tok',
    static function (bool $r): void {}
));
$errRes = trGameApiGet('/api/tournaments', 5);
assertSame(500, $errRes['status'] ?? null, 'trGameApiGet propagates HTTP 500 status');
assertSame(false, !empty($errRes['authExpired']), 'trGameApiGet does not mark 500 as authExpired');

// 8c. Empty tournaments array returns status=404
AcServiceClient::setDefault(new AcServiceClient(
    static fn(AcHttpRequest $req, ?string $tok): AcHttpResponse => new AcHttpResponse(200, '{"tournaments":[]}'),
    static fn(int $uid, bool $force): ?string => 'valid-tok',
    static function (bool $r): void {}
));
$missingLive = trFetchLiveTournament('no-such-id', 5);
assertSame(false, $missingLive['ok'], 'trFetchLiveTournament fails when tournament absent');
assertSame(404, $missingLive['status'] ?? null, 'trFetchLiveTournament sets status=404 when tournament absent');

AcServiceClient::setDefault(null);

// 8d. features/tournaments/api/detail.php end-to-end (401 authExpired, 502 upstream, 503 unconfigured, 404 not found, 200 with hero)
$trDetailStub = static function (string $apiUrl, string $clientSetupPhp): string {
    return sprintf(<<<'PHP'
define('BASE_URL', '');
define('KC_URL', 'https://auth.example.test');
define('TOURNAMENTS_API_URL', %s);
$_GET['id'] = 't-42';
function kcCurrentUserId(): int { return 9; }
function getUiLang(): string { return 'en'; }
function getSetting(string $k, string $d = ''): string { return $d; }
require_once %s . '/includes/service-client.php';
%s
PHP, var_export($apiUrl, true), var_export(dirname(__DIR__), true), $clientSetupPhp);
};

$trExpired = $runEndpoint(
    $trDetailStub('https://gameapi.example.test', <<<'PHP'
AcServiceClient::setDefault(new AcServiceClient(
    static fn(AcHttpRequest $r, ?string $t): AcHttpResponse => new AcHttpResponse(401, null, '', '', true),
    static fn(int $u, bool $f): ?string => null,
    static function (bool $rel): void {}
));
PHP),
    'features/tournaments/api/detail.php'
);
assertSame(401, $trExpired['reply']['status'] ?? null, 'tournaments/detail returns HTTP 401 when Keycloak session expired');
assertTrue(
    in_array('X-Ac-Auth-State: unauthenticated', $trExpired['reply']['headers'] ?? [], true),
    'tournaments/detail sets X-Ac-Auth-State: unauthenticated on expired session'
);

$trUpstream500 = $runEndpoint(
    $trDetailStub('https://gameapi.example.test', <<<'PHP'
AcServiceClient::setDefault(new AcServiceClient(
    static fn(AcHttpRequest $r, ?string $t): AcHttpResponse => new AcHttpResponse(500, 'boom'),
    static fn(int $u, bool $f): ?string => 'tok',
    static function (bool $rel): void {}
));
PHP),
    'features/tournaments/api/detail.php'
);
assertTrue(
    in_array($trUpstream500['reply']['status'] ?? null, [502, 503], true),
    'tournaments/detail returns 502/503 on upstream GameApi 500 (not 404)'
);
assertTrue(
    str_contains((string)($trUpstream500['reply']['body']['error'] ?? ''), '500'),
    'tournaments/detail surfaces concrete upstream error message'
);

$trUnconfigured = $runEndpoint(
    $trDetailStub('', ''),
    'features/tournaments/api/detail.php'
);
assertTrue(
    in_array($trUnconfigured['reply']['status'] ?? null, [502, 503], true),
    'tournaments/detail returns 502/503 when TOURNAMENTS_API_URL is unconfigured (not 404)'
);

$trNotFound = $runEndpoint(
    $trDetailStub('https://gameapi.example.test', <<<'PHP'
AcServiceClient::setDefault(new AcServiceClient(
    static fn(AcHttpRequest $r, ?string $t): AcHttpResponse => new AcHttpResponse(200, '{"tournaments":[]}'),
    static fn(int $u, bool $f): ?string => 'tok',
    static function (bool $rel): void {}
));
PHP),
    'features/tournaments/api/detail.php'
);
assertSame(404, $trNotFound['reply']['status'] ?? null, 'tournaments/detail returns 404 when tournament genuinely not found');

$trSuccess = $runEndpoint(
    $trDetailStub('https://gameapi.example.test', <<<'PHP'
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $r, ?string $t): AcHttpResponse {
        if (str_contains($r->url, '/players')) {
            return new AcHttpResponse(200, json_encode([
                'players' => [
                    [
                        'bgaUserId' => '101',
                        'bgaName'   => 'Alice',
                        'faction'   => 'OR',
                        'hero'      => 'Sigismar',
                        'wins'      => 5,
                        'losses'    => 1,
                        'decks'     => [],
                    ],
                ],
            ]));
        }
        return new AcHttpResponse(200, json_encode([
            'tournaments' => [
                [
                    'tournamentParentId'   => 't-42',
                    'tournamentParentName' => 'Spring Open',
                    'totalGames'           => 20,
                    'totalPlayers'         => 1,
                    'mode'                 => 'STANDARD',
                ],
            ],
        ]));
    },
    static fn(int $u, bool $f): ?string => 'tok',
    static function (bool $rel): void {}
));
PHP),
    'features/tournaments/api/detail.php'
);
assertSame(200, $trSuccess['reply']['status'] ?? null, 'tournaments/detail returns 200 on success');
assertSame('Sigismar', $trSuccess['reply']['body']['players'][0]['hero'] ?? null, 'tournaments/detail includes hero on serialized player');

// ── 9. features/deck-vote/api/state.php localized tier labels ─────────────────

$voteStub = static fn(string $lang): string => sprintf(<<<'PHP'
function getUiLang(): string { return %s; }
function kcCurrentUserId(): int { return 0; }
function getSetting(string $k, string $d = ''): string { return $d; }
function q(string $sql): string { return $sql; }
class FakeVoteStmt {
    public function fetchAll(): array { return []; }
}
class FakeVoteDb {
    public function query(string $sql): FakeVoteStmt { return new FakeVoteStmt(); }
}
function getDB(): FakeVoteDb { return new FakeVoteDb(); }
class FeaturePolicy {
    public static function current(): self { return new self(); }
    public function isUrlBlocked(string $u): bool { return false; }
}
PHP, var_export($lang, true));

$voteFr = $runEndpoint($voteStub('fr'), 'features/deck-vote/api/state.php');
assertSame(200, $voteFr['reply']['status'] ?? null, 'deck-vote/state returns 200 (fr)');
$frLabels = array_column($voteFr['reply']['body']['tiers'] ?? [], 'label', 'letter');
assertSame(
    ['S' => 'Je le veux', 'A' => 'Très bon', 'B' => 'Correct', 'C' => 'Bof', 'D' => 'Non'],
    $frLabels,
    'deck-vote/state includes exact FR preprod tier labels'
);

$voteEn = $runEndpoint($voteStub('en'), 'features/deck-vote/api/state.php');
assertSame(200, $voteEn['reply']['status'] ?? null, 'deck-vote/state returns 200 (en)');
$enLabels = array_column($voteEn['reply']['body']['tiers'] ?? [], 'label', 'letter');
assertSame(
    ['S' => 'I want it', 'A' => 'Very good', 'B' => 'Fine', 'C' => 'Meh', 'D' => 'No'],
    $enLabels,
    'deck-vote/state includes exact EN preprod tier labels'
);

// ── 10. features/cards/includes/favorites.php English comments ────────────────

$favSrc = (string)file_get_contents($rootDir . '/features/cards/includes/favorites.php');
foreach (['stockées', 'Renvoie', 'Construit', 'Bascule', 'Remplit', 'Vrai si', 'silencieux', 'rareté'] as $frWord) {
    assertSame(false, stripos($favSrc, $frWord) !== false, "favorites.php has no French comment word '{$frWord}'");
}

// ── 11. Keycloak callback error allowlist (prevents ?kc_error= spoofing) ───────

require_once $rootDir . '/includes/func.keycloak.php';
assertSame('access_denied', kcNormalizeCallbackError('access_denied'), 'kcNormalizeCallbackError keeps allowlisted access_denied');
assertSame('session_expired', kcNormalizeCallbackError('  SESSION_EXPIRED '), 'kcNormalizeCallbackError normalizes case and whitespace');
assertSame('auth_failed', kcNormalizeCallbackError('Send your password to evil.example'), 'kcNormalizeCallbackError rejects arbitrary text');
assertSame('auth_failed', kcNormalizeCallbackError(null), 'kcNormalizeCallbackError handles null safely');

$kcCbSrc = (string)file_get_contents($rootDir . '/auth/keycloak-callback.php');
assertTrue(str_contains($kcCbSrc, 'kcNormalizeCallbackError('), 'keycloak-callback.php normalizes ?kc_error= via allowlist');
assertSame(false, str_contains($kcCbSrc, "urlencode(\$_GET['error_description']"), 'keycloak-callback.php does not reflect raw error_description');

// ── 12. deck-vote admin results displays frustrating count ────────────────────

$dcvAdminSrc = (string)file_get_contents($rootDir . '/features/deck-vote/admin/results.php');
assertTrue(str_contains($dcvAdminSrc, 'SUM(frustrating)'), 'deck-vote admin queries frustrating count');
assertTrue(str_contains($dcvAdminSrc, '<th>Frustrating</th>'), 'deck-vote admin renders Frustrating column');

// ── 13. Security & correctness regressions (WPC-007, WPC-008, WPC-009, WPC-011, WPC-014, WPC-029) ──

// 13a. page.php primary branch (canViewAdminPanelEffective) + strict slug rejection
$pageEffStub = static fn(string $slug, bool $effectiveAdmin): string => sprintf(<<<'PHP'
$_GET['slug'] = %s;
function initLang(): void {}
function getLang(): string { return 'en'; }
function getUiLang(): string { return 'en'; }
function q(string $sql): string { return $sql; }
function canViewAdminPanelEffective(): bool { return %s; }
class FakePageEffStmt {
    public function execute(array $p = []): bool { return true; }
    public function fetch() {
        return ['title_en' => 'Secret Draft', 'title_fr' => 'Brouillon', 'content_en' => '<p>Hello</p>', 'content_fr' => '', 'is_visible' => 0];
    }
}
class FakePageEffDb {
    public function prepare(string $sql): FakePageEffStmt { return new FakePageEffStmt(); }
}
function getDB(): FakePageEffDb { return new FakePageEffDb(); }
PHP, var_export($slug, true), $effectiveAdmin ? 'true' : 'false');

assertSame(200, $runEndpoint($pageEffStub('draft-page', true), 'api/v1/site/page.php')['reply']['status'] ?? null, 'page.php primary branch allows draft when canViewAdminPanelEffective()=true');
assertSame(404, $runEndpoint($pageEffStub('draft-page', false), 'api/v1/site/page.php')['reply']['status'] ?? null, 'page.php primary branch hides draft when canViewAdminPanelEffective()=false');
assertSame(404, $runEndpoint($pageEffStub('draft$page', true), 'api/v1/site/page.php')['reply']['status'] ?? null, 'page.php rejects invalid slug characters with 404 instead of stripping');

// 13b. news.php clamps PHP_INT_MAX page without float overflow TypeError
$newsOverflowRun = $runEndpoint(<<<'PHP'
$_GET['page'] = (string)PHP_INT_MAX;
$_GET['q'] = ['array-not-string'];
define('BASE_URL', '');
define('NEWS_PER_PAGE', 9);
define('NEWS_PER_ROW', 3);
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function getCategories(): array { return []; }
function getNewsList(int $limit = 0, ?int $cat = null, int $offset = 0): array { return []; }
function countNews(?int $cat = null): int { return 0; }
function getRssFeedsNeedingRefresh(): array { return []; }
function fetchRssFeed(int $id): bool { return true; }
PHP, 'api/v1/site/news.php');
assertSame(200, $newsOverflowRun['reply']['status'] ?? null, 'news.php handles PHP_INT_MAX page and array q without TypeError');
assertSame(10000, $newsOverflowRun['reply']['body']['page'] ?? null, 'news.php clamps page to 10000');

// 13c. account.php delete_account returns 403 when 0 rows deleted (admin-only account)
$accDelZero = $runEndpoint(<<<'PHP'
define('BASE_URL', '');
define('DEFAULT_LANG', 'en');
define('LISTMONK_URL', '');
$_SERVER['REQUEST_METHOD'] = 'POST';
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function getLang(): string { return 'en'; }
function q(string $sql): string { return $sql; }
function kcCurrentUserId(): int { return 1; }
function kcUser(): array { return ['username' => 'admin', 'email' => '', 'sub' => '']; }
function apiJsonBody(): array { return ['action' => 'delete_account']; }
function clearAuthSession(): void { fwrite(STDERR, "CLEARED\n"); }
class FakeDelZeroStmt {
    public function execute(array $p = []): bool { return true; }
    public function rowCount(): int { return 0; }
}
class FakeDelZeroDb {
    public function prepare(string $sql): FakeDelZeroStmt { return new FakeDelZeroStmt(); }
}
function getDB(): FakeDelZeroDb { return new FakeDelZeroDb(); }
PHP, 'api/v1/site/account.php');
assertSame(403, $accDelZero['reply']['status'] ?? null, 'account.php delete_account returns 403 when 0 rows deleted');
assertSame(false, $accDelZero['reply']['body']['deleted'] ?? null, 'account.php delete_account returns deleted=false when 0 rows deleted');
assertSame(false, str_contains($accDelZero['stderr'], 'CLEARED'), 'account.php does not clear session when delete_account deletes 0 rows');

$accSrc = (string)file_get_contents($rootDir . '/api/v1/site/account.php');
assertTrue(str_contains($accSrc, "'blocklisted' ? 403 : 502"), 'account.php maps blocklisted newsletter subscribe to HTTP 403');

// 13d. newsletter.php and projects.php honeypot _hp silently succeeds without DB writes
$nlHp = $runEndpoint(<<<'PHP'
define('SHOW_NEWSLETTER', true);
define('LISTMONK_URL', '');
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function apiJsonBody(): array { return ['_hp' => 'bot-filled', 'email' => 'not-even-valid']; }
function getDB(): never { throw new RuntimeException('DB should not be called on honeypot'); }
PHP, 'api/v1/site/newsletter.php');
assertSame(200, $nlHp['reply']['status'] ?? null, 'newsletter.php returns 200 on _hp honeypot without DB access');
assertSame(true, $nlHp['reply']['body']['ok'] ?? null, 'newsletter.php honeypot returns ok=true');

$projHp = $runEndpoint(<<<'PHP'
$_SERVER['REQUEST_METHOD'] = 'POST';
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function apiJsonBody(): array { return ['_hp' => 'bot-filled']; }
function getDB(): never { throw new RuntimeException('DB should not be called on honeypot'); }
PHP, 'api/v1/site/projects.php');
assertSame(200, $projHp['reply']['status'] ?? null, 'projects.php returns 200 on _hp honeypot without DB access');
assertSame(true, $projHp['reply']['body']['ok'] ?? null, 'projects.php honeypot returns ok=true');

// 13e. Auth callback/local guards static regression checks
assertTrue(str_contains($kcCbSrc, 'hash_equals('), 'keycloak-callback.php compares OAuth state with hash_equals');
assertSame(false, str_contains($kcCbSrc, 'die('), 'keycloak-callback.php redirects instead of calling die() on errors');
$localLoginSrc = (string)file_get_contents($rootDir . '/auth/local-login.php');
assertTrue(str_contains($localLoginSrc, "hash('sha256', \$token)"), 'auth/local-login.php stores SHA-256 hash of local_remember_token');
$kcGuardPos = strpos($localLoginSrc, "KC_URL !== ''");
$adminQueryPos = strpos($localLoginSrc, 'admin_password_hash');
$regularQueryPos = strpos($localLoginSrc, 'local_password_hash');
assertTrue(
    $kcGuardPos !== false && $adminQueryPos !== false && $regularQueryPos !== false
    && $kcGuardPos > $adminQueryPos && $kcGuardPos < $regularQueryPos,
    'auth/local-login.php blocks regular local accounts in Keycloak mode while keeping break-glass admin_username login'
);
$localRegSrc = (string)file_get_contents($rootDir . '/auth/local-register.php');
assertTrue(str_contains($localRegSrc, "KC_URL !== ''"), 'auth/local-register.php blocks local registration in Keycloak mode');
assertTrue(str_contains($localRegSrc, 'lastInsertId()'), 'auth/local-register.php reads new user id via per-connection lastInsertId()');

// ── 14. Wave 2 regressions (WPC-007, WPC-009, WPC-017, WPC-027, WPC-033, WPF-026) ──

// 14a. WPC-007: IP-scoped login rate limiting helpers + graceful fallback on missing table
require_once $rootDir . '/auth/_local-helpers.php';
if (!function_exists('q')) {
    function q(string $sql): string { return $sql; }
}
assertSame(hash('sha256', '203.0.113.10'), localAuthClientIpHash(' 203.0.113.10 '), 'localAuthClientIpHash hashes trimmed IPv4');
assertSame('', localAuthClientIpHash('   '), 'localAuthClientIpHash returns empty string when blank');

$rlNow = 1700001000;
$rlDb = new class {
    public ?array $row = null;
    public array $recorded = [];
    public function prepare(string $sql): object {
        $self = $this;
        $isSelect = str_starts_with(ltrim($sql), 'SELECT');
        return new class($self, $isSelect) {
            public function __construct(private object $self, private bool $isSelect) {}
            public function execute(array $params = []): bool {
                if (!$this->isSelect) {
                    $this->self->recorded[] = $params;
                }
                return true;
            }
            public function fetch() {
                return $this->self->row ?? false;
            }
        };
    }
};
$rlHash = localAuthClientIpHash('203.0.113.10');
assertSame(0, localAuthIpThrottleCheck($rlDb, $rlHash, $rlNow, 300, 20), 'IP throttle allows when no row exists');
$rlDb->row = ['attempts' => 19, 'window_start' => $rlNow - 50];
assertSame(0, localAuthIpThrottleCheck($rlDb, $rlHash, $rlNow, 300, 20), 'IP throttle allows below threshold');
$rlDb->row = ['attempts' => 20, 'window_start' => $rlNow - 50];
assertSame(250, localAuthIpThrottleCheck($rlDb, $rlHash, $rlNow, 300, 20), 'IP throttle returns Retry-After when threshold reached');
$rlDb->row = ['attempts' => 25, 'window_start' => $rlNow - 301];
assertSame(0, localAuthIpThrottleCheck($rlDb, $rlHash, $rlNow, 300, 20), 'IP throttle resets once window expires');
localAuthIpThrottleRecord($rlDb, $rlHash, $rlNow, 300);
assertSame(1, count($rlDb->recorded), 'IP throttle records failed attempt via prepared upsert');
assertSame($rlHash, $rlDb->recorded[0][':ip'] ?? null, 'IP throttle binds hashed IP (no raw IP)');

$brokenRlDb = new class {
    public function prepare(string $sql): never {
        throw new RuntimeException('Base table login_rate_limit not found');
    }
};
assertSame(0, localAuthIpThrottleCheck($brokenRlDb, $rlHash, $rlNow, 300, 20), 'IP throttle check gracefully falls back to 0 when table missing');
localAuthIpThrottleRecord($brokenRlDb, $rlHash, $rlNow, 300);
assertTrue(true, 'IP throttle record gracefully no-ops when table missing');
assertTrue(
    str_contains($localLoginSrc, 'localAuthIpThrottleCheck(') && str_contains($localLoginSrc, 'localAuthIpThrottleRecord('),
    'auth/local-login.php enforces IP-scoped rate limiting'
);

// 14b. WPC-009: opt-in LISTMONK_DOUBLE_OPT_IN constant (default false; true sends unconfirmed + prevents enumeration)
$nlListmonkStub = static function (bool $doubleOptIn, array $findResults, bool $loggedInOwn = false): string {
    return sprintf(<<<'PHP'
define('SHOW_NEWSLETTER', true);
define('LISTMONK_URL', 'https://listmonk.example.test');
define('LISTMONK_API_USER', 'website');
define('LISTMONK_API_TOKEN', 'secret');
define('LISTMONK_LIST_EN', 1);
define('LISTMONK_LIST_FR', 2);
define('LISTMONK_DOUBLE_OPT_IN', %s);
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function kcIsLoggedIn(): bool { return %s; }
function kcUser(): array { return %s; }
function apiJsonBody(): array { return ['email' => 'alice@example.test']; }
require_once %s . '/includes/service-client.php';
$GLOBALS['__lmReqs'] = [];
$__findResults = %s;
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req, ?string $tok) use ($__findResults): AcHttpResponse {
        $GLOBALS['__lmReqs'][] = ['method' => $req->method, 'url' => $req->url, 'body' => $req->body];
        if ($req->method === 'GET') {
            return new AcHttpResponse(200, json_encode(['data' => ['results' => $__findResults]]));
        }
        return new AcHttpResponse(200, json_encode(['data' => ['id' => 1]]));
    },
    static fn(int $u, bool $f): ?string => null,
    static function (bool $r): void {}
));
register_shutdown_function(static function (): void {
    fwrite(STDERR, 'LM=' . json_encode($GLOBALS['__lmReqs']) . "\n");
});
PHP,
        $doubleOptIn ? 'true' : 'false',
        $loggedInOwn ? 'true' : 'false',
        var_export($loggedInOwn ? ['email' => 'alice@example.test', 'username' => 'alice', 'sub' => 'sub-1'] : [], true),
        var_export(dirname(__DIR__), true),
        var_export($findResults, true)
    );
};

$nlSingle = $runEndpoint($nlListmonkStub(false, []), 'api/v1/site/newsletter.php');
assertSame(200, $nlSingle['reply']['status'] ?? null, 'newsletter single opt-in returns 200');
assertSame('subscribed', $nlSingle['reply']['body']['status'] ?? null, 'newsletter single opt-in returns subscribed');
if (preg_match('/LM=(.+)/', $nlSingle['stderr'], $lm)) {
    $reqs = json_decode($lm[1], true);
    $postBody = json_decode((string)($reqs[1]['body'] ?? ''), true);
    assertSame(true, $postBody['preconfirm_subscriptions'] ?? null, 'single opt-in sets preconfirm_subscriptions=true');
} else {
    assertTrue(false, 'captured Listmonk single opt-in request');
}

$nlDoubleNew = $runEndpoint($nlListmonkStub(true, []), 'api/v1/site/newsletter.php');
assertSame(200, $nlDoubleNew['reply']['status'] ?? null, 'newsletter double opt-in new email returns 200');
assertSame('pending', $nlDoubleNew['reply']['body']['status'] ?? null, 'newsletter double opt-in returns pending');
if (preg_match('/LM=(.+)/', $nlDoubleNew['stderr'], $lm)) {
    $reqs = json_decode($lm[1], true);
    $postBody = json_decode((string)($reqs[1]['body'] ?? ''), true);
    assertSame(false, $postBody['preconfirm_subscriptions'] ?? null, 'double opt-in sets preconfirm_subscriptions=false');
} else {
    assertTrue(false, 'captured Listmonk double opt-in request');
}

$nlDoubleAlready = $runEndpoint($nlListmonkStub(true, [['id' => 9, 'status' => 'enabled', 'lists' => [['id' => 1, 'subscription_status' => 'confirmed']]]]), 'api/v1/site/newsletter.php');
assertSame(200, $nlDoubleAlready['reply']['status'] ?? null, 'newsletter double opt-in normalizes already-subscribed to 200');
assertSame('pending', $nlDoubleAlready['reply']['body']['status'] ?? null, 'newsletter double opt-in hides already status from anonymous callers');
assertSame($nlDoubleNew['reply']['body']['message'] ?? null, $nlDoubleAlready['reply']['body']['message'] ?? null, 'newsletter double opt-in emits uniform copy for new and existing emails');

$nlDoubleBlock = $runEndpoint($nlListmonkStub(true, [['id' => 9, 'status' => 'blocklisted', 'lists' => []]]), 'api/v1/site/newsletter.php');
assertSame(200, $nlDoubleBlock['reply']['status'] ?? null, 'newsletter double opt-in hides blocklisted status from anonymous callers');
assertSame('pending', $nlDoubleBlock['reply']['body']['status'] ?? null, 'newsletter double opt-in returns uniform pending for blocklisted email');

// 14c. WPC-017: docker/stack/mirror-prod.php --mode=auto|api|ssr validation
$mirrorProc = proc_open(
    [PHP_BINARY, $rootDir . '/docker/stack/mirror-prod.php', '--mode=bogus'],
    [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
    $mPipes
);
fclose($mPipes[0]);
stream_get_contents($mPipes[1]);
$mErr = (string)stream_get_contents($mPipes[2]);
fclose($mPipes[1]);
fclose($mPipes[2]);
$mExit = proc_close($mirrorProc);
assertSame(2, $mExit, 'mirror-prod.php rejects invalid --mode with exit code 2 before DB access');
assertTrue(str_contains($mErr, 'invalid --mode'), 'mirror-prod.php explains invalid --mode on stderr');
$mirrorSrc = (string)file_get_contents($rootDir . '/docker/stack/mirror-prod.php');
assertTrue(str_contains($mirrorSrc, '/api/v1/site/bootstrap') && str_contains($mirrorSrc, "['auto', 'api', 'ssr']"), 'mirror-prod.php supports auto|api|ssr modes with site JSON API');

// 14d. WPC-027: plugins-ci.yml expands feature PR scoping while keeping job keys
$ciSrc = (string)file_get_contents($rootDir . '/.github/workflows/plugins-ci.yml');
assertTrue(str_contains($ciSrc, 'cards|rebuilder|ownership'), 'plugins-ci.yml triggers frontend/e2e for cards/rebuilder/ownership changes');
assertTrue(str_contains($ciSrc, 'tests/e2e/admin.spec.ts'), 'plugins-ci.yml triggers tests/e2e/admin.spec.ts for feature admin & card-referential changes');

// 14e. WPC-033: rss.php, offline.php, uploads/.htaccess, Dockerfile, and zero PHP 8.5 no-op close calls
assertTrue(str_contains((string)file_get_contents($rootDir . '/pages/rss.php'), '/pages/rss?lang='), 'pages/rss.php atom:link points to /pages/rss');
assertTrue(str_contains((string)file_get_contents($rootDir . '/offline.php'), 'JSON_HEX_TAG'), 'offline.php encodes inline JSON with JSON_HEX_TAG');
assertTrue(str_contains((string)file_get_contents($rootDir . '/uploads/.htaccess'), 'mod_authz_core.c'), 'uploads/.htaccess guards Apache 2.4 Require all denied');
assertTrue(str_contains((string)file_get_contents($rootDir . '/Dockerfile'), 'sql/migrate.php'), 'Dockerfile comment references sql/migrate.php');

$deprecatedCalls = [];
$phpIter = new RecursiveIteratorIterator(new RecursiveCallbackFilterIterator(
    new RecursiveDirectoryIterator($rootDir, FilesystemIterator::SKIP_DOTS),
    static fn(SplFileInfo $f): bool => !($f->isDir() && in_array($f->getFilename(), ['.git', 'node_modules', 'vendor', 'dist'], true))
));
foreach ($phpIter as $f) {
    if (!$f->isFile() || $f->getExtension() !== 'php') continue;
    $rel = str_replace('\\', '/', substr($f->getPathname(), strlen($rootDir) + 1));
    if ($rel === 'tests/SiteBffRegressionsTest.php') continue;
    $src = (string)file_get_contents($f->getPathname());
    if (preg_match('/\b(curl_close|finfo_close|imagedestroy)\s*\(/', $src, $dm)) {
        $deprecatedCalls[] = $rel . ':' . $dm[1];
    }
}
assertSame([], $deprecatedCalls, 'zero PHP 8.5 deprecated curl_close/finfo_close/imagedestroy calls remain across repo PHP files');

// 14f. WPF-026: 3 legacy admin pages wire visual disabled states to adminCanEdit()
foreach ([
    'features/tournaments/admin/ranking.php',
    'features/deck-vote/admin/results.php',
    'features/events/admin/settings.php',
] as $adminRel) {
    $aSrc = (string)file_get_contents($rootDir . '/' . $adminRel);
    assertTrue(str_contains($aSrc, '$canEdit') && str_contains($aSrc, 'disabled'), "{$adminRel} disables mutation controls when !adminCanEdit()");
}

// 14g. E2E CI regression guards: explicit UI locale on card-detail, context-level SW block in mocks,
// decorative <ac-unique-card> selector and current {J} trigger label in rebuilder E2E.
$cardDetailSpec = (string)file_get_contents($rootDir . '/frontend/e2e/cards/card-detail.spec.ts');
preg_match_all('/page\.goto\(`([^`]+)`\)/', $cardDetailSpec, $cdUrls);
assertTrue(count($cdUrls[1] ?? []) >= 10, 'card-detail.spec.ts has expected page.goto calls');
foreach ($cdUrls[1] ?? [] as $u) {
    assertTrue(str_contains($u, 'lang=fr'), "card-detail.spec.ts sets UI lang=fr on {$u}");
}
$cardsMocksSrc = (string)file_get_contents($rootDir . '/frontend/e2e/cards/mocks.ts');
assertTrue(
    str_contains($cardsMocksSrc, "page.context().route('**/sw.php'"),
    'cards E2E mocks block /sw.php at BrowserContext scope so Service Worker cannot bypass #ac-bootstrap patching'
);
$rebuilderSpec = (string)file_get_contents($rootDir . '/frontend/e2e/rebuilder/rebuilder.spec.ts');
assertTrue(!str_contains($rebuilderSpec, 'Joué de partout'), 'rebuilder.spec.ts does not use stale {J} trigger label');
assertTrue(
    !str_contains($rebuilderSpec, "unique.getByRole('list', { name: 'Puissances' })"),
    'rebuilder.spec.ts does not query aria-hidden decorative <ac-unique-card> via getByRole'
);

// 15. Hardening wave checks (auth, session locks, SW, offline, config, DB timeout, frontier)
assertTrue(str_contains($localLoginSrc, 'AND is_admin = 1'), 'auth/local-login.php checks is_admin = 1 on admin username login');
assertTrue(str_contains($localLoginSrc, 'localAuthIdentifierThrottleKey('), 'auth/local-login.php throttles by IP+identifier');
assertTrue(str_contains($localRegSrc, "GET_LOCK(") && str_contains($localRegSrc, "RELEASE_LOCK("), 'auth/local-register.php serializes registration with GET_LOCK/RELEASE_LOCK');
$localLogoutSrc = (string)file_get_contents($rootDir . '/auth/local-logout.php');
assertTrue(str_contains($localLogoutSrc, "hash('sha256', \$rawRemember)"), 'auth/local-logout.php revokes local_remember token hash when session userId is 0');
assertTrue(str_contains($kcCbSrc, 'session_write_close()') && str_contains($kcCbSrc, 'acCanonicalOrigin()'), 'auth/keycloak-callback.php releases session lock before HTTP calls and uses acCanonicalOrigin()');
$swSrc = (string)file_get_contents($rootDir . '/sw.php');
assertTrue(str_contains($swSrc, "ac-immutable-") && str_contains($swSrc, "KEEP      = [PRECACHE, RUNTIME, IMMUTABLE, CDN]"), 'sw.php uses dedicated IMMUTABLE cache in KEEP');
$swrPos = strpos($swSrc, 'async function staleWhileRevalidate');
$swrBody = $swrPos !== false ? substr($swSrc, $swrPos, 600) : '';
assertTrue(
    $swrPos !== false && strpos($swrBody, 'precache.match(req)') !== false
    && strpos($swrBody, 'cache.match(req)') !== false
    && strpos($swrBody, 'precache.match(req)') < strpos($swrBody, 'cache.match(req)'),
    'sw.php checks PRECACHE before RUNTIME in staleWhileRevalidate'
);
$offlineSrc = (string)file_get_contents($rootDir . '/offline.php');
assertTrue(str_contains($offlineSrc, 'catch (Throwable') && str_contains($offlineSrc, 'getSiteName()'), 'offline.php guards getSiteName() against DB outages');
$configSrc = (string)file_get_contents($rootDir . '/config.php');
assertTrue(str_contains($configSrc, 'Require all denied') && str_contains($configSrc, '.htaccess'), 'config.php creates logs/.htaccess with Require all denied');
$dbSrc = (string)file_get_contents($rootDir . '/includes/db.php');
assertTrue(str_contains($dbSrc, 'PDO::ATTR_TIMEOUT => 5') || preg_match('/PDO::ATTR_TIMEOUT\s*=>\s*5/', $dbSrc) === 1, 'includes/db.php sets PDO::ATTR_TIMEOUT => 5');
$frontierSrc = (string)file_get_contents($rootDir . '/includes/frontier.php');
assertTrue(str_contains($frontierSrc, 'flock(') && str_contains($frontierSrc, 'releaseSessionLock: true'), 'includes/frontier.php uses flock() and releaseSessionLock: true');
assertSame(hash('sha256', 'id:' . hash('sha256', '203.0.113.10') . ':alice@example.com'), localAuthIdentifierThrottleKey(hash('sha256', '203.0.113.10'), '  Alice@Example.com '), 'localAuthIdentifierThrottleKey normalizes identifier case and whitespace');
