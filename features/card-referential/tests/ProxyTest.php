<?php

require_once __DIR__ . '/../includes/proxy.php';
require_once __DIR__ . '/../includes/spa-host.php';

// Route allowlist & section mapping
assertSame(['write' => false, 'section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-lore', 'cardref-rulings', 'cardref-history', 'cardref-releases', 'cardref-index', 'cardref-formats', 'cardref-banlists']],
    crProxyMatchRoute('GET', '/api/referentials'), 'proxy: GET /api/referentials');
assertSame(['write' => false, 'section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-history']],
    crProxyMatchRoute('GET', '/api/artists'), 'proxy: GET /api/artists allows cardref-effects');
assertSame(null, crProxyMatchRoute('GET', '/api/admin/changes'), 'proxy: unscoped GET /api/admin/changes blocked (C8)');
assertSame(null, crProxyMatchRoute('PUT', '/api/admin/prints/ALT_CORE_B_AX_01_C/effects'), 'proxy: unused PUT /effects route removed');
assertSame(['write' => false, 'section' => 'cardref-history', 'anyOfSections' => CR_HISTORY_READ_SECTIONS],
    crProxyMatchRoute('GET', '/api/admin/history'), 'proxy: GET /api/admin/history');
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
assertSame(['write' => false, 'section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-lore', 'cardref-rulings', 'cardref-history', 'cardref-releases']],
    crProxyMatchRoute('GET', '/api/families/42'), 'proxy: GET /api/families/42 allows cardref-releases for rare diff highlighting');
assertSame(['write' => false, 'section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-releases']],
    crProxyMatchRoute('GET', '/api/admin/prints/stale'), 'proxy: GET stale prints');
assertSame(['write' => false, 'section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-index', 'cardref-releases']],
    crProxyMatchRoute('GET', '/api/admin/search-index'), 'proxy: GET search-index allows cardref-releases for badge');
assertSame(['write' => false, 'section' => 'cardref-lore'],
    crProxyMatchRoute('GET', '/api/admin/lore'), 'proxy: GET lore');
assertSame(['section' => 'cardref-lore', 'write' => true],
    crProxyMatchRoute('DELETE', '/api/admin/lore/01950f00-1234-7000-8000-000000000001'), 'proxy: DELETE lore');
assertSame(['write' => false, 'section' => 'cardref-rulings'],
    crProxyMatchRoute('GET', '/api/admin/rulings/scope-choices'), 'proxy: GET rulings scope-choices');
assertSame(['section' => 'cardref-rulings', 'write' => true],
    crProxyMatchRoute('PUT', '/api/admin/rulings/01950f00-1234-7000-8000-000000000001'), 'proxy: PUT ruling');
assertSame(['write' => false, 'section' => 'cardref-formats', 'anyOfSections' => ['cardref-formats', 'cardref-banlists']],
    crProxyMatchRoute('GET', '/api/formats'), 'proxy: GET formats');
assertSame(['section' => 'cardref-formats', 'write' => true],
    crProxyMatchRoute('POST', '/api/admin/formats/frontier/seasons/S6/activate'), 'proxy: POST activate season');
assertSame(['section' => 'cardref-banlists', 'write' => true],
    crProxyMatchRoute('POST', '/api/admin/banlist-groups/constructed/banlist'), 'proxy: POST group banlist');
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

// Removed unused GET routes stay blocked.
assertSame(null, crProxyMatchRoute('GET', '/api/families/42/uniques'), 'proxy: removed GET families/{id}/uniques blocked');
assertSame(null, crProxyMatchRoute('GET', '/api/families/42/history'), 'proxy: removed GET families/{id}/history blocked');
assertSame(null, crProxyMatchRoute('GET', '/api/sets/CORE/prints'), 'proxy: removed GET sets/{ref}/prints blocked');
assertSame(null, crProxyMatchRoute('GET', '/api/admin/history/schema'), 'proxy: removed GET admin/history/schema blocked');
assertSame(null, crProxyMatchRoute('GET', '/api/admin/releases/7'), 'proxy: removed GET admin/releases/{id} blocked');

// Disallowed routes (no fragment creation, no traversal, no arbitrary paths)
assertSame(null, crProxyMatchRoute('POST', '/api/admin/effect-fragments'), 'proxy: creating effect fragments is blocked');
assertSame(null, crProxyMatchRoute('DELETE', '/api/admin/families/42'), 'proxy: DELETE family blocked');
assertSame(null, crProxyMatchRoute('GET', '/api/families/../admin/releases'), 'proxy: path traversal blocked');
assertSame(null, crProxyMatchRoute('GET', 'api/families'), 'proxy: relative path blocked');

// Regex hardening: \z anchors reject trailing newlines on routing, publish-flag, and ref patterns.
assertSame(null, crProxyMatchRoute('GET', "/api/referentials\n"), 'regex: GET trailing newline rejected');
assertSame(null, crProxyMatchRoute('GET', "/api/cards/ALT_CORE_B_AX_01_C\n"), 'regex: GET card trailing newline rejected');
assertSame(null, crProxyMatchRoute('GET', "/api/admin/history/changes/42\n"), 'regex: GET change id trailing newline rejected');
assertSame(null, crProxyMatchRoute('GET', "/api/admin/history/batches/01950f00-1234-7000-8000-000000000001\n"), 'regex: GET batch UUID trailing newline rejected');
assertSame(null, crProxyMatchRoute('PATCH', "/api/admin/prints/ALT_CORE_B_AX_01_C\n"), 'regex: PATCH print trailing newline rejected');
assertSame(null, crProxyMatchRoute('PATCH', "/api/admin/sets/CORE\n"), 'regex: PATCH set trailing newline rejected');
assertSame(null, crProxyMatchRoute('PATCH', '/api/admin/sets/core'), 'regex: PATCH lowercase set rejected');
assertSame(null, crProxyMatchRoute('POST', "/api/admin/formats/frontier/seasons/S6/activate\n"), 'regex: POST activate season trailing newline rejected');
assertSame(false, crProxyWriteRequiresPublish('PATCH', "/api/admin/prints/ALT_CORE_B_AX_01_C\n", false, true), 'regex: publish guard rejects trailing newline');
assertSame(false, preg_match('/^' . CR_PRINT_REF_PATTERN . '\z/', "ALT_CORE_B_AX_01_C\n") === 1, 'regex: print ref rejects trailing newline');
assertSame(false, preg_match('/^' . CR_SET_REF_PATTERN . '\z/', "CORE\n") === 1, 'regex: set ref rejects trailing newline');
assertSame(false, preg_match('/^' . CR_PRINT_REF_PATTERN . '\z/', 'AB') === 1, 'regex: print ref requires >= 3 chars');

