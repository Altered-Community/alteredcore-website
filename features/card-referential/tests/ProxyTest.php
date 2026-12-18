<?php

require_once __DIR__ . '/../includes/proxy.php';
require_once __DIR__ . '/../includes/spa-host.php';

// Route allowlist & section mapping
assertSame(['write' => false, 'section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-history', 'cardref-releases']],
    crProxyMatchRoute('GET', '/api/referentials'), 'proxy: GET /api/referentials');
assertSame(['write' => false, 'section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
    crProxyMatchRoute('GET', '/api/admin/history'), 'proxy: GET /api/admin/history');
assertSame(['write' => false, 'section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
    crProxyMatchRoute('GET', '/api/admin/history/schema'), 'proxy: GET /api/admin/history/schema');
assertSame(['write' => false, 'section' => 'cardref-history', 'anyOfSections' => ['cardref-history', 'cardref-effects']],
    crProxyMatchRoute('GET', '/api/admin/jobs'), 'proxy: GET /api/admin/jobs restricted to history/effects');
assertSame(['write' => false, 'section' => 'cardref-history', 'anyOfSections' => ['cardref-history', 'cardref-effects']],
    crProxyMatchRoute('GET', '/api/admin/jobs/42'), 'proxy: GET /api/admin/jobs/42 restricted to history/effects');
assertSame(['write' => false, 'section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
    crProxyMatchRoute('GET', '/api/admin/history/changes/42'), 'proxy: GET history change detail');
assertSame(['write' => false, 'section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
    crProxyMatchRoute('GET', '/api/admin/history/batches/01950f00-1234-7000-8000-000000000001'), 'proxy: GET history batch detail');
assertSame(null, crProxyMatchRoute('GET', '/api/admin/history/batches/------------------------------------'), 'proxy: malformed UUID rejected');
assertSame(null, crProxyMatchRoute('GET', '/api/admin/history/changes/0'), 'proxy: change id 0 rejected');
assertSame(null, crProxyMatchRoute('GET', '/api/admin/history/changes/99999999999999999999999'), 'proxy: overflowing change id rejected');
assertSame(null, crProxyMatchRoute('POST', '/api/admin/history/changes/42/revert'), 'proxy: direct revert route blocked in generic proxy (must use api/revert.php)');
assertSame(['write' => false, 'section' => 'cardref-cards'],
    crProxyMatchRoute('GET', '/api/admin/sets/CORE/next-number'), 'proxy: GET next-number');
assertSame(['write' => false, 'section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history', 'cardref-releases']],
    crProxyMatchRoute('GET', '/api/families/42'), 'proxy: GET /api/families/42 allows cardref-releases for rare diff highlighting');
assertSame(['write' => false, 'section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-releases']],
    crProxyMatchRoute('GET', '/api/admin/prints/stale'), 'proxy: GET stale prints');
assertSame(['write' => false, 'section' => 'cardref-effects', 'anyOfSections' => ['cardref-cards', 'cardref-effects']],
    crProxyMatchRoute('GET', '/api/admin/effect-fragments/-12/usage'), 'proxy: GET negative fragment usage');

assertSame(['section' => 'cardref-cards', 'write' => true],
    crProxyMatchRoute('POST', '/api/admin/families'), 'proxy: POST families');
assertSame(['section' => 'cardref-cards', 'write' => true],
    crProxyMatchRoute('POST', '/api/admin/families/42/variants'), 'proxy: POST variants');
assertSame(['section' => 'cardref-cards', 'write' => true],
    crProxyMatchRoute('PUT', '/api/admin/families/42/variants/R1'), 'proxy: PUT variant');
assertSame(['section' => 'cardref-effects', 'write' => true],
    crProxyMatchRoute('PATCH', '/api/admin/effect-fragments/-5'), 'proxy: PATCH negative fragment');
assertSame(['section' => 'cardref-catalog', 'write' => true],
    crProxyMatchRoute('POST', '/api/admin/sets'), 'proxy: POST sets');

// Disallowed routes (no fragment creation, no traversal, no arbitrary paths)
assertSame(null, crProxyMatchRoute('POST', '/api/admin/effect-fragments'), 'proxy: creating effect fragments is blocked');
assertSame(null, crProxyMatchRoute('DELETE', '/api/admin/families/42'), 'proxy: DELETE family blocked');
assertSame(null, crProxyMatchRoute('GET', '/api/families/../admin/releases'), 'proxy: path traversal blocked');
assertSame(null, crProxyMatchRoute('GET', 'api/families'), 'proxy: relative path blocked');

// Publish gate detection
assertSame(false, crProxyRequestsPublish(['isPublic' => false]), 'publish check: draft print');
assertSame(true, crProxyRequestsPublish(['isPublic' => true]), 'publish check: top-level isPublic');
assertSame(true, crProxyRequestsPublish(['flags' => ['isPublic' => true]]), 'publish check: flags.isPublic');
assertSame(true, crProxyRequestsPublish(['initialPrint' => ['isPublic' => true]]), 'publish check: initialPrint.isPublic');
assertSame(false, crProxyRequestsPublish(['initialPrint' => ['isPublic' => false]]), 'publish check: initialPrint draft');

// Write permission evaluation (RAA-033 parity without global adminCurrentSection)
$superGroup = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'can_readonly_all' => true, 'sections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog']];
$roGroup    = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => false, 'can_readonly_all' => true, 'sections' => ['cardref-cards']];
assertSame(true,  crProxyEvaluateWritePerm($superGroup, 'cardref-cards', false), 'write perm: super admin edits cardref-cards');
assertSame(true,  crProxyEvaluateWritePerm($superGroup, 'cardref-cards', true),  'write perm: super admin publishes cardref-cards');
assertSame(false, crProxyEvaluateWritePerm($superGroup, '', false),              'write perm: empty section fails closed');
assertSame(true,  crProxyEvaluateWritePerm($roGroup, 'cardref-cards', false),    'write perm: editor edits owned section');
assertSame(false, crProxyEvaluateWritePerm($roGroup, 'cardref-cards', true),     'write perm: non-publisher cannot publish');
assertSame(false, crProxyEvaluateWritePerm($roGroup, 'cardref-catalog', false),  'write perm: readonly-all cannot edit unowned section');
assertSame(false, crProxyEvaluateWritePerm(null, 'cardref-cards', false),        'write perm: null group denied');

