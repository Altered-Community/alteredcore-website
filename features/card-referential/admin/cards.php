<?php
// Admin > Referential · Cards. Three views, all served by CardApi:
//   (default)       family search: name in any locale, or a card reference (opens that print);
//   &family=<id>    family page: names / flavor texts (5 locales), card type, sub types; prints; uniques; lore; rules Q&A; history;
//   &print=<ref>    one print (non-unique or unique): artist, collector number, flags, stats; its ability lines.
// Every write is a pending change in CardApi until a release publishes it (Admin > Referential · Releases).
require_once dirname(__DIR__) . '/includes/client.php';
require_once dirname(__DIR__) . '/includes/ui.php';

const CR_SECTION_CARDS = 'cardref-cards';
const CR_STATS = ['mainCost', 'recallCost', 'forestPower', 'mountainPower', 'oceanPower', 'reserve', 'permanent'];

$canEdit  = adminCanEdit();
$familyId = isset($_GET['family']) && is_scalar($_GET['family']) ? (int) $_GET['family'] : 0;
$printRef = is_string($_GET['print'] ?? null) ? trim($_GET['print']) : '';

// ── Writes (post / redirect / get) ────────────────────────────────────────────────────────────────────────────
$errors = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST' && crConfigured()) {
    $action = is_string($_POST['action'] ?? null) ? $_POST['action'] : '';
    $reason = is_string($_POST['reason'] ?? null) ? trim($_POST['reason']) : '';
    if (($e = crPostError()) !== null) {
        $errors[] = $e;
    } elseif ($action === 'family' && $familyId > 0) {
        $current = crGet('/api/families/' . $familyId);
        if (!$current['ok']) {
            $errors[] = $current['error'];
        } else {
            $family = $current['data']['family'];
            $patch  = [];
            if ($name = crLocaleChanges($family['name'] ?? [], (array) ($_POST['name'] ?? []))) $patch['name'] = $name;
            if ($flavor = crLocaleChanges($family['flavorText'] ?? [], (array) ($_POST['flavorText'] ?? []))) $patch['flavorText'] = $flavor;
            if (isset($_POST['subTypes'])) {
                $rawSubs  = is_array($_POST['subTypes'])
                    ? array_filter($_POST['subTypes'], 'is_string')
                    : (is_string($_POST['subTypes']) ? [$_POST['subTypes']] : []);
                $subTypes = array_values(array_unique(array_filter(array_map('trim', $rawSubs), 'strlen')));
                if ($subTypes !== array_values($family['subTypes'] ?? [])) $patch['subTypes'] = $subTypes;
            }
            $type = is_string($_POST['cardTypeReference'] ?? null) ? trim($_POST['cardTypeReference']) : '';
            if ($type !== '' && $type !== ($family['cardTypeReference'] ?? '')) $patch['cardTypeReference'] = $type;

            if ($patch === []) {
                flash(crT('flash_no_change'));
                redirect(crAdminUrl(CR_SECTION_CARDS, ['family' => $familyId]));
            }
            $patch['reason'] = $reason !== '' ? $reason : null;
            $r = crRequest('PATCH', '/api/admin/families/' . $familyId, [], $patch);
            if ($r['ok']) {
                flash(crT('flash_family_saved', $familyId));
                redirect(crAdminUrl(CR_SECTION_CARDS, ['family' => $familyId]));
            }
            $errors[] = $r['error'];
        }
    } elseif ($action === 'print' && $printRef !== '') {
        $current = crGet('/api/cards/' . rawurlencode($printRef));
        if (!$current['ok']) {
            $errors[] = $current['error'];
        } else {
            $print    = $current['data']['print'];
            $isUnique = ($current['data']['kind'] ?? '') === 'unique';
            $patch    = [];

            // Only the fields the form sent are compared: a missing one is never taken for an emptied one.
            $artist = trim((string) ($_POST['artistId'] ?? ''));
            if ($artist !== '' && (int) $artist !== (int) ($print['artistId'] ?? 0)) $patch['artistId'] = (int) $artist;
            if (isset($_POST['collectorNumberFormatted'])) {
                $number = trim((string) $_POST['collectorNumberFormatted']);
                if ($number !== (string) ($print['collectorNumberFormatted'] ?? '')) $patch['collectorNumberFormatted'] = $number;
            }
            if (isset($_POST['flagsSent'])) { // unchecked boxes are not sent: the marker says the flags were in the form
                foreach (CR_PRINT_FLAGS as $flag) {
                    $on = isset($_POST['flags'][$flag]);
                    if ($on !== (bool) ($print[$flag] ?? false)) $patch['flags'][$flag] = $on;
                }
            }
            foreach (CR_STATS as $stat) {
                if ($isUnique && in_array($stat, ['reserve', 'permanent'], true)) continue;
                $value = crShortInput($_POST['stats'][$stat] ?? '');
                if ($value === false) {
                    $errors[] = crT('err_stat', crT('stat_' . $stat));
                } elseif ($value !== null && $value !== ($print[$stat] ?? null)) {
                    $patch['stats'][$stat] = $value;
                }
            }

            if ($errors === [] && $patch === []) {
                flash(crT('flash_no_change'));
                redirect(crAdminUrl(CR_SECTION_CARDS, ['print' => $printRef]));
            }
            if ($errors === []) {
                $patch['reason'] = $reason !== '' ? $reason : null;
                $r = crRequest('PATCH', '/api/admin/prints/' . rawurlencode($printRef), [], $patch);
                if ($r['ok']) {
                    flash(crT('flash_print_saved', $printRef));
                    redirect(crAdminUrl(CR_SECTION_CARDS, ['print' => $printRef]));
                }
                $errors[] = $r['error'];
            }
        }
    }
}