// Publish gate detection (C7: recursive & case-insensitive)
assertSame(false, crProxyRequestsPublish(['isPublic' => false]), 'publish check: draft print');
assertSame(true, crProxyRequestsPublish(['isPublic' => true]), 'publish check: top-level isPublic');
assertSame(true, crProxyRequestsPublish(['IsPublic' => true]), 'publish check: top-level PascalCase IsPublic');
assertSame(true, crProxyRequestsPublish(['ISPUBLIC' => true]), 'publish check: top-level UPPERCASE ISPUBLIC');
assertSame(true, crProxyRequestsPublish(['flags' => ['isPublic' => true]]), 'publish check: flags.isPublic');
assertSame(true, crProxyRequestsPublish(['Flags' => ['IsPublic' => true]]), 'publish check: PascalCase Flags.IsPublic');
assertSame(true, crProxyRequestsPublish(['initialPrint' => ['isPublic' => true]]), 'publish check: initialPrint.isPublic');
assertSame(true, crProxyRequestsPublish(['InitialPrint' => ['Flags' => ['isPUBLIC' => true]]]), 'publish check: deeply nested mixed-case isPublic');
assertSame(false, crProxyRequestsPublish(['initialPrint' => ['isPublic' => false]]), 'publish check: initialPrint draft');
assertSame(false, crProxyRequestsPublish(['isPublic' => 'true']), 'publish check: non-bool string ignored');

// Write JSON validation, single-decode reuse, size cap, duplicate-key re-encoding, and {} vs [] preservation (C7)
$dupPub = crProxyParseAndReencodeWriteJson('{"isPublic":false,"isPublic":true}');
assertSame(true, $dupPub['ok'], 'json re-encode: valid duplicate-key JSON accepted');
assertSame(true, $dupPub['requestsPublish'], 'json re-encode: last-wins duplicate isPublic=true caught');
assertSame('{"isPublic":true}', $dupPub['json'], 'json re-encode: duplicate key collapsed in canonical JSON');

$dupDraft = crProxyParseAndReencodeWriteJson('{"isPublic":true,"isPublic":false}');
assertSame(true, $dupDraft['ok'], 'json re-encode: duplicate trailing false accepted');
assertSame(false, $dupDraft['requestsPublish'], 'json re-encode: last-wins duplicate false');
assertSame('{"isPublic":false}', $dupDraft['json'], 'json re-encode: re-encoded JSON removes earlier true duplicate');

$mixedCasePub = crProxyParseAndReencodeWriteJson('{"isPublic":false,"IsPublic":true}');
assertSame(true, $mixedCasePub['ok'], 'json re-encode: mixed-case accepted for publish inspection');
assertSame(true, $mixedCasePub['requestsPublish'], 'json re-encode: mixed-case IsPublic=true caught');

$preserveShapes = crProxyParseAndReencodeWriteJson('{"flavorText":{},"lines":[],"zoom":1.0}');
assertSame(true, $preserveShapes['ok'], 'json re-encode: empty object & array valid');
assertSame('{"flavorText":{},"lines":[],"zoom":1.0}', $preserveShapes['json'], 'json re-encode: preserves {} vs [] and float zero fraction');

$tooBig = crProxyParseAndReencodeWriteJson('{"a":"' . str_repeat('x', 100) . '"}', 50);
assertSame(false, $tooBig['ok'], 'json re-encode: oversized body rejected');
assertSame(413, $tooBig['status'], 'json re-encode: oversized body returns 413');

$badJson = crProxyParseAndReencodeWriteJson('{not-json');
assertSame(false, $badJson['ok'], 'json re-encode: malformed JSON rejected');
assertSame(400, $badJson['status'], 'json re-encode: malformed JSON returns 400');

$preDecoded = crProxyDecodeWriteJson('{"stats":{"mainCost":2}}');
assertSame(true, $preDecoded['ok'], 'decode once: valid JSON object accepted');
$reusedAuth = crProxyAuthorizeWrite(
    ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => false, 'sections' => ['cardref-cards']],
    false,
    'PATCH',
    '/api/admin/prints/ALT_CORE_B_AX_01_C',
    ['section' => 'cardref-cards', 'write' => true],
    '{"stats":{"mainCost":2}}',
    $preDecoded
);
assertSame(['ok' => true, 'json' => '{"stats":{"mainCost":2}}', 'requiresPublish' => false], $reusedAuth, 'decode once: authorizeWrite reuses preDecoded AST');

