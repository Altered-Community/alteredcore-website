<?php
// GET /api/cards/deck-alt-arts?ref[]=...&ref[]=...
// Resolves a set of card References (as stored verbatim in deck.cards) to their
// multi-art groups and illustration options, in one round trip, for the deckbuilder's
// "apply my alt-art preference" button and per-card illustration picker, and for the
// card-detail modal's alt-art widget (features/ownership/js/card-modal-enhance.js).
// Combines POST /api/alt-arts/resolve-references and POST /api/alt-arts/options (both
// on OWNERSHIP_API_URL) the same way features/ownership/api/alt-art-search.php combines
// GET families + POST options for the "Alt Arts BGA" page.
require_once dirname(__DIR__) . '/includes/functions.php';

$userId = kcCurrentUserId();

$references = [];
foreach ((array)($_GET['ref'] ?? []) as $r) {
    if (is_string($r) && $r !== '') $references[] = $r;
}
$references = array_values(array_unique($references));

if (!$references) {
    apiReply(200, ['groups' => [], 'options' => []]);
}

$base = apiServiceUrl('ownership');

$res = acServiceRequest(AcHttpRequest::json('POST', $base . '/api/alt-arts/resolve-references', $references, $userId));
if ($res->status === 401) {
    apiAuthExpiredReply();
}
if (!$res->isOk() || !is_array($resolved = $res->json())) {
    apiReply(502, ['error' => 'Ownership API error']);
}

$groups = [];
foreach ($resolved as $g) {
    if (!is_array($g) || !isset($g['reference'], $g['familyId'], $g['faction'], $g['rarity'])) continue;
    $groups[$g['reference']] = [
        'familyId' => $g['familyId'],
        'faction'  => $g['faction'],
        'rarity'   => $g['rarity'],
    ];
}

// A card reprinted under a different set keeps the same PRODUCT_FACTION_NUM_RARITY
// suffix of its reference (only the SET segment changes), but the ownership catalog's
// alt-art family may only be indexed under whichever printing it was originally
// catalogued from (e.g. a hero's original BISE printing, not its later CORE reprint) --
// resolve-references then returns nothing for the reprint ref directly, even though the
// same illustration/family genuinely applies to it. For any ref that didn't resolve,
// retry against every other known set sharing that suffix, in one extra batched call,
// and alias whichever variant does resolve back onto the originally-requested ref.
$unresolved = array_values(array_diff($references, array_keys($groups)));
if ($unresolved) {
    $setCodes = array_keys(loadAlteredData('sets'));
    $candidateToOriginal = []; // candidate ref => [original refs it could satisfy]
    foreach ($unresolved as $ref) {
        $parts = explode('_', $ref);
        // ALT_<SET>_<PRODUCT>_<FACTION>_<NUM>_<RARITY> -- skip anything not matching
        // this shape, including serialized Unique prints (7 parts), which have no
        // reprint-family concept to fall back to.
        if (count($parts) !== 6) continue;
        $origSet = $parts[1];
        foreach ($setCodes as $setCode) {
            if ($setCode === $origSet) continue;
            $candidateParts = $parts;
            $candidateParts[1] = $setCode;
            $candidate = implode('_', $candidateParts);
            if (in_array($candidate, $references, true)) continue; // already tried directly
            $candidateToOriginal[$candidate][] = $ref;
        }
    }

    if ($candidateToOriginal) {
        $candidateRefs = array_keys($candidateToOriginal);
        $altRes = acServiceRequest(AcHttpRequest::json('POST', $base . '/api/alt-arts/resolve-references', $candidateRefs, $userId));
        $altResolved = $altRes->isOk() ? $altRes->json() : null;
        if (is_array($altResolved)) {
            foreach ($altResolved as $g) {
                if (!is_array($g) || !isset($g['reference'], $g['familyId'], $g['faction'], $g['rarity'])) continue;
                foreach ($candidateToOriginal[$g['reference']] ?? [] as $origRef) {
                    if (isset($groups[$origRef])) continue; // already resolved by an earlier candidate
                    $groups[$origRef] = [
                        'familyId' => $g['familyId'],
                        'faction'  => $g['faction'],
                        'rarity'   => $g['rarity'],
                    ];
                }
            }
        }
    }
}

$groupKeys = [];
$seenGroupKeys = [];
foreach ($groups as $g) {
    $groupKey = $g['familyId'] . ':' . $g['faction'] . ':' . $g['rarity'];
    if (!isset($seenGroupKeys[$groupKey])) {
        $seenGroupKeys[$groupKey] = true;
        $groupKeys[] = ['familyId' => $g['familyId'], 'faction' => $g['faction'], 'rarity' => $g['rarity']];
    }
}

$options = [];
if ($groupKeys) {
    $optRes = acServiceRequest(AcHttpRequest::json('POST', $base . '/api/alt-arts/options', $groupKeys, $userId));
    if ($optRes->status === 401) {
        apiAuthExpiredReply();
    }
    if (!$optRes->isOk() || !is_array($optionGroups = $optRes->json())) {
        apiReply(502, ['error' => 'Ownership API error']);
    }
    foreach ($optionGroups as $g) {
        $key = $g['familyId'] . ':' . $g['faction'] . ':' . $g['rarity'];
        $options[$key] = $g;
    }
}

apiReply(200, ['groups' => $groups, 'options' => $options]);