/** Ability lines of /api/cards/{ref}: slot, then trigger · condition · output texts. */
function crEffectLines(array $effects): string {
    if ($effects === []) return '<p class="ac-text-small ac-text-muted">' . h(crT('effects_none')) . '</p>';
    $out = '<ol class="cr-effects">';
    foreach ($effects as $line) {
        $parts = [];
        foreach (['trigger', 'condition', 'output'] as $part) {
            if (!empty($line[$part])) {
                $parts[] = '<span class="cr-effects__part" title="' . h(crT('fragment_' . $part) . ' #' . $line[$part]['id']) . '">'
                    . h(crLoc($line[$part]['text'] ?? null)) . '</span>';
            }
        }
        $slot = $line['slot'] ?? null;
        $out .= '<li>' . ($slot === 'ECHO_EFFECT' ? '<span class="ac-badge ac-badge--violet">' . h(crT('slot_echo')) . '</span> ' : '')
            . implode(' ', $parts) . '</li>';
    }
    return $out . '</ol>';
}

// ── One print ─────────────────────────────────────────────────────────────────────────────────────────────────
if ($printRef !== '') {
    if (!crPageStart(crT('cards_title'), 'layers')) return;
    $res = crGetMany([
        'card'    => ['/api/cards/' . rawurlencode($printRef), []],
        'artists' => ['/api/artists', []],
        'refs'    => ['/api/referentials', []],
    ]);
    if (!$res['card']['ok']) {
        echo crNotice('danger', $res['card']['status'] === 404 ? crT('print_not_found', $printRef) : $res['card']['error'], null, 'circle-alert');
        crPageEnd();
        return;
    }
    $card     = $res['card']['data'];
    $print    = $card['print'];
    $family   = $card['family'];
    $isUnique = ($card['kind'] ?? '') === 'unique';
    $refs     = $res['refs']['data'] ?? [];
    $artists  = $res['artists']['data']['artists'] ?? [];
    usort($artists, static fn($a, $b) => strcasecmp((string) $a['nickName'], (string) $b['nickName']));
    $familyName = crLoc($family['name'] ?? null);

    echo crBreadcrumb([
        [crT('cards_search'), crAdminUrl(CR_SECTION_CARDS)],
        [$familyName . ' (#' . $family['id'] . ')', crAdminUrl(CR_SECTION_CARDS, ['family' => $family['id'], 'tab' => $isUnique ? 'uniques' : 'prints'])],
        [$printRef, null],
    ]);
    echo crErrors($errors);
    ?>
    <section class="ac-card">
        <div class="ac-row ac-row--between">
            <h2 class="ac-section-title mb-0"><code><?= h($print['reference']) ?></code></h2>
            <div class="ac-row"><?= crFlagBadges($print, $card['status'] ?? null) ?></div>
        </div>
        <p class="ac-text-small ac-text-muted mb-0">
            <?= h($isUnique ? crT('kind_unique') : crT('kind_non_unique')) ?> ·
            <?= h(crRefName($refs['sets'] ?? [], $print['setReference'] ?? null)) ?> ·
            <?= h(crRefName($refs['factions'] ?? [], $print['factionReference'] ?? null)) ?>
            <?php if (!$isUnique): ?> · <?= h(crRefName($refs['rarities'] ?? [], $print['rarityReference'] ?? null)) ?> · <?= h((string) ($print['productReference'] ?? '')) ?><?php endif; ?>
            <?php if (!empty($print['serializedNumber'])): ?> · <?= h(crT('serialized_number')) ?> <?= h((string) $print['serializedNumber']) ?><?php endif; ?>
        </p>
    </section>

    <section class="ac-card">
        <h2 class="ac-section-title"><?= ac_icon('scroll-text', 'me-1') ?><?= h(crT('effects_title')) ?></h2>
        <?= crEffectLines($card['effects'] ?? []) ?>
        <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('effects_errata_later')) ?></p>
    </section>

    <form method="post" class="ac-card ac-stack">
        <?= crCsrfField() ?>
        <input type="hidden" name="action" value="print">
        <h2 class="ac-section-title mb-0"><?= ac_icon('pencil', 'me-1') ?><?= h(crT('print_edit')) ?></h2>
        <?php if (!$canEdit): ?><?= crNotice('neutral', crT('readonly_text')) ?><?php endif; ?>
        <fieldset class="ac-stack" <?= $canEdit ? '' : 'disabled' ?>>
            <div class="ac-grid" style="--ac-grid-min: 240px">
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-artist"><?= h(crT('artist')) ?></label>
                    <select class="ac-select" id="cr-artist" name="artistId">
                        <?php if (empty($print['artistId'])): ?><option value="" selected>—</option><?php endif; ?>
                        <?php foreach ($artists as $a): ?>
                        <option value="<?= (int) $a['id'] ?>"<?= (int) $a['id'] === (int) ($print['artistId'] ?? 0) ? ' selected' : '' ?>><?= h((string) $a['nickName']) ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-number"><?= h(crT('collector_number')) ?></label>
                    <input class="ac-input" id="cr-number" name="collectorNumberFormatted" maxlength="50" value="<?= h((string) ($print['collectorNumberFormatted'] ?? '')) ?>">
                </div>
            </div>

            <fieldset>
                <legend class="ac-field__label"><?= h(crT('flags')) ?></legend>
                <?php /* The row comes straight after the legend: Bootstrap floats the legend and clears only its next sibling. */ ?>
                <div class="ac-row ac-row--lg">
                    <?php foreach (CR_PRINT_FLAGS as $flag): ?>
                    <label class="ac-check"><input type="checkbox" name="flags[<?= h($flag) ?>]" value="1"<?= !empty($print[$flag]) ? ' checked' : '' ?>> <?= h(crT('flag_' . $flag)) ?></label>
                    <?php endforeach; ?>
                </div>
                <input type="hidden" name="flagsSent" value="1">
                <p class="ac-field__hint"><?= h(crT('flags_derived_hint')) ?></p>
            </fieldset>

            <fieldset>
                <legend class="ac-field__label"><?= h(crT('stats')) ?></legend>
                <div class="ac-grid" style="--ac-grid-min: 120px">
                    <?php foreach (CR_STATS as $stat):
                        if ($isUnique && in_array($stat, ['reserve', 'permanent'], true)) continue; ?>
                    <div class="ac-field">
                        <label class="ac-field__label" for="cr-stat-<?= h($stat) ?>"><?= h(crT('stat_' . $stat)) ?></label>
                        <input class="ac-input" id="cr-stat-<?= h($stat) ?>" name="stats[<?= h($stat) ?>]" inputmode="numeric" pattern="-?[0-9]{1,5}" value="<?= h(isset($print[$stat]) ? (string) $print[$stat] : '') ?>">
                    </div>
                    <?php endforeach; ?>
                </div>
                <p class="ac-field__hint"><?= h(crT('stats_hint')) ?></p>
            </fieldset>

            <?= crReasonField() ?>
            <div><button type="submit" class="ac-button"><?= ac_icon('save') ?> <?= h(crT('save')) ?></button></div>
        </fieldset>
    </form>
    <?php
    crPageEnd();
    return;
}