// Logo upload classification, SVG size limit vs unsafe_svg, & XSS bypass defense (C9)
$svgCalled = 0;
$strictSvgStub = static function (string $s) use (&$svgCalled): bool {
    $svgCalled++;
    return stripos($s, '<script') === false && stripos($s, 'onload') === false && stripos($s, '<svg') !== false;
};
$pngBytes = CR_PNG_MAGIC . "IHDRdummy";
assertSame(
    ['ok' => true, 'mime' => 'image/png'],
    crProxyValidateLogoUpload($pngBytes, 'image/png', 'logo.png', $strictSvgStub),
    'logo upload: valid 8-byte PNG magic + image/png accepted'
);
$fakePngSvg = str_repeat(' ', 600) . '<SVG onload="alert(1)"><script>alert(1)</script></SVG>';
$svgCalledBefore = $svgCalled;
$resFakePng = crProxyValidateLogoUpload($fakePngSvg, 'text/plain', 'evil.png', $strictSvgStub);
assertSame(false, $resFakePng['ok'], 'logo upload: SVG disguised as .png with >512B padding rejected');
assertSame('unsafe_svg', $resFakePng['error'], 'logo upload: disguised SVG routed through validateSvgUpload');
assertSame($svgCalledBefore + 1, $svgCalled, 'logo upload: validator invoked on full-file <svg match');

$oversizedSvg = '<svg xmlns="http://www.w3.org/2000/svg">' . str_repeat(' ', 200) . '</svg>';
$svgCalledBeforeSize = $svgCalled;
$resOversizedSvg = crProxyValidateLogoUpload($oversizedSvg, 'image/svg+xml', 'big.svg', $strictSvgStub, 50);
assertSame(false, $resOversizedSvg['ok'], 'logo upload: oversized SVG rejected');
assertSame('svg_too_large', $resOversizedSvg['error'], 'logo upload: oversized SVG returns svg_too_large distinct from unsafe_svg');
assertSame($svgCalledBeforeSize, $svgCalled, 'logo upload: oversized SVG fails before DOM validator');

$resHtmlPng = crProxyValidateLogoUpload('<html><body>xss</body></html>', 'text/html', 'evil.png', $strictSvgStub);
assertSame(false, $resHtmlPng['ok'], 'logo upload: HTML disguised as .png rejected (never trust ext alone)');
assertSame('unsupported_format', $resHtmlPng['error'], 'logo upload: non-PNG non-SVG rejected as unsupported_format');

$resMagicWrongMime = crProxyValidateLogoUpload($pngBytes, 'application/octet-stream', 'logo.png', $strictSvgStub);
assertSame(false, $resMagicWrongMime['ok'], 'logo upload: PNG magic without finfo image/png rejected');

$paddedCleanSvg = str_repeat('<!-- pad -->', 60) . '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
assertSame(
    ['ok' => true, 'mime' => 'image/svg+xml'],
    crProxyValidateLogoUpload($paddedCleanSvg, 'text/plain', 'logo.txt', $strictSvgStub),
    'logo upload: clean SVG past 512 bytes validated and accepted'
);

// Source-art MIME, JSON Content-Type, image magic bytes, & color-space allowlists (I6, A2)
assertSame('image/png', crProxyNormalizeSourceArtMime('image/png'), 'source-art mime: png allowed');
assertSame('image/jpeg', crProxyNormalizeSourceArtMime('IMAGE/JPEG; charset=binary'), 'source-art mime: jpeg normalized');
assertSame('image/webp', crProxyNormalizeSourceArtMime('image/webp'), 'source-art mime: webp allowed');
assertSame(null, crProxyNormalizeSourceArtMime('image/svg+xml'), 'source-art mime: svg rejected');
assertSame(null, crProxyNormalizeSourceArtMime('text/html; charset=utf-8'), 'source-art mime: html rejected');
assertSame(null, crProxyNormalizeSourceArtMime(''), 'source-art mime: empty rejected');

assertSame('image/png', crProxyDetectAllowedImageMime(CR_PNG_MAGIC . 'IHDR', 'image/png'), 'image magic: valid PNG');
assertSame('image/jpeg', crProxyDetectAllowedImageMime(CR_JPEG_MAGIC . "\xE0test", 'image/jpeg'), 'image magic: valid JPEG');
assertSame('image/webp', crProxyDetectAllowedImageMime("RIFF\x00\x00\x00\x00WEBP", 'image/webp'), 'image magic: valid WEBP');
assertSame(null, crProxyDetectAllowedImageMime('<html>fake', 'image/png'), 'image magic: mismatched magic rejected');
assertSame(null, crProxyDetectAllowedImageMime(CR_PNG_MAGIC . 'IHDR', 'image/webp'), 'image magic: mismatched finfo rejected');
assertSame(null, crProxyDetectAllowedImageMime('<svg></svg>', 'image/svg+xml'), 'image magic: SVG rejected for card image upload');

assertSame(true, crProxyIsJsonContentType('application/json'), 'json ct: application/json accepted');
assertSame(true, crProxyIsJsonContentType('application/problem+json; charset=utf-8'), 'json ct: problem+json accepted');
assertSame(true, crProxyIsJsonContentType('application/vnd.altered+json'), 'json ct: structured +json accepted');
assertSame(false, crProxyIsJsonContentType('text/html; charset=utf-8'), 'json ct: text/html rejected');
assertSame(false, crProxyIsJsonContentType('text/plain'), 'json ct: text/plain rejected');
assertSame(false, crProxyIsJsonContentType(''), 'json ct: empty rejected');

assertSame('adobe-rgb', crProxyNormalizeSourceColorSpace('Adobe-RGB '), 'source-art color space: adobe-rgb allowed');
assertSame('srgb', crProxyNormalizeSourceColorSpace('sRGB'), 'source-art color space: srgb allowed');
assertSame(null, crProxyNormalizeSourceColorSpace('cmyk'), 'source-art color space: unknown value rejected');
assertSame(null, crProxyNormalizeSourceColorSpace(''), 'source-art color space: empty rejected');

// upload-images.php RBAC, origin, size, magic+finfo MIME, & malformed field validation
$webpMagic = "RIFF\x10\x00\x00\x00WEBP";
$stubFileBuilder = static fn(array $f, string $mime): string => "FILE:{$f['name']}:{$mime}";
$alwaysUploaded = static fn(string $p): bool => true;
$smallSize = static fn(string $p): int => 1024;
$webpMime = static fn(string $p): string => 'image/webp';
$webpHead = static fn(string $p): string => $webpMagic;

