<?php
// API endpoint: parse an uploaded Equinox ZIP into decks + dedup candidates.
// Thin controller — wires dependencies and runs the ParseUpload use case.
require_once __DIR__ . '/../inc/bootstrap.php';
require_once dirname(__DIR__, 2) . '/cards/includes/deck-service.php';

use AlteredCore\EquinoxDeckImport\Application\UseCase\ParseUpload;
use AlteredCore\EquinoxDeckImport\Domain\DeckParser;
use AlteredCore\EquinoxDeckImport\Infrastructure\ZipDeckCsvReader;
use AlteredCore\EquinoxDeckImport\Presentation\Translations;

$lang    = function_exists('getUiLang') ? getUiLang() : 'en';
$msg     = Translations::parse($lang);
$useCase = new ParseUpload(new ZipDeckCsvReader(), new DeckParser(), new DeckService(), kcCurrentUserId());

$result = $useCase->execute($_FILES['equinox_zip'] ?? null, $msg, !empty($_POST['debug']));
apiReply($result->status, $result->toArray());
