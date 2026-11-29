<?php
// API endpoint: import one deck (dedup-check, then create via the Deck API).
// Thin controller — wires dependencies and runs the ImportDeck use case.
require_once __DIR__ . '/../inc/bootstrap.php';
require_once dirname(__DIR__, 2) . '/cards/includes/deck-service.php';

use AlteredCore\EquinoxDeckImport\Application\UseCase\ImportDeck;
use AlteredCore\EquinoxDeckImport\Presentation\Translations;

$lang = function_exists('getUiLang') ? getUiLang() : 'en';
$msg  = Translations::import($lang);
$body = apiJsonBody();
if ($body === []) {
    apiReply(400, ['ok' => false, 'status' => 'error', 'error_code' => 'invalid_body', 'error_msg' => $msg['invalid_body']]);
}

$useCase = new ImportDeck(new DeckService(), kcCurrentUserId());
$result  = $useCase->execute($body, $msg, !empty($body['debug']));
apiReply($result->status, $result->toArray());