$artCfgDenied = crProxyPrepareImageUploadFields(false, ['artConfig' => '{"zoom":120}'], [], $stubFileBuilder);
assertSame(false, $artCfgDenied['ok'], 'upload-images: artConfig denied without cardref-cards edit perm');
assertSame(403, $artCfgDenied['status'], 'upload-images: artConfig without cardref-cards returns 403');

$artCfgAllowed = crProxyPrepareImageUploadFields(true, ['artConfig' => '{"zoom":120}'], [], $stubFileBuilder);
assertSame(true, $artCfgAllowed['ok'], 'upload-images: artConfig allowed with cardref-cards edit perm');
assertSame('{"zoom":120}', $artCfgAllowed['fields']['artConfig'] ?? null, 'upload-images: artConfig forwarded');

$nonScalarArtConfig = crProxyPrepareImageUploadFields(true, ['artConfig' => ['zoom' => 120]], [], $stubFileBuilder);
assertSame(false, $nonScalarArtConfig['ok'], 'upload-images: non-scalar artConfig rejected');
assertSame(422, $nonScalarArtConfig['status'], 'upload-images: non-scalar artConfig returns 422');

$nonScalarReason = crProxyPrepareImageUploadFields(true, ['artConfig' => '{}', 'reason' => ['bad']], [], $stubFileBuilder);
assertSame(false, $nonScalarReason['ok'], 'upload-images: non-scalar reason rejected');
assertSame(422, $nonScalarReason['status'], 'upload-images: non-scalar reason returns 422');

$emptyArtCfgRelease = crProxyPrepareImageUploadFields(
    false,
    ['artConfig' => '   ', 'reason' => 'regen'],
    ['sd_en' => ['error' => UPLOAD_ERR_OK, 'tmp_name' => '/tmp/en.webp', 'name' => 'en.webp', 'type' => 'image/fake']],
    $stubFileBuilder,
    $alwaysUploaded,
    $smallSize,
    $webpMime,
    $webpHead,
    2048
);
assertSame(true, $emptyArtCfgRelease['ok'], 'upload-images: blank artConfig with release editor allowed');
assertSame(false, isset($emptyArtCfgRelease['fields']['artConfig']), 'upload-images: blank artConfig omitted from forwarded fields');
assertSame('FILE:en.webp:image/webp', $emptyArtCfgRelease['fields']['sd_en'] ?? null, 'upload-images: verified finfo+magic MIME used instead of client type');

$notUploaded = crProxyPrepareImageUploadFields(
    true,
    [],
    ['sd_en' => ['error' => UPLOAD_ERR_OK, 'tmp_name' => '/etc/passwd', 'name' => 'en.webp', 'type' => 'image/webp']],
    $stubFileBuilder,
    static fn(string $p): bool => false,
    $smallSize,
    $webpMime,
    $webpHead,
    2048
);
assertSame(false, $notUploaded['ok'], 'upload-images: non-uploaded tmp_name rejected');
assertSame(422, $notUploaded['status'], 'upload-images: non-uploaded tmp_name returns 422');

$oversizedImg = crProxyPrepareImageUploadFields(
    true,
    [],
    ['sd_en' => ['error' => UPLOAD_ERR_OK, 'tmp_name' => '/tmp/big.webp', 'name' => 'big.webp', 'type' => 'image/webp']],
    $stubFileBuilder,
    $alwaysUploaded,
    static fn(string $p): int => 4096,
    $webpMime,
    $webpHead,
    2048
);
assertSame(false, $oversizedImg['ok'], 'upload-images: oversized image rejected');
assertSame(422, $oversizedImg['status'], 'upload-images: oversized image returns 422');

$badMimeImg = crProxyPrepareImageUploadFields(
    true,
    [],
    ['sd_en' => ['error' => UPLOAD_ERR_OK, 'tmp_name' => '/tmp/bad.webp', 'name' => 'bad.webp', 'type' => 'image/webp']],
    $stubFileBuilder,
    $alwaysUploaded,
    $smallSize,
    static fn(string $p): string => 'text/html',
    static fn(string $p): string => '<html>evil</html>',
    2048
);
assertSame(false, $badMimeImg['ok'], 'upload-images: spoofed MIME rejected');
assertSame(422, $badMimeImg['status'], 'upload-images: spoofed MIME returns 422');
assertSame('unsupported_media_type', $badMimeImg['error'], 'upload-images: spoofed MIME reports unsupported_media_type');

$sourceDenied = crProxyPrepareImageUploadFields(
    false,
    [],
    ['source' => ['error' => UPLOAD_ERR_OK, 'tmp_name' => '/tmp/src.png', 'name' => 'src.png', 'type' => 'image/png']],
    $stubFileBuilder
);
assertSame(false, $sourceDenied['ok'], 'upload-images: source file denied without cardref-cards edit perm');
assertSame(403, $sourceDenied['status'], 'upload-images: source file returns 403');

$arrayUpload = crProxyPrepareImageUploadFields(
    true,
    [],
    ['sd_en' => ['error' => [UPLOAD_ERR_OK], 'tmp_name' => ['/tmp/en.webp'], 'name' => ['en.webp'], 'type' => ['image/webp']]],
    $stubFileBuilder
);
assertSame(false, $arrayUpload['ok'], 'upload-images: array upload sd_en[] rejected cleanly');
assertSame(422, $arrayUpload['status'], 'upload-images: array upload sd_en[] returns 422 without warning');