// ── One family ────────────────────────────────────────────────────────────────────────────────────────────────
if ($familyId > 0) {
    if (!crPageStart(crT('cards_title'), 'layers')) return;
    $tab  = in_array($_GET['tab'] ?? '', ['texts', 'prints', 'uniques', 'lore', 'rulings', 'history'], true) ? $_GET['tab'] : 'texts';
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $requests = ['family' => ['/api/families/' . $familyId, []], 'refs' => ['/api/referentials', []]];
    if ($tab === 'prints')  $requests['artists'] = ['/api/artists', []];
    if ($tab === 'uniques') $requests['uniques'] = ['/api/families/' . $familyId . '/uniques', ['page' => $page, 'pageSize' => 50]];
    if ($tab === 'history') {
        $requests['history']  = ['/api/families/' . $familyId . '/history', []];
        $requests['releases'] = ['/api/admin/releases', []];
    }
    $res = crGetMany($requests);
    if (!$res['family']['ok']) {
        echo crNotice('danger', $res['family']['status'] === 404 ? crT('family_not_found', $familyId) : $res['family']['error'], null, 'circle-alert');
        crPageEnd();
        return;
    }
    $data    = $res['family']['data'];
    $family  = $data['family'];
    $prints  = $data['prints'] ?? [];
    $statuses = $data['statuses'] ?? [];
    $refs    = $res['refs']['data'] ?? [];
    $tabUrl  = static fn(string $t, array $extra = []) => crAdminUrl(CR_SECTION_CARDS, ['family' => $familyId, 'tab' => $t === 'texts' ? null : $t] + $extra);

    echo crBreadcrumb([[crT('cards_search'), crAdminUrl(CR_SECTION_CARDS)], [crLoc($family['name'] ?? null) . ' (#' . $familyId . ')', null]]);
    echo crErrors($errors);
    ?>
    <section class="ac-card">
        <h2 class="ac-section-title mb-1"><?= h(crLoc($family['name'] ?? null)) ?></h2>
        <p class="ac-text-small ac-text-muted mb-0">
            #<?= $familyId ?> · <?= h(crRefName($refs['cardTypes'] ?? [], $family['cardTypeReference'] ?? null)) ?>
            <?php if (!empty($family['subTypes'])): ?> · <?= h(implode(', ', array_map(static fn($s) => crRefName($refs['cardSubTypes'] ?? [], $s), $family['subTypes']))) ?><?php endif; ?>
        </p>
    </section>

    <nav class="ac-tabs ac-tabs--underline" aria-label="<?= h(crT('family_sections')) ?>">
        <?php foreach (['texts' => null, 'prints' => count($prints), 'uniques' => (int) ($data['uniqueCount'] ?? 0), 'lore' => count($data['lore'] ?? []), 'rulings' => count($data['rulings'] ?? []), 'history' => null] as $t => $count): ?>
        <a href="<?= h($tabUrl($t)) ?>"<?= $tab === $t ? ' aria-current="page"' : '' ?>><?= h(crT('tab_' . $t)) ?><?php if ($count !== null): ?> <span class="ac-tabs__count"><?= (int) $count ?></span><?php endif; ?></a>
        <?php endforeach; ?>
    </nav>
    <?php

    if ($tab === 'texts'):
        $subTypes = $refs['cardSubTypes'] ?? [];
        usort($subTypes, static fn($a, $b) => strcasecmp(crLoc($a['name'] ?? null) ?: $a['reference'], crLoc($b['name'] ?? null) ?: $b['reference']));
        $current = array_values($family['subTypes'] ?? []);
        ?>
        <form method="post" class="ac-card ac-stack">
            <?= crCsrfField() ?>
            <input type="hidden" name="action" value="family">
            <?php if (!$canEdit): ?><?= crNotice('neutral', crT('readonly_text')) ?><?php endif; ?>
            <fieldset class="ac-stack" <?= $canEdit ? '' : 'disabled' ?>>
                <div class="ac-table-wrap">
                    <table class="ac-table cr-locales">
                        <thead><tr><th scope="col"><?= h(crT('locale')) ?></th><th scope="col"><?= h(crT('name')) ?></th><th scope="col"><?= h(crT('flavor_text')) ?></th></tr></thead>
                        <tbody>
                        <?php foreach (CR_LOCALES as $locale): ?>
                            <tr>
                                <th scope="row"><code><?= h($locale) ?></code></th>
                                <td><input class="ac-input" name="name[<?= h($locale) ?>]" aria-label="<?= h(crT('name') . ' ' . $locale) ?>" maxlength="200" value="<?= h((string) ($family['name'][$locale] ?? '')) ?>"></td>
                                <td><textarea class="ac-textarea" name="flavorText[<?= h($locale) ?>]" aria-label="<?= h(crT('flavor_text') . ' ' . $locale) ?>" rows="2"><?= h((string) ($family['flavorText'][$locale] ?? '')) ?></textarea></td>
                            </tr>
                        <?php endforeach; ?>
                        </tbody>
                    </table>
                </div>
                <p class="ac-field__hint"><?= h(crT('locales_hint')) ?></p>

                <div class="ac-grid" style="--ac-grid-min: 200px">
                    <div class="ac-field">
                        <label class="ac-field__label" for="cr-type"><?= h(crT('card_type')) ?></label>
                        <select class="ac-select" id="cr-type" name="cardTypeReference">
                            <?php foreach ($refs['cardTypes'] ?? [] as $t): ?>
                            <option value="<?= h($t['reference']) ?>"<?= $t['reference'] === ($family['cardTypeReference'] ?? '') ? ' selected' : '' ?>><?= h(crRefName($refs['cardTypes'], $t['reference'])) ?></option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <?php for ($i = 0; $i < max(3, count($current) + 1); $i++): ?>
                    <div class="ac-field">
                        <label class="ac-field__label" for="cr-subtype-<?= $i ?>"><?= h(crT('sub_type_n', $i + 1)) ?></label>
                        <select class="ac-select" id="cr-subtype-<?= $i ?>" name="subTypes[]">
                            <option value="">—</option>
                            <?php foreach ($subTypes as $s): ?>
                            <option value="<?= h($s['reference']) ?>"<?= ($current[$i] ?? null) === $s['reference'] ? ' selected' : '' ?>><?= h((crLoc($s['name'] ?? null) ?: $s['reference']) . ' (' . $s['reference'] . ')') ?></option>
                            <?php endforeach; ?>
                        </select>
                    </div>
                    <?php endfor; ?>
                </div>

                <?= crReasonField() ?>
                <div><button type="submit" class="ac-button"><?= ac_icon('save') ?> <?= h(crT('save')) ?></button></div>
            </fieldset>
        </form>
        <?php

    elseif ($tab === 'prints'):
        $artists = array_column($res['artists']['data']['artists'] ?? [], 'nickName', 'id');
        ?>
        <div class="ac-table-wrap">
            <table class="ac-table">
                <thead><tr>
                    <th scope="col"><?= h(crT('reference')) ?></th><th scope="col"><?= h(crT('set')) ?></th><th scope="col"><?= h(crT('rarity')) ?></th>
                    <th scope="col"><?= h(crT('faction')) ?></th><th scope="col"><?= h(crT('artist')) ?></th>
                    <th scope="col" class="ac-table__num"><?= h(crT('costs')) ?></th><th scope="col" class="ac-table__num"><?= h(crT('powers')) ?></th>
                    <th scope="col"><?= h(crT('flags')) ?></th>
                </tr></thead>
                <tbody>
                <?php foreach ($prints as $p): ?>
                    <tr>
                        <td><a href="<?= h(crAdminUrl(CR_SECTION_CARDS, ['print' => $p['reference']])) ?>"><code><?= h($p['reference']) ?></code></a></td>
                        <td><?= h(crRefName($refs['sets'] ?? [], $p['setReference'] ?? null)) ?></td>
                        <td><?= h(crRefName($refs['rarities'] ?? [], $p['rarityReference'] ?? null)) ?></td>
                        <td><?= h(crRefName($refs['factions'] ?? [], $p['factionReference'] ?? null)) ?></td>
                        <td><?= h((string) ($artists[$p['artistId'] ?? 0] ?? '')) ?></td>
                        <td class="ac-table__num"><?= h(($p['mainCost'] ?? '–') . ' / ' . ($p['recallCost'] ?? '–')) ?></td>
                        <td class="ac-table__num"><?= h(($p['forestPower'] ?? '–') . ' / ' . ($p['mountainPower'] ?? '–') . ' / ' . ($p['oceanPower'] ?? '–')) ?></td>
                        <td><?= crFlagBadges($p, $statuses[$p['reference']] ?? null) ?></td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
        </div>
        <?php

    elseif ($tab === 'uniques'):
        $uniques = $res['uniques']['data'] ?? ['total' => 0, 'items' => [], 'pageSize' => 50];
        if (!$res['uniques']['ok']): echo crNotice('danger', (string) $res['uniques']['error'], null, 'circle-alert');
        elseif ($uniques['items'] === []): ?>
            <div class="ac-empty"><p class="ac-empty__title"><?= h(crT('uniques_none')) ?></p></div>
        <?php else: ?>
            <p class="ac-text-small ac-text-muted"><?= h(crT('uniques_count', number_format((int) $uniques['total'], 0, ',', ' '))) ?></p>
            <div class="ac-table-wrap">
                <table class="ac-table">
                    <thead><tr>
                        <th scope="col"><?= h(crT('reference')) ?></th><th scope="col"><?= h(crT('set')) ?></th><th scope="col"><?= h(crT('faction')) ?></th>
                        <th scope="col" class="ac-table__num"><?= h(crT('costs')) ?></th><th scope="col" class="ac-table__num"><?= h(crT('powers')) ?></th>
                        <th scope="col"><?= h(crT('flags')) ?></th>
                    </tr></thead>
                    <tbody>
                    <?php foreach ($uniques['items'] as $u): ?>
                        <tr>
                            <td><a href="<?= h(crAdminUrl(CR_SECTION_CARDS, ['print' => $u['reference']])) ?>"><code><?= h($u['reference']) ?></code></a></td>
                            <td><?= h((string) ($u['setReference'] ?? '')) ?></td>
                            <td><?= h(crRefName($refs['factions'] ?? [], $u['factionReference'] ?? null)) ?></td>
                            <td class="ac-table__num"><?= h(($u['mainCost'] ?? '–') . ' / ' . ($u['recallCost'] ?? '–')) ?></td>
                            <td class="ac-table__num"><?= h(($u['forestPower'] ?? '–') . ' / ' . ($u['mountainPower'] ?? '–') . ' / ' . ($u['oceanPower'] ?? '–')) ?></td>
                            <td><?= crFlagBadges($u) ?></td>
                        </tr>
                    <?php endforeach; ?>
                    </tbody>
                </table>
            </div>
            <?= crPagination((int) $uniques['total'], $page, (int) $uniques['pageSize'], static fn(int $p) => $tabUrl('uniques', ['page' => $p])) ?>
        <?php endif;

    elseif ($tab === 'lore'):
        $lore = $data['lore'] ?? [];
        ?>
        <div class="ac-row ac-row--between">
            <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('lore_family_hint')) ?></p>
            <?php if ($canEdit && adminHasSection('cardref-lore')): ?>
            <a class="ac-button ac-button--secondary ac-button--sm" href="<?= h(crAdminUrl('cardref-lore', ['new' => 1, 'family' => $familyId])) ?>"><?= ac_icon('plus') ?> <?= h(crT('lore_new')) ?></a>
            <?php endif; ?>
        </div>
        <?php if ($lore === []): ?>
            <div class="ac-empty"><p class="ac-empty__title"><?= h(crT('lore_none')) ?></p></div>
        <?php else: ?>
            <div class="ac-card ac-card--flush"><ul class="ac-list">
            <?php foreach ($lore as $l): ?>
                <li class="ac-list__item">
                    <a href="<?= h(crAdminUrl('cardref-lore', ['id' => $l['id']])) ?>"><?= h((string) ($l['name'] ?? '') ?: crT('lore_untitled')) ?></a>
                    <span class="ac-text-small ac-text-muted"><?= h(implode(' · ', array_filter([(string) ($l['cardReference'] ?? '') ?: crT('lore_family_lore'), (string) ($l['narrator'] ?? '')]))) ?></span>
                </li>
            <?php endforeach; ?>
            </ul></div>
        <?php endif;

    elseif ($tab === 'rulings'):
        $rulings = $data['rulings'] ?? [];
        ?>
        <div class="ac-row ac-row--between">
            <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('rulings_family_hint')) ?></p>
            <?php if ($canEdit && adminHasSection('cardref-rulings')): ?>
            <a class="ac-button ac-button--secondary ac-button--sm" href="<?= h(crAdminUrl('cardref-rulings', ['new' => 1, 'family' => $familyId])) ?>"><?= ac_icon('plus') ?> <?= h(crT('ruling_new')) ?></a>
            <?php endif; ?>
        </div>
        <?php if ($rulings === []): ?>
            <div class="ac-empty"><p class="ac-empty__title"><?= h(crT('rulings_none')) ?></p></div>
        <?php else: ?>
            <div class="ac-card ac-card--flush"><ul class="ac-list">
            <?php foreach ($rulings as $r): ?>
                <li class="ac-list__item">
                    <a href="<?= h(crAdminUrl('cardref-rulings', ['id' => $r['id']])) ?>"><?= h((string) ($r['question']['en_US'] ?? '') ?: crT('ruling_untitled')) ?></a>
                    <span class="ac-text-small ac-text-muted"><?= h(implode(' · ', array_filter([($r['scope'] ?? []) === [] ? crT('ruling_scope_all') : implode(' ', $r['scope']), (string) ($r['date'] ?? '')]))) ?></span>
                </li>
            <?php endforeach; ?>
            </ul></div>
        <?php endif;

    else: // history
        $versions = array_column($res['releases']['data']['releases'] ?? [], 'version', 'id');
        ?>
        <p class="ac-text-small ac-text-muted"><?= h(crT('history_hint')) ?>
            <?php if (adminHasSection('cardref-releases')): ?><a href="<?= h(crAdminUrl('cardref-releases')) ?>"><?= h(crT('history_pending_link')) ?></a><?php endif; ?></p>
        <?php
        echo $res['history']['ok'] ? crChangeList($res['history']['data'] ?? [], $versions) : crNotice('danger', (string) $res['history']['error'], null, 'circle-alert');
    endif;

    crPageEnd();
    return;
}

