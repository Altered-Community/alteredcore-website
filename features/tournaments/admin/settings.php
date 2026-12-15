<?php
// Admin page for features/tournaments settings.
// This file is included inside the admin layout.
require_once __DIR__ . '/../inc/functions.php';

$settingsUrl = BASE_URL . '/admin/feature?section=tournament-settings';
$urlManaged  = trIsApiUrlManagedByConfig();
$keyManaged  = trIsApiKeyManagedByConfig();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $csrfPost = is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '';
    if (!csrfValid($csrfPost)) {
        flash('Invalid token.', 'error');
        redirect($settingsUrl);
    }
    if (!adminCanEdit()) {
        flash('You do not have permission to edit settings.', 'error');
        redirect($settingsUrl);
    }

    $urlChanged = false;
    $newUrl     = null;
    if (!$urlManaged) {
        $previousUrl = trGetApiUrl();
        $rawUrl = is_string($_POST['api_url'] ?? null) ? $_POST['api_url'] : '';
        $check  = trValidateApiUrl($rawUrl);
        if (!$check['ok']) {
            flash((string)($check['error'] ?? 'Invalid GameApi URL.'), 'error');
            redirect($settingsUrl);
        }
        $newUrl     = (string)$check['url'];
        $urlChanged = $newUrl !== $previousUrl;
    }

    $clearKey = false;
    $rawKey   = '';
    if (!$keyManaged) {
        $clearKey = !empty($_POST['clear_api_key']);
        $rawKey   = is_string($_POST['api_key'] ?? null) ? trim($_POST['api_key']) : '';
        if ($rawKey !== '' && preg_match('/[\x00-\x1f\x7f]/', $rawKey) === 1) {
            flash('Invalid API key: control characters are not allowed.', 'error');
            redirect($settingsUrl);
        }
    }

    if (!$urlManaged && $newUrl !== null) {
        trSaveApiUrl($newUrl);
    }

    if (!$keyManaged) {
        if ($clearKey) {
            trSaveApiKey('');
        } elseif ($rawKey !== '') {
            trSaveApiKey($rawKey);
        } elseif ($urlChanged) {
            // Clear stored DB API key whenever tr_api_url changes unless a new key is explicitly supplied.
            trSaveApiKey('');
        }
    }

    flash('Settings saved.');
    redirect($settingsUrl);
}

$currentUrl    = trGetApiUrl();
$keyConfigured = trGetApiKey() !== '';
$txtMap = [
    'en' => [
        'title'           => 'Tournament Settings',
        'api_label'       => 'GameApi base URL',
        'api_help'        => 'Base URL of GameApi (https:// required when configured here). Reads (tournament list, standings) use the logged-in admin\'s own session — this key is not involved in them.',
        'api_ph'          => 'https://gameapi.example.com',
        'api_managed'     => 'Managed by server configuration (TOURNAMENTS_API_URL). Remove or blank the constant in config.local.php to edit here.',
        'key_label'       => 'GameApi adjustment key',
        'key_help'        => 'GameApi\'s ApiKeys:Adjustment secret. Only used when correcting a player\'s recorded result — must match the value configured on GameApi\'s side.',
        'key_ph'          => 'Paste the adjustment API key here',
        'key_ph_set'      => 'Key configured — leave blank to keep',
        'key_managed'     => 'Managed by server configuration (TOURNAMENTS_API_KEY). Value is hidden for security.',
        'key_clear'       => 'Clear saved adjustment key',
        'save_btn'        => 'Save settings',
    ],
    'fr' => [
        'title'           => 'Paramètres des tournois',
        'api_label'       => 'URL de base de GameApi',
        'api_help'        => 'URL de base de GameApi (https:// obligatoire ici). Les lectures (liste des tournois, classements) utilisent la session de l\'administrateur connecté — cette clé n\'y intervient pas.',
        'api_ph'          => 'https://gameapi.example.com',
        'api_managed'     => 'Géré par la configuration serveur (TOURNAMENTS_API_URL). Videz la constante dans config.local.php pour modifier ici.',
        'key_label'       => 'Clé de correction GameApi',
        'key_help'        => 'Le secret ApiKeys:Adjustment de GameApi. Utilisée uniquement pour corriger le résultat d\'un joueur — doit correspondre à la valeur configurée côté GameApi.',
        'key_ph'          => 'Collez la clé API de correction ici',
        'key_ph_set'      => 'Clé configurée — laisser vide pour conserver',
        'key_managed'     => 'Géré par la configuration serveur (TOURNAMENTS_API_KEY). Valeur masquée par sécurité.',
        'key_clear'       => 'Supprimer la clé enregistrée',
        'save_btn'        => 'Enregistrer',
    ],
];
$txt = $txtMap[getUiLang()] ?? $txtMap['en'];
$canEdit    = adminCanEdit();
$allManaged = ($urlManaged && $keyManaged) || !$canEdit;
?>

<div class="admin-header-bar">
    <h1><?= ac_icon('trophy', 'me-2') ?><?= h($txt['title']) ?></h1>
</div>

<div class="ac-card">
    <form method="post">
        <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">

        <div class="mb-4">
            <label class="form-label fw-semibold"><?= h($txt['api_label']) ?></label>
            <input type="url" name="api_url" class="form-control"
                   value="<?= h($currentUrl) ?>"
                   placeholder="<?= h($txt['api_ph']) ?>"
                   <?= ($urlManaged || !$canEdit) ? 'disabled' : '' ?>>
            <div class="form-text"><?= h($urlManaged ? $txt['api_managed'] : $txt['api_help']) ?></div>
        </div>

        <div class="mb-4">
            <label class="form-label fw-semibold"><?= h($txt['key_label']) ?></label>
            <input type="password" name="api_key" class="form-control" autocomplete="new-password"
                   value=""
                   placeholder="<?= h($keyManaged ? $txt['key_managed'] : ($keyConfigured ? $txt['key_ph_set'] : $txt['key_ph'])) ?>"
                   <?= ($keyManaged || !$canEdit) ? 'disabled' : '' ?>>
            <div class="form-text"><?= h($keyManaged ? $txt['key_managed'] : $txt['key_help']) ?></div>
            <?php if (!$keyManaged && $keyConfigured): ?>
            <div class="form-check mt-2">
                <input class="form-check-input" type="checkbox" name="clear_api_key" value="1" id="tr-clear-api-key"<?= !$canEdit ? ' disabled' : '' ?>>
                <label class="form-check-label small" for="tr-clear-api-key"><?= h($txt['key_clear']) ?></label>
            </div>
            <?php endif; ?>
        </div>

        <button type="submit" class="ac-button" <?= $allManaged ? 'disabled' : '' ?>>
            <?= ac_icon('check') ?><?= h($txt['save_btn']) ?>
        </button>
    </form>
</div>