// Write permission evaluation (RAA-033 parity without global adminCurrentSection)
$superGroup = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'can_readonly_all' => true, 'sections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog']];
$roGroup    = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => false, 'can_readonly_all' => true, 'sections' => ['cardref-cards']];
$pubNoEdit  = ['can_access_admin' => true, 'can_edit' => false, 'can_publish' => true, 'can_readonly_all' => true, 'sections' => ['cardref-cards']];
assertSame(true,  crProxyEvaluateWritePerm($superGroup, 'cardref-cards', false), 'write perm: super admin edits cardref-cards');
assertSame(true,  crProxyEvaluateWritePerm($superGroup, 'cardref-cards', true),  'write perm: super admin publishes cardref-cards');
assertSame(false, crProxyEvaluateWritePerm($superGroup, '', false),              'write perm: empty section fails closed');
assertSame(true,  crProxyEvaluateWritePerm($roGroup, 'cardref-cards', false),    'write perm: editor edits owned section');
assertSame(false, crProxyEvaluateWritePerm($roGroup, 'cardref-cards', true),     'write perm: non-publisher cannot publish');
assertSame(false, crProxyEvaluateWritePerm($pubNoEdit, 'cardref-cards', true),   'write perm: publish requires both can_edit and can_publish');
assertSame(false, crProxyEvaluateWritePerm($roGroup, 'cardref-catalog', false),  'write perm: readonly-all cannot edit unowned section');
assertSame(false, crProxyEvaluateWritePerm(null, 'cardref-cards', false),        'write perm: null group denied');

// Strict revert payload validation (incl. dryRun: 1, multibyte 500 vs 501, >int64, trailing newline)
assertSame(['ok' => true, 'path' => '/api/admin/history/changes/42/revert', 'dryRun' => false, 'reason' => null, 'expectedMode' => null],
    crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'dryRun' => 'false', 'reason' => '   ']), 'revert payload: string "false" dryRun stays false, blank reason becomes null');
assertSame(false,
    crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'dryRun' => 1])['dryRun'], 'revert payload: int 1 dryRun stays false (strict bool)');
assertSame(true,
    crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'reason' => str_repeat('é', 500)])['ok'], 'revert payload: 500 multibyte UTF-8 chars allowed');
assertSame(false,
    crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'reason' => str_repeat('é', 501)])['ok'], 'revert payload: 501 multibyte UTF-8 chars rejected');
assertSame(['ok' => true, 'path' => '/api/admin/history/batches/01950f00-1234-7000-8000-000000000001/revert', 'dryRun' => true, 'reason' => 'undo', 'expectedMode' => 'discard_draft'],
    crProxyValidateRevertPayload(['kind' => 'batch', 'id' => '01950f00-1234-7000-8000-000000000001', 'dryRun' => true, 'reason' => ' undo ', 'expectedMode' => 'discard_draft']), 'revert payload: valid batch UUID + expectedMode');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'expectedMode' => 'unknown'])['ok'], 'revert payload: invalid expectedMode rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'expectedMode' => ['bad']])['ok'], 'revert payload: non-string expectedMode rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '0'])['ok'], 'revert payload: id 0 rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '10000000000000000000'])['ok'], 'revert payload: >int64 20-digit id rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => "42\n"])['ok'], 'revert payload: trailing newline id rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'batch', 'id' => "01950f00-1234-7000-8000-000000000001\n"])['ok'], 'revert payload: trailing newline batch UUID rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'reason' => str_repeat('a', 501)])['ok'], 'revert payload: reason > 500 chars rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'batch', 'id' => 'not-a-uuid'])['ok'], 'revert payload: malformed UUID rejected');
assertSame(false, crProxyValidateRevertPayload(['kind' => 'change', 'id' => '42', 'reason' => ['bad']])['ok'], 'revert payload: non-string reason rejected');

// Actor capability headers (incl. cardref-releases read-only pending-change inspection)
$allDomains = ['cards', 'effects', 'catalog', 'lore', 'rulings', 'banlists', 'formats'];
$catalogOnlyPub = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'sections' => ['cardref-catalog']];
assertSame($allDomains, crProxyEvaluateActorCapabilities(null, true)['editable'], 'caps: super admin editable all domains');
assertSame(true, crProxyEvaluateActorCapabilities(null, true)['canPublishCards'], 'caps: super admin canPublishCards');
assertSame([], crProxyEvaluateActorCapabilities(null, false)['readable'], 'caps: null non-super denied');
$cardsOnly = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => false, 'can_readonly_all' => false, 'sections' => ['cardref-cards']];
assertSame(['readable' => ['cards'], 'editable' => ['cards'], 'canPublishCards' => false], crProxyEvaluateActorCapabilities($cardsOnly, false), 'caps: cards-only editor isolated');
$histReader = ['can_access_admin' => true, 'can_edit' => false, 'can_publish' => false, 'can_readonly_all' => false, 'sections' => ['cardref-history']];
assertSame($allDomains, crProxyEvaluateActorCapabilities($histReader, false)['readable'], 'caps: history viewer reads all domains');
assertSame([], crProxyEvaluateActorCapabilities($histReader, false)['editable'], 'caps: history viewer cannot edit');
$releasesOnly = ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'can_readonly_all' => false, 'sections' => ['cardref-releases']];
assertSame(
    ['readable' => $allDomains, 'editable' => [], 'canPublishCards' => false],
    crProxyEvaluateActorCapabilities($releasesOnly, false),
    'caps: cardref-releases reads all domains for pending changes without domain edit or card publish escalation'
);
assertSame(false, crProxyGroupCanEditAnyDomain($releasesOnly, false), 'domain edit gate: cardref-releases alone cannot revert domain changes');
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
    ['X-Actor-Readable-Domains: cards'],
    crProxySanitizeExtraHeaders(['X-Actor-Readable-Domains: cards', "X-Evil: a\r\nX-Injected: b", '']),
    'sanitize headers: strips CRLF and empty lines'
);

// SPA admin manifest resolution (valid, malformed JSON, missing)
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

