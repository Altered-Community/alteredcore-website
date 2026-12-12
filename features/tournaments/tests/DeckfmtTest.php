<?php
// Decode-only port of altered-bga-api's DeckfmtCodec: the blobs below are the
// exact strings altered-bga-api emits (asserted on its side by
// DeckfmtTests.EncodeList_ProducesExpectedOutput / DecodeList_StillDecodesV1Blobs).
require_once __DIR__ . '/../inc/Deckfmt/Deckfmt.php';

use TournamentReports\Deckfmt\Deckfmt;
use TournamentReports\Deckfmt\DeckfmtConfig;

function trDeckfmtRefs(string $blob): array
{
    $res = Deckfmt::decode($blob);
    if (!$res['ok']) {
        return ['error' => $res['error']];
    }
    return array_map(fn ($c) => $c['quantity'] . ' ' . $c['reference'], $res['cards']);
}

assertSame(2, DeckfmtConfig::latest(), 'latest Deckfmt version is 2');

$core = ['1 ALT_CORE_B_YZ_02_C', '3 ALT_CORE_B_LY_28_C', '2 ALT_CORE_B_NE_01_C'];
assertSame($core, trDeckfmtRefs('IBAg3gh24LwQ'), 'v2 CORE blob decodes');
assertSame($core, trDeckfmtRefs('EBAg3gh24LwQ'), 'v1 CORE blob still decodes');

// MUSUBI: 5 bits in v1 (max 31), 7 bits in v2 (cards go up to 74).
assertSame(['1 ALT_MUSUBI_B_LY_06_C'], trDeckfmtRefs('EBEQWzAA'), 'v1 MUSUBI blob keeps its 5-bit number');
assertSame(['1 ALT_MUSUBI_B_BR_74_R1'], trDeckfmtRefs('IBEQWpRA'), 'v2 MUSUBI_74 decodes');

assertSame(['1 ALT_EOLETOP_A_YZ_105_C'], trDeckfmtRefs('IBFAVbSA'), 'v2 EOLETOP (set id 20) decodes');
assertSame('EOLEOP', DeckfmtConfig::for(2)->setById(21)['code'], 'set id 21 is EOLEOP');

// Tables published by CardApi (RemoteTables): a later revision may only add codes.
$v2 = DeckfmtConfig::tables()[2];
$withSet = $v2;
$withSet['revision'] = 2;
$withSet['sets'][] = ['id' => 22, 'code' => 'ZZTEST', 'numberInFactionBits' => 8, 'legacyRarityBits' => false];
assertSame(null, DeckfmtConfig::cannotReplace($v2, $withSet), 'a revision that adds a set can replace the table');
$changed = $v2;
$changed['revision'] = 2;
$changed['sets'][16]['numberInFactionBits'] = 5;
assertSame('set 17 (MUSUBI) changed or removed', DeckfmtConfig::cannotReplace($v2, $changed), 'a revision that changes a set cannot');

$tables = \TournamentReports\Deckfmt\RemoteTables::apply(DeckfmtConfig::tables(), [2 => $withSet, 3 => ['version' => 3, 'revision' => 1] + $withSet]);
assertSame([1 => 1, 2 => 2, 3 => 1], array_map(fn ($t) => $t['revision'], $tables), 'apply: newer revision and new version added');
assertSame($v2, \TournamentReports\Deckfmt\RemoteTables::apply([2 => $v2], [2 => $changed])[2], 'apply: an incompatible revision is skipped');
assertSame($v2, \TournamentReports\Deckfmt\RemoteTables::apply([2 => $v2], [2 => ['version' => 2, 'revision' => 3]])[2], 'apply: a file that is not a table is skipped');

DeckfmtConfig::useTables([2 => $withSet] + DeckfmtConfig::tables());
assertSame('ZZTEST', DeckfmtConfig::for(2)->setById(22)['code'], 'a published set decodes once its table is in use');
DeckfmtConfig::useTables(null);

// PFB-010: tightened RemoteTables::isTable() validation & BitstreamReader bounds.
foreach (DeckfmtConfig::tables() as $ver => $tbl) {
    assertSame(true, \TournamentReports\Deckfmt\RemoteTables::isTable($tbl), "PFB-010: embedded v{$ver} table passes isTable()");
}
$badBits = $v2;
$badBits['sets'][0]['numberInFactionBits'] = 0;
assertSame(false, \TournamentReports\Deckfmt\RemoteTables::isTable($badBits), 'PFB-010: rejects numberInFactionBits=0');
$badBits['sets'][0]['numberInFactionBits'] = 25;
assertSame(false, \TournamentReports\Deckfmt\RemoteTables::isTable($badBits), 'PFB-010: rejects numberInFactionBits=25');
$badCode = $v2;
$badCode['sets'][0]['code'] = '../EVIL';
assertSame(false, \TournamentReports\Deckfmt\RemoteTables::isTable($badCode), 'PFB-010: rejects unsafe set code');
$badSetRow = $v2;
$badSetRow['sets'][] = 'not-an-array';
assertSame(false, \TournamentReports\Deckfmt\RemoteTables::isTable($badSetRow), 'PFB-010: rejects non-array set entry');
$badProducts = $v2;
$badProducts['products'] = 'not-an-array';
assertSame(false, \TournamentReports\Deckfmt\RemoteTables::isTable($badProducts), 'PFB-010: rejects non-array products');

$threwNeg = false;
try {
    (new \TournamentReports\Deckfmt\BitstreamReader("\x00\x00"))->readSync(-1);
} catch (\TournamentReports\Deckfmt\DecodingException $e) {
    $threwNeg = true;
}
assertSame(true, $threwNeg, 'PFB-010: BitstreamReader::readSync rejects negative bit length');
$threwBig = false;
try {
    (new \TournamentReports\Deckfmt\BitstreamReader(str_repeat("\x00", 16)))->readSync(57);
} catch (\TournamentReports\Deckfmt\DecodingException $e) {
    $threwBig = true;
}
assertSame(true, $threwBig, 'PFB-010: BitstreamReader::readSync rejects bit length > 56');