// ── Family search ─────────────────────────────────────────────────────────────────────────────────────────────
if (!crPageStart(crT('cards_title'), 'layers', crT('cards_subtitle'))) return;
$q    = trim((string) ($_GET['q'] ?? ''));
$type = trim((string) ($_GET['type'] ?? ''));
$noLore = !empty($_GET['nolore']);
$page = max(1, (int) ($_GET['page'] ?? 1));

// A card reference (ALT_CORE_B_AX_04_C, or a unique's) opens that print.
if ($q !== '' && preg_match('/^[A-Za-z0-9]+(_[A-Za-z0-9]+){2,}$/', $q)) {
    $card = crGet('/api/cards/' . rawurlencode(strtoupper($q)));
    if ($card['ok']) redirect(crAdminUrl(CR_SECTION_CARDS, ['print' => $card['data']['print']['reference']]));
}

$res = crGetMany([
    'refs'     => ['/api/referentials', []],
    'families' => ['/api/families', ['q' => $q, 'type' => $type, 'withoutLore' => $noLore ? 'true' : null, 'page' => $page, 'pageSize' => 50]],
]);
$refs = $res['refs']['data'] ?? [];
?>
<form method="get" action="<?= h(BASE_URL . '/admin/feature') ?>" class="ac-card">
    <input type="hidden" name="section" value="<?= h(CR_SECTION_CARDS) ?>">
    <div class="cr-search">
        <div class="ac-field">
            <label class="ac-field__label" for="cr-q"><?= h(crT('search_label')) ?></label>
            <input class="ac-input" type="search" id="cr-q" name="q" value="<?= h($q) ?>" placeholder="<?= h(crT('search_placeholder')) ?>" autofocus>
        </div>
        <div class="ac-field">
            <label class="ac-field__label" for="cr-type"><?= h(crT('card_type')) ?></label>
            <select class="ac-select" id="cr-type" name="type">
                <option value=""><?= h(crT('all_types')) ?></option>
                <?php foreach ($refs['cardTypes'] ?? [] as $t): ?>
                <option value="<?= h($t['reference']) ?>"<?= $t['reference'] === $type ? ' selected' : '' ?>><?= h(crRefName($refs['cardTypes'], $t['reference'])) ?></option>
                <?php endforeach; ?>
            </select>
        </div>
        <label class="ac-check"><input type="checkbox" name="nolore" value="1"<?= $noLore ? ' checked' : '' ?>> <?= h(crT('cards_only_without_lore')) ?></label>
        <div><button type="submit" class="ac-button"><?= ac_icon('search') ?> <?= h(crT('search')) ?></button></div>
    </div>