file_put_contents($tmpDir . '/dist/embed-manifest.json', '{malformed-json');
$malformed = crResolveSpaManifest($tmpDir, 'cardref-cards', '');
assertSame(true, is_string($malformed['error']) && str_contains($malformed['error'], 'Invalid'), 'spa admin: malformed manifest JSON reports error');

@unlink($tmpDir . '/dist/embed-manifest.json');
$broken = crResolveSpaManifest($tmpDir, 'cardref-cards', '');
assertSame(true, is_string($broken['error']) && $broken['error'] !== '', 'spa admin: missing manifest reports error');
@rmdir($tmpDir . '/dist');
@rmdir($tmpDir);

// Publication-status flag detection (any non-null isPublic, both directions)
assertSame(true, crProxyTouchesPublicFlag(['flags' => ['isPublic' => false]]), 'touches flag: flags.isPublic=false');
assertSame(true, crProxyTouchesPublicFlag(['Flags' => ['IsPublic' => true]]), 'touches flag: PascalCase true');
assertSame(true, crProxyTouchesPublicFlag((object) ['initialPrint' => (object) ['ISPUBLIC' => false]]), 'touches flag: nested stdClass UPPERCASE');
assertSame(false, crProxyTouchesPublicFlag(['flags' => ['isPublic' => null]]), 'touches flag: explicit null is a CardApi no-op');
assertSame(false, crProxyTouchesPublicFlag(['stats' => ['mainCost' => 3], 'flags' => ['isOwnerless' => true]]), 'touches flag: unrelated flags');
$dupUnpub = crProxyParseAndReencodeWriteJson('{"flags":{"isPublic":true,"isPublic":false}}');
assertSame([true, false, true], [$dupUnpub['ok'], $dupUnpub['requestsPublish'], $dupUnpub['touchesPublicFlag']], 'json re-encode: last-wins duplicate unpublish still touches flag');

// Which writes need publish permission (pure route + payload decision)
assertSame(true, crProxyWriteRequiresPublish('PATCH', '/api/admin/prints/ALT_CORE_B_AX_01_C', false, true), 'requires publish: PATCH print unpublish');
assertSame(true, crProxyWriteRequiresPublish('patch', '/api/admin/prints/ALT_CORE_B_AX_01_C', false, true), 'requires publish: method case-insensitive');
assertSame(false, crProxyWriteRequiresPublish('POST', '/api/admin/prints', false, true), 'requires publish: POST alt-art draft creation allowed');
assertSame(false, crProxyWriteRequiresPublish('POST', '/api/admin/families/42/variants', false, true), 'requires publish: POST variant draft creation allowed');
assertSame(false, crProxyWriteRequiresPublish('PATCH', '/api/admin/prints/ALT_CORE_B_AX_01_C', false, false), 'requires publish: plain stats PATCH');
assertSame(true, crProxyWriteRequiresPublish('POST', '/api/admin/families', true, true), 'requires publish: public creation');

// Full role x action RBAC matrix, evaluated through the SAME crProxyAuthorizeWrite() gate as api/cardapi.php.
$roleMatrix = [
    'null_group' => [
        'group' => null, 'super' => false,
        'canEditCards' => false, 'canPublishCards' => false, 'canEditAny' => false,
        'expectReadable' => [], 'expectEditable' => [],
    ],
    'no_admin_access' => [
        'group' => ['can_access_admin' => false, 'can_edit' => true, 'can_publish' => true, 'can_readonly_all' => true, 'sections' => ['cardref-cards']],
        'super' => false,
        'canEditCards' => false, 'canPublishCards' => false, 'canEditAny' => false,
        'expectReadable' => [], 'expectEditable' => [],
    ],
    'cards_readonly' => [
        'group' => ['can_access_admin' => true, 'can_edit' => false, 'can_publish' => false, 'can_readonly_all' => false, 'sections' => ['cardref-cards']],
        'super' => false,
        'canEditCards' => false, 'canPublishCards' => false, 'canEditAny' => false,
        'expectReadable' => ['cards'], 'expectEditable' => [],
    ],
    'pubNoEdit' => [
        'group' => ['can_access_admin' => true, 'can_edit' => false, 'can_publish' => true, 'can_readonly_all' => false, 'sections' => ['cardref-cards']],
        'super' => false,
        'canEditCards' => false, 'canPublishCards' => false, 'canEditAny' => false,
        'expectReadable' => ['cards'], 'expectEditable' => [],
    ],
    'readonly_all' => [
        'group' => ['can_access_admin' => true, 'can_edit' => false, 'can_publish' => false, 'can_readonly_all' => true, 'sections' => []],
        'super' => false,
        'canEditCards' => false, 'canPublishCards' => false, 'canEditAny' => false,
        'expectReadable' => $allDomains, 'expectEditable' => [],
    ],
    'history_only' => [
        'group' => ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'can_readonly_all' => false, 'sections' => ['cardref-history']],
        'super' => false,
        'canEditCards' => false, 'canPublishCards' => false, 'canEditAny' => false,
        'expectReadable' => $allDomains, 'expectEditable' => [],
    ],
    'releases_only' => [
        'group' => ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'can_readonly_all' => false, 'sections' => ['cardref-releases']],
        'super' => false,
        'canEditCards' => false, 'canPublishCards' => false, 'canEditAny' => false,
        'expectReadable' => $allDomains, 'expectEditable' => [],
    ],
    'cards_editor' => [
        'group' => ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => false, 'can_readonly_all' => false, 'sections' => ['cardref-cards']],
        'super' => false,
        'canEditCards' => true, 'canPublishCards' => false, 'canEditAny' => true,
        'expectReadable' => ['cards'], 'expectEditable' => ['cards'],
    ],
    'cards_publisher' => [
        'group' => ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'can_readonly_all' => false, 'sections' => ['cardref-cards']],
        'super' => false,
        'canEditCards' => true, 'canPublishCards' => true, 'canEditAny' => true,
        'expectReadable' => ['cards'], 'expectEditable' => ['cards'],
    ],
    'other_section_publisher' => [
        'group' => ['can_access_admin' => true, 'can_edit' => true, 'can_publish' => true, 'can_readonly_all' => true, 'sections' => ['cardref-catalog']],
        'super' => false,
        'canEditCards' => false, 'canPublishCards' => false, 'canEditAny' => true,
        'expectReadable' => $allDomains, 'expectEditable' => ['catalog'],
    ],
    'super_admin' => [
        'group' => null, 'super' => true,
        'canEditCards' => true, 'canPublishCards' => true, 'canEditAny' => true,
        'expectReadable' => $allDomains, 'expectEditable' => $allDomains,
    ],
];

