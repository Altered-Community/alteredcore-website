<?php
// Admin: which uniques search API format id the site sends as `format=<id>` to
// restrict Unique cards to the Frontier allowlist (card search "Frontier" filter,
// deckbuilder Frontier check, card detail pages). Each Frontier season is
// published as its own entry in the formats manifest, so switching season is a
// setting change here rather than a code deploy.
require_once dirname(__DIR__) . '/includes/functions.php';

$lang = getUiLang();

$txt = [
    'en' => [
        'title'            => 'Uniques format',
        'section'          => 'Frontier format id',
        'help'             => 'Format id sent to the uniques search API (format=<id>) to restrict Unique cards to the Frontier allowlist: card search "Frontier" filter, deckbuilder Frontier check and card pages.',
        'current'          => 'Current value:',
        'default_badge'    => 'default',
        'label_select'     => 'Format from the manifest',
        'label_text'       => 'Format id',
        'not_in_manifest'  => 'not in manifest',
        'manifest_source'  => 'Formats manifest:',
        'manifest_failed'  => 'The formats manifest could not be fetched. Enter the format id manually.',
        'text_help'        => 'Letters, digits, ".", "_" and "-" only (32 characters max).',
        'btn_save'         => 'Save',
        'flash_saved'      => 'Frontier format id set to "%s".',
        'flash_deckapi_ok' => 'Deck API: Frontier season %s is now current, Frontier decks are being revalidated.',
        'flash_deckapi_ko' => 'Deck API not updated (%s): deck validity still follows the previous season.',
        'deckapi_help'     => 'Saving also sets the Deck API\'s current Frontier season and revalidates every Frontier deck.',
        'deckapi_off'      => 'The Deck API is not notified (DECKS_API_MAINTENANCE_KEY is not configured): deck validity does not follow this setting.',
        'err_token'        => 'Invalid form token.',
        'err_perm'         => 'You do not have permission to edit this setting.',
        'err_invalid'      => 'Invalid format id — use letters, digits, ".", "_" or "-" (32 characters max).',
        'cardapi_drives'   => 'The Frontier season follows CardApi: choose it in Admin > Referential · Formats (it also updates the Deck API). This page only shows it.',
        'cardapi_link'     => 'Open Referential · Formats',
    ],
    'fr' => [
        'title'            => 'Format des Uniques',
        'section'          => 'Identifiant du format Frontier',
        'help'             => 'Identifiant de format envoyé à l\'API de recherche des Uniques (format=<id>) pour restreindre les cartes Uniques à la liste autorisée Frontier : filtre « Frontier » de la recherche, vérification Frontier du créateur de deck et pages carte.',
        'current'          => 'Valeur actuelle :',
        'default_badge'    => 'par défaut',
        'label_select'     => 'Format du manifeste',
        'label_text'       => 'Identifiant du format',
        'not_in_manifest'  => 'absent du manifeste',
        'manifest_source'  => 'Manifeste des formats :',
        'manifest_failed'  => 'Le manifeste des formats n\'a pas pu être récupéré. Saisissez l\'identifiant du format manuellement.',
        'text_help'        => 'Lettres, chiffres, « . », « _ » et « - » uniquement (32 caractères max).',
        'btn_save'         => 'Enregistrer',
        'flash_saved'      => 'Identifiant du format Frontier défini sur « %s ».',
        'flash_deckapi_ok' => 'API des decks : la saison Frontier %s est maintenant la saison courante, les decks Frontier sont en cours de revalidation.',
        'flash_deckapi_ko' => 'API des decks non mise à jour (%s) : la validité des decks suit toujours la saison précédente.',
        'deckapi_help'     => 'Enregistrer change aussi la saison Frontier courante de l\'API des decks et revalide tous les decks Frontier.',
        'deckapi_off'      => 'L\'API des decks n\'est pas prévenue (DECKS_API_MAINTENANCE_KEY n\'est pas configurée) : la validité des decks ne suit pas ce réglage.',
        'err_token'        => 'Jeton de formulaire invalide.',
        'err_perm'         => 'Vous n\'avez pas la permission de modifier ce paramètre.',
        'err_invalid'      => 'Identifiant invalide — lettres, chiffres, « . », « _ » ou « - » uniquement (32 caractères max).',
        'cardapi_drives'   => 'La saison Frontier suit CardApi : choisissez-la dans Admin > Référentiel · Formats (l\'API des decks suit aussi). Cette page ne fait que l\'afficher.',
        'cardapi_link'     => 'Ouvrir Référentiel · Formats',
    ],
];
$txt = $txt[$lang] ?? $txt['en'];