// Revert multi-section & publish permission evaluation
assertSame(null, crProxyEvaluateRevertPerms($superGroup, ['cardref-cards', 'cardref-effects'], false), 'revert perm: allowed when all owning sections editable');
assertSame(null, crProxyEvaluateRevertPerms($superGroup, ['cardref-cards'], true),                     'revert perm: publisher can restore isPublic=true');
assertSame('publish_forbidden', crProxyEvaluateRevertPerms($roGroup, ['cardref-cards'], true)['code'] ?? null, 'revert perm: non-publisher blocked when restoring isPublic=true');
assertSame('forbidden', crProxyEvaluateRevertPerms($roGroup, ['cardref-cards', 'cardref-catalog'], false)['code'] ?? null, 'revert perm: blocked if any owning section not editable');
assertSame('forbidden', crProxyEvaluateRevertPerms($superGroup, [], false)['code'] ?? null,            'revert perm: empty owningSections fails closed');
assertSame('forbidden', crProxyEvaluateRevertPerms($superGroup, [['nested']], false)['code'] ?? null,    'revert perm: non-string owningSection fails closed without warning');
assertSame('forbidden', crProxyEvaluateRevertPerms(null, ['cardref-cards'], false)['code'] ?? null,      'revert perm: null group fails closed');
assertSame('forbidden', crProxyEvaluateRevertPerms(['can_access_admin' => false, 'can_edit' => true, 'sections' => ['cardref-cards']], ['cardref-cards'], false)['code'] ?? null, 'revert perm: non-admin group denied');
$catalogOnlyPub = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'sections' => ['cardref-catalog']];
assertSame('forbidden', crProxyEvaluateRevertPerms($catalogOnlyPub, ['cardref-cards'], true)['code'] ?? null, 'revert perm: publish perm on wrong section denied');

// Strict revert payload validation
assertSame(['ok' => true, 'path' => '/api/admin/history/changes/42/revert', 'dryRun' => false, 'allowAsync' => false, 'reason' => null, 'expectedMode' => null],
    crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'dryRun' => 'false', 'reason' => '   ']), 'revert payload: string "false" dryRun stays false, blank reason becomes null');
assertSame(['ok' => true, 'path' => '/api/admin/history/batches/01950f00-1234-7000-8000-000000000001/revert', 'dryRun' => true, 'allowAsync' => true, 'reason' => 'undo', 'expectedMode' => 'discard_draft'],
    crProxyValidateRevertPayload(['kind' => 'batch', 'id' => '01950f00-1234-7000-8000-000000000001', 'dryRun' => true, 'allowAsync' => true, 'reason' => ' undo ', 'expectedMode' => 'discard_draft']), 'revert payload: valid batch UUID + expectedMode + allowAsync');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'expectedMode' => 'unknown'])['ok'], 'revert payload: invalid expectedMode rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'expectedMode' => ['bad']])['ok'], 'revert payload: non-string expectedMode rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '0'])['ok'], 'revert payload: id 0 rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'reason' => str_repeat('a', 501)])['ok'], 'revert payload: reason > 500 chars rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'batch', 'id' => 'not-a-uuid'])['ok'], 'revert payload: malformed UUID rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'reason' => ['bad']])['ok'], 'revert payload: non-string reason rejected');