$printPath = '/api/admin/prints/ALT_CORE_B_AX_01_C';
$actionPayloads = [
    'draft_create'         => ['method' => 'POST',  'path' => '/api/admin/families',             'raw' => '{"initialPrint":{"isPublic":false}}',             'needsPublish' => false],
    'variant_draft_create' => ['method' => 'POST',  'path' => '/api/admin/families/42/variants', 'raw' => '{"raritySegment":"R1","isPublic":false}',         'needsPublish' => false],
    'alt_art_draft_create' => ['method' => 'POST',  'path' => '/api/admin/prints',               'raw' => '{"sourceReference":"ALT_CORE_B_AX_01_C","isPublic":false}', 'needsPublish' => false],
    'draft_edit_stats'     => ['method' => 'PATCH', 'path' => $printPath,                        'raw' => '{"stats":{"mainCost":3}}',                        'needsPublish' => false],
    'null_flag_noop'       => ['method' => 'PATCH', 'path' => $printPath,                        'raw' => '{"flags":{"isPublic":null}}',                     'needsPublish' => false],
    'empty_body'           => ['method' => 'PATCH', 'path' => $printPath,                        'raw' => '',                                                'needsPublish' => false],
    'unpublish_flag'       => ['method' => 'PATCH', 'path' => $printPath,                        'raw' => '{"flags":{"isPublic":false}}',                    'needsPublish' => true],
    'unpublish_pascal'     => ['method' => 'PATCH', 'path' => $printPath,                        'raw' => '{"Flags":{"IsPublic":false}}',                    'needsPublish' => true],
    'unpublish_dup_key'    => ['method' => 'PATCH', 'path' => $printPath,                        'raw' => '{"flags":{"isPublic":true,"isPublic":false}}',    'needsPublish' => true],
    'publish_direct'       => ['method' => 'PATCH', 'path' => $printPath,                        'raw' => '{"flags":{"isPublic":true}}',                     'needsPublish' => true],
    'publish_nested_ic'    => ['method' => 'POST',  'path' => '/api/admin/families',             'raw' => '{"InitialPrint":{"Flags":{"ISPUBLIC":true}}}',    'needsPublish' => true],
];

foreach ($roleMatrix as $roleName => $spec) {
    $caps = crProxyEvaluateActorCapabilities($spec['group'], $spec['super']);
    assertSame($spec['expectReadable'], $caps['readable'], "matrix {$roleName}: readable domains");
    assertSame($spec['expectEditable'], $caps['editable'], "matrix {$roleName}: editable domains");
    assertSame($spec['canPublishCards'], $caps['canPublishCards'], "matrix {$roleName}: canPublishCards");
    assertSame($spec['canEditAny'], crProxyGroupCanEditAnyDomain($spec['group'], $spec['super']), "matrix {$roleName}: can revert (edits any domain)");

    $headers = crProxyFormatCapabilityHeaders($caps, true);
    $expectedReadHeader = 'X-Actor-Readable-Domains: ' . ($spec['expectReadable'] !== [] ? implode(',', $spec['expectReadable']) : 'none');
    $expectedEditHeader = 'X-Actor-Editable-Domains: ' . ($spec['expectEditable'] !== [] ? implode(',', $spec['expectEditable']) : 'none');
    $expectedPubHeader  = 'X-Actor-Can-Publish-Cards: ' . ($spec['canPublishCards'] ? 'true' : 'false');
    assertSame([$expectedReadHeader, $expectedEditHeader, $expectedPubHeader], $headers, "matrix {$roleName}: formatted headers");

    foreach ($actionPayloads as $actionName => $action) {
        $rule = crProxyMatchRoute($action['method'], $action['path']);
        assertSame(['section' => 'cardref-cards', 'write' => true], $rule, "matrix {$roleName}/{$actionName}: route allowed");
        $result = crProxyAuthorizeWrite($spec['group'], $spec['super'], $action['method'], $action['path'], $rule, $action['raw']);

        if (!$spec['canEditCards']) {
            $expectedOutcome = [false, 403, 'forbidden'];
        } elseif ($action['needsPublish'] && !$spec['canPublishCards']) {
            $expectedOutcome = [false, 403, 'publish_forbidden'];
        } else {
            $expectedOutcome = [true, null, null];
        }
        assertSame($expectedOutcome, [$result['ok'], $result['status'] ?? null, $result['error'] ?? null], "matrix {$roleName}/{$actionName}: authorization outcome");
        if ($result['ok']) {
            assertSame($action['needsPublish'], $result['requiresPublish'], "matrix {$roleName}/{$actionName}: requiresPublish");
        }
    }
}

