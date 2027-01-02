<?php
/**
 * POST /papi/card-referential/revert
 *
 * Single-hop revert proxy: forwards the actor's fine-grained domain edit/publish capabilities
 * to CardApi so CardApi authorizes atomically inside the locked transaction BEFORE returning
 * any conflict details or mutating state.
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
crProxyRequireAnySection(CR_HISTORY_READ_SECTIONS);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    crProxyJsonError(405, 'method_not_allowed', 'Expected POST.');
}

if (!crProxyCanEditAnyCardrefSection()) {
    crProxyJsonError(403, 'forbidden', 'Edit permission required to revert changes.');
}

$body = function_exists('apiJsonBody') ? apiJsonBody() : [];
if ($body === []) {
    crProxyJsonError(400, 'invalid_json', 'Expected a JSON body.');
}

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $body['csrf_token'] ?? null;
if (!csrfValid(is_string($token) ? $token : null)) {
    crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
}

$parsed = crProxyValidateRevertPayload($body);
if (!$parsed['ok']) {
    crProxyJsonError(400, $parsed['error'], $parsed['detail']);
}

$payload = json_encode([
    'dryRun'       => $parsed['dryRun'],
    'reason'       => $parsed['reason'],
    'expectedMode' => $parsed['expectedMode'],
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if ($payload === false) {
    crProxyJsonError(400, 'invalid_json', 'Unable to encode revert payload.');
}

// X-Actor-Can-Publish-Cards (crProxyEvaluateActorCapabilities: can_edit && can_publish && cardref-cards) is
// always forwarded: CardApi's ChangeRevertService rejects, inside its locked transaction, any revert that flips
// a Print's isPublic (false -> true OR true -> false) or discards a created public Print when it is 'false'.
// The proxy deliberately does not pre-inspect the change (that would be a racy TOCTOU duplicate of CardApi).
$capHeaders = crProxyCapabilityHeaders(includeEditable: true);
crProxyForwardJson('POST', $parsed['path'], [], $payload, $capHeaders);