// Domain mapping & actor capability headers
assertSame('cardref-banlists', crDomainToSection('banlists'), 'domain map: banlists -> cardref-banlists');
assertSame('cards', crSectionToDomain('cardref-cards'), 'section map: cardref-cards -> cards');
assertSame(null, crDomainToSection('unknown'), 'domain map: unknown -> null');
assertSame(['cards', 'effects', 'catalog', 'lore', 'rulings', 'banlists', 'formats'], crProxyEvaluateActorCapabilities(null, true)['editable'], 'caps: super admin editable all domains');
assertSame(true, crProxyEvaluateActorCapabilities(null, true)['canPublishCards'], 'caps: super admin canPublishCards');
assertSame([], crProxyEvaluateActorCapabilities(null, false)['readable'], 'caps: null non-super denied');
$cardsOnly = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => false, 'can_readonly_all' => false, 'sections' => ['cardref-cards']];
assertSame(['readable' => ['cards'], 'editable' => ['cards'], 'canPublishCards' => false], crProxyEvaluateActorCapabilities($cardsOnly, false), 'caps: cards-only editor isolated');
$histReader = ['can_access_admin' => true, 'can_edit' => false, 'can_publish' => false, 'can_readonly_all' => false, 'sections' => ['cardref-history']];
assertSame(7, count(crProxyEvaluateActorCapabilities($histReader, false)['readable']), 'caps: history viewer reads all domains');
assertSame([], crProxyEvaluateActorCapabilities($histReader, false)['editable'], 'caps: history viewer cannot edit');
assertSame(false, crProxyEvaluateActorCapabilities($catalogOnlyPub, false)['canPublishCards'], 'caps: publish on wrong section does not grant canPublishCards');

// Regression: non-domain sections (cardref-history, cardref-releases, cardref-index) must NOT satisfy domain edit gate,
// and capability headers must emit non-empty 'none' sentinel so libcurl never strips them into Unrestricted!
$histEditGroup = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => false, 'can_readonly_all' => false, 'sections' => ['cardref-history', 'cardref-releases', 'cardref-index']];
assertSame(false, crProxyGroupCanEditAnyDomain($histEditGroup, false), 'domain edit gate: non-domain cardref sections rejected');
assertSame(true,  crProxyGroupCanEditAnyDomain($cardsOnly, false),     'domain edit gate: cardref-cards accepted');
assertSame(true,  crProxyGroupCanEditAnyDomain(null, true),            'domain edit gate: superadmin accepted');
$emptyCaps = ['readable' => [], 'editable' => [], 'canPublishCards' => false];
assertSame(
    ['X-Actor-Readable-Domains: none', 'X-Actor-Editable-Domains: none', 'X-Actor-Can-Publish-Cards: false'],
    crProxyFormatCapabilityHeaders($emptyCaps, true),
    'cap headers: empty domain lists emit non-empty none sentinel for libcurl safety'
);
assertSame(
    ['X-Batch-Id: 01950f00-1234-7000-8000-000000000001'],
    crProxySanitizeExtraHeaders(['X-Batch-Id: 01950f00-1234-7000-8000-000000000001', "X-Evil: a\r\nX-Injected: b", '']),
    'sanitize headers: strips CRLF and empty lines'
);

// SPA admin manifest resolution
$tmpDir = sys_get_temp_dir() . '/ac-cardref-admin-spa-' . getmypid();
@mkdir($tmpDir . '/dist', 0777, true);
file_put_contents($tmpDir . '/dist/embed-manifest.json', json_encode([
    'version'     => 1,
    'base'        => 'browser/',
    'js'          => ['polyfills-1.js', 'main-2.js'],
    'css'         => ['embed.css?v=abc'],
    'documentCss' => ['document.css?v=def'],
    'preload'     => ['*' => ['chunk-a.js']],
]));
$resolved = crResolveSpaManifest($tmpDir, 'cardref-cards', '');
assertSame(null, $resolved['error'], 'spa admin: valid manifest has no error');
assertSame('/features/card-referential/dist/browser/document.css?v=def', $resolved['document_css'][0] ?? null, 'spa admin: documentCss resolved');
assertSame('/admin/feature?section=cardref-cards', $resolved['base_path'], 'spa admin: base_path uses admin/feature');
assertSame('/api/card-referential/', $resolved['api_url'], 'spa admin: api_url uses /api/card-referential/');

@unlink($tmpDir . '/dist/embed-manifest.json');
$broken = crResolveSpaManifest($tmpDir, 'cardref-cards', '');
assertSame(true, is_string($broken['error']) && $broken['error'] !== '', 'spa admin: missing manifest reports error');
@rmdir($tmpDir . '/dist');
@rmdir($tmpDir);