$settingKey = 'uniques_frontier_format';
$selfUrl    = BASE_URL . '/admin/feature?section=uniques-format';
$errors     = [];
// With CardApi, the season is chosen in card-referential's Formats page: a value saved here would be replaced at the
// next sync (uniquesFrontierFormat()).
$cardApiDrives = defined('CARDAPI_URL') && (string) CARDAPI_URL !== '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($cardApiDrives) {
        $errors[] = $txt['cardapi_drives'];
    } elseif (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
        $errors[] = $txt['err_token'];
    } elseif (!adminCanEdit()) {
        $errors[] = $txt['err_perm'];
    } else {
        $value = is_string($_POST['format_id'] ?? null) ? trim($_POST['format_id']) : '';
        if (!cacIsValidUniquesFormatId($value)) {
            $errors[] = $txt['err_invalid'];
        } else {
            saveSetting($settingKey, $value);
            $message = sprintf($txt['flash_saved'], $value);
            $type    = 'success';
            $deckApi = cacNotifyDeckApiFrontierFormat($value);
            if ($deckApi !== null && $deckApi['ok']) {
                $message .= ' ' . sprintf($txt['flash_deckapi_ok'], (string) ($deckApi['season'] ?? $value));
            } elseif ($deckApi !== null) {
                $message .= ' ' . sprintf($txt['flash_deckapi_ko'], $deckApi['error']);
                $type     = 'warning';
            }
            flash($message, $type);
            redirect($selfUrl);
        }
    }
}

$current     = cacUniquesFrontierFormat();
$isDefault   = getSetting($settingKey, '') === '';
$manifestUrl = cacFormatsManifestUrl();
$manifest    = cacFetchFormatsManifest();
$inManifest  = $manifest !== null && in_array($current, array_column($manifest, 'id'), true);
$canEdit     = adminCanEdit();
?>

<div class="admin-header-bar">
    <h1><?= ac_icon('map', 'me-2') ?><?= h($txt['title']) ?></h1>
</div>

<?php if ($errors): ?>
<div class="alert alert-danger">
    <ul class="mb-0"><?php foreach ($errors as $e): ?><li><?= h($e) ?></li><?php endforeach; ?></ul>
</div>
<?php endif; ?>

<div class="ac-card mb-4" style="max-width:560px">
    <h5 class="mb-2"><?= ac_icon('settings', 'me-2') ?><?= h($txt['section']) ?></h5>
    <p class="text-muted small"><?= h($txt['help']) ?></p>
    <?php if ($cardApiDrives): ?>
    <?php elseif (defined('DECKS_API_MAINTENANCE_KEY') && DECKS_API_MAINTENANCE_KEY !== ''): ?>
    <p class="text-muted small"><?= h($txt['deckapi_help']) ?></p>
    <?php else: ?>
    <div class="alert alert-warning small"><?= h($txt['deckapi_off']) ?></div>
    <?php endif; ?>

    <p class="mb-3">
        <span class="fw-semibold"><?= h($txt['current']) ?></span>
        <code><?= h($current) ?></code>
        <?php if ($isDefault): ?><span class="badge bg-secondary ms-1"><?= h($txt['default_badge']) ?></span><?php endif; ?>
    </p>

    <?php if ($cardApiDrives): ?>
    <div class="alert alert-info small mb-0">
        <?= h($txt['cardapi_drives']) ?><br>
        <a href="<?= h(BASE_URL . '/admin/feature?section=cardref-formats') ?>"><?= ac_icon('arrow-right', 'me-1') ?><?= h($txt['cardapi_link']) ?></a>
    </div>
    <?php else: ?>
    <form method="post">
        <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
        <fieldset<?= !$canEdit ? ' disabled' : '' ?> class="border-0 p-0 m-0">

        <div class="mb-3">
            <?php if ($manifest !== null): ?>
            <label class="form-label fw-semibold" for="uf-format-id"><?= h($txt['label_select']) ?></label>
            <select name="format_id" id="uf-format-id" class="form-select">
                <?php if (!$inManifest): ?>
                <option value="<?= h($current) ?>" selected><?= h($current) ?> (<?= h($txt['not_in_manifest']) ?>)</option>
                <?php endif; ?>
                <?php foreach ($manifest as $entry): ?>
                <option value="<?= h($entry['id']) ?>"<?= $entry['id'] === $current ? ' selected' : '' ?>>
                    <?= h($entry['name']) ?> (<?= h($entry['id']) ?><?= $entry['version'] !== null ? ', v' . h((string) $entry['version']) : '' ?>)
                </option>
                <?php endforeach; ?>
            </select>
            <div class="form-text"><?= h($txt['manifest_source']) ?> <code><?= h($manifestUrl) ?></code></div>
            <?php else: ?>
            <div class="alert alert-warning small"><?= h($txt['manifest_failed']) ?><br><code><?= h($manifestUrl) ?></code></div>
            <label class="form-label fw-semibold" for="uf-format-id"><?= h($txt['label_text']) ?></label>
            <input type="text"
                   name="format_id"
                   id="uf-format-id"
                   class="form-control font-monospace"
                   value="<?= h($current) ?>"
                   maxlength="32"
                   pattern="[A-Za-z0-9_.\-]{1,32}"
                   required
                   autocomplete="off">
            <div class="form-text"><?= h($txt['text_help']) ?></div>
            <?php endif; ?>
        </div>

        <button type="submit" class="ac-button ac-button--sm">
            <?= ac_icon('save', 'me-1') ?>
            <?= h($txt['btn_save']) ?>
        </button>
        </fieldset>
    </form>
    <?php endif; ?>
</div>