</form>
<?php
$families = $res['families'];
if (!$families['ok']) {
    echo crNotice('danger', (string) $families['error'], null, 'circle-alert');
} elseif ($families['data']['items'] === []) {
    echo '<div class="ac-empty"><p class="ac-empty__title">' . h(crT('search_none')) . '</p></div>';
} else {
    $list = $families['data'];
    ?>
    <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('search_count', (int) $list['total'])) ?></p>
    <div class="ac-table-wrap">
        <table class="ac-table">
            <thead><tr><th scope="col" class="ac-table__num">#</th><th scope="col"><?= h(crT('name')) ?></th><th scope="col"><?= h(crT('card_type')) ?></th><th scope="col"><?= h(crT('sub_types')) ?></th></tr></thead>
            <tbody>
            <?php foreach ($list['items'] as $f): ?>
                <tr>
                    <td class="ac-table__num"><?= (int) $f['id'] ?></td>
                    <td><a href="<?= h(crAdminUrl(CR_SECTION_CARDS, ['family' => $f['id']])) ?>"><?= h(crLoc($f['name'] ?? null) ?: '#' . $f['id']) ?></a></td>
                    <td><?= h(crRefName($refs['cardTypes'] ?? [], $f['cardTypeReference'] ?? null)) ?></td>
                    <td><?= h(implode(', ', array_map(static fn($s) => crRefName($refs['cardSubTypes'] ?? [], $s), $f['subTypes'] ?? []))) ?></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
    <?php
    echo crPagination((int) $list['total'], $page, (int) $list['pageSize'],
        static fn(int $p) => crAdminUrl(CR_SECTION_CARDS, ['q' => $q, 'type' => $type, 'nolore' => $noLore ? 1 : null, 'page' => $p]));
}
crPageEnd();