// Pinned regressions (P1 #4): an editor without can_publish can no longer unpublish a live print.
assertSame(
    ['ok' => false, 'status' => 403, 'error' => 'publish_forbidden', 'detail' => 'Changing publication status (isPublic) requires publish permission.'],
    crProxyAuthorizeWrite($roleMatrix['cards_editor']['group'], false, 'PATCH', $printPath, ['section' => 'cardref-cards', 'write' => true], '{"flags":{"isPublic":false}}'),
    'regression: cards_editor PATCH unpublish -> 403 publish_forbidden'
);
assertSame(
    ['ok' => false, 'status' => 403, 'error' => 'publish_forbidden', 'detail' => 'Publishing (isPublic = true) requires publish permission.'],
    crProxyAuthorizeWrite($roleMatrix['cards_editor']['group'], false, 'PATCH', $printPath, ['section' => 'cardref-cards', 'write' => true], '{"flags":{"isPublic":true}}'),
    'regression: cards_editor PATCH publish -> 403 publish_forbidden'
);
assertSame(
    ['ok' => true, 'json' => '{"flags":{"isPublic":false}}', 'requiresPublish' => true],
    crProxyAuthorizeWrite($roleMatrix['cards_publisher']['group'], false, 'PATCH', $printPath, ['section' => 'cardref-cards', 'write' => true], '{"flags":{"isPublic":true,"isPublic":false}}'),
    'regression: publisher unpublish forwards canonical last-wins JSON'
);
assertSame(
    ['ok' => false, 'status' => 400, 'error' => 'invalid_json', 'detail' => 'Expected a valid JSON object or array body.'],
    crProxyAuthorizeWrite($roleMatrix['cards_editor']['group'], false, 'PATCH', $printPath, ['section' => 'cardref-cards', 'write' => true], '{"flags":'),
    'gate: malformed JSON rejected after edit check'
);

// Endpoint contract checks across api/*.php and includes/proxy.php
$cardApiSrc = (string) file_get_contents(__DIR__ . '/../api/cardapi.php');
assertSame(true, str_contains($cardApiSrc, 'crProxyAuthorizeWrite('), 'api/cardapi.php delegates to crProxyAuthorizeWrite()');
assertSame(true, str_contains($cardApiSrc, 'crProxyDecodeWriteJson('), 'api/cardapi.php decodes write JSON once via crProxyDecodeWriteJson()');
assertSame(true, str_contains($cardApiSrc, 'crProxyRelayUpstreamJson('), 'api/cardapi.php relays responses via crProxyRelayUpstreamJson()');
assertSame(true, str_contains($cardApiSrc, 'try {') && str_contains($cardApiSrc, "saveSetting('uniques_frontier_format'") && str_contains($cardApiSrc, 'error_log('),
    'api/cardapi.php wraps saveSetting(uniques_frontier_format) in try/catch + error_log');
assertSame(true, str_contains($cardApiSrc, 'CR_SLUG_PATTERN') && str_contains($cardApiSrc, '\\z'),
    'api/cardapi.php uses CR_SLUG_PATTERN and \\z anchor');

$sourceArtSrc = (string) file_get_contents(__DIR__ . '/../api/source-art.php');
assertSame(true, str_contains($sourceArtSrc, 'CR_PRINT_REF_PATTERN') && str_contains($sourceArtSrc, '\\z'),
    'api/source-art.php uses CR_PRINT_REF_PATTERN and \\z anchor');
assertSame(true, str_contains($sourceArtSrc, 'crProxyCurlExec(') && str_contains($sourceArtSrc, 'CR_SOURCE_ART_MAX_BYTES'),
    'api/source-art.php uses shared crProxyCurlExec() with response byte cap');
assertSame(true, str_contains($sourceArtSrc, 'crProxyIsJsonContentType('),
    'api/source-art.php checks Content-Type before relaying error bodies');

$uploadImgSrc = (string) file_get_contents(__DIR__ . '/../api/upload-images.php');
assertSame(true, str_contains($uploadImgSrc, 'CR_PRINT_REF_PATTERN') && str_contains($uploadImgSrc, '\\z'),
    'api/upload-images.php uses CR_PRINT_REF_PATTERN and \\z anchor');

$uploadLogoSrc = (string) file_get_contents(__DIR__ . '/../api/upload-logo.php');
assertSame(true, str_contains($uploadLogoSrc, 'CR_SET_REF_PATTERN') && str_contains($uploadLogoSrc, '\\z') && str_contains($uploadLogoSrc, 'is_uploaded_file('),
    'api/upload-logo.php uses CR_SET_REF_PATTERN, \\z anchor, and is_uploaded_file()');

$contextSrc = (string) file_get_contents(__DIR__ . '/../api/context.php');
assertSame(false, str_contains($contextSrc, 'ui.php'), 'api/context.php no longer requires deleted ui.php');
assertSame(false, str_contains($contextSrc, "'csrf'"), 'api/context.php drops unused csrf field');
assertSame(true, str_contains($contextSrc, "spaPublicServiceUrl('COMMUNITY_CDN')"), 'api/context.php reuses spaPublicServiceUrl(COMMUNITY_CDN)');
assertSame(true, str_contains($contextSrc, 'crCardsDataRepoUrl()'), 'api/context.php uses crCardsDataRepoUrl()');
assertSame(1, substr_count($contextSrc, 'crProxyCurrentActor('), 'api/context.php resolves actor once instead of per section');
assertSame(true, str_contains($contextSrc, "\$key === 'cards'"), 'api/context.php exposes canPublish on cards only');

$proxyPhpSrc = (string) file_get_contents(__DIR__ . '/../includes/proxy.php');
assertSame(false, str_contains($proxyPhpSrc, 'function crCommunityCdnUrl('), 'includes/proxy.php removed duplicate crCommunityCdnUrl()');
assertSame(true, str_contains($proxyPhpSrc, '$curlOptions[CURLOPT_FOLLOWLOCATION] = false;'), 'includes/proxy.php enforces CURLOPT_FOLLOWLOCATION => false unconditionally');
assertSame(true, str_contains($proxyPhpSrc, 'crProxyRelayUpstreamJson($res);'), 'includes/proxy.php multipart relay validates JSON/204 via crProxyRelayUpstreamJson()');
