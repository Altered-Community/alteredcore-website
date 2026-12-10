<?php
// Tests for features/cards/includes/altered-catalog.php (CardRef & catalog helpers).
require_once dirname(__DIR__) . '/includes/altered-catalog.php';

// 1. CardRef::parse valid references
$common = CardRef::parse('  alt_core_b_ax_02_c  ');
assertSame(true, $common !== null, 'CardRef::parse parses lowercase/whitespace ref');
assertSame('CORE', $common->set, 'CardRef parses set');
assertSame('B', $common->product, 'CardRef parses product');
assertSame('AX', $common->faction, 'CardRef parses faction');
assertSame('02', $common->number, 'CardRef parses card number');
assertSame('C', $common->rarity, 'CardRef keeps raw rarity');
assertSame('C', $common->normalizedRarity, 'CardRef keeps C normalizedRarity');
assertSame('C', $common->rarityGem, 'CardRef extracts C gem');
assertSame('AX_02', $common->family, 'CardRef builds padded family');
assertSame('ALT_CORE_B_AX_02_C', $common->boosterRef, 'CardRef builds boosterRef');
assertSame(null, $common->serial, 'CardRef serial null for 6-part ref');
assertSame(false, $common->isUnique(), 'Common is not unique');

$rare = CardRef::parse('ALT_BISE_P_OR_6_R');
assertSame(true, $rare !== null, 'CardRef parses promo R ref');
assertSame('R1', $rare->normalizedRarity, 'R normalizes to R1');
assertSame('R', $rare->rarityGem, 'R yields R gem');
assertSame('OR_06', $rare->family, 'Pads single digit family number');
assertSame('ALT_BISE_B_OR_06_R', CardRef::parse('ALT_BISE_P_OR_06_R')->boosterRef, 'Booster normalization swaps product to B');

$unique = CardRef::parse('ALT_ALIZE_B_YZ_44_U_1234');
assertSame(true, $unique !== null && $unique->isUnique(), 'Unique serialized ref identified');
assertSame('1234', $unique->serial, 'Unique serial captured');
assertSame('U', $unique->rarityGem, 'Unique rarityGem is U');

assertSame(null, CardRef::parse('NOT_A_CARD'), 'Invalid ref returns null');
assertSame(null, CardRef::parse('ALT_CORE_B_AX_XX_C'), 'Non-numeric number returns null');

$fan = CardRef::parse('FAN_RUA1_A_LY_102_C');
assertSame(true, $fan !== null, 'CardRef::parse accepts FAN_ fan-content prefix');
assertSame(['RUA1', 'A', 'LY', '102', 'C', 'LY_102'], [$fan->set, $fan->product, $fan->faction, $fan->number, $fan->rarity, $fan->family], 'FAN_ CardRef fields parsed');
assertSame('FAN_RUA1_B_LY_102_C', CardRef::heroPortraitRef('FAN_RUA1_A_LY_102_C'), 'CardRef::heroPortraitRef normalizes FAN_ prefix');

// 2. CardRef::rarityGem
assertSame('R', CardRef::rarityGem('ALT_CORE_B_AX_01_R2'), 'rarityGem extracts R from R2');
assertSame('U', CardRef::rarityGem('ALT_CORE_B_AX_01_U_99'), 'rarityGem extracts U from serialized unique');
assertSame('E', CardRef::rarityGem('ALT_CORE_B_AX_01_E'), 'rarityGem extracts E');
assertSame('', CardRef::rarityGem('bad'), 'rarityGem returns empty on invalid');

// 3. CardRef::heroPortraitRef
assertSame(
    'ALT_DUSTER_A_AX_01_C',
    CardRef::heroPortraitRef('ALT_DUSTERCB_P_AX_01_C_007'),
    'DUSTERCB 7-part hero resolves to DUSTER alt-art print'
);
assertSame(
    'ALT_CORE_B_AX_01_C',
    CardRef::heroPortraitRef('ALT_CORE_B_AX_01_C'),
    'Standard hero ref stays unchanged'
);
assertSame(
    'ALT_DUSTER_A_AX_01_C',
    CardRef::heroPortraitRef('  alt_dustercb_p_ax_01_c_042  '),
    'Lowercase/padded DUSTERCB 7-part hero normalizes to uppercase DUSTER _A_'
);
assertSame(
    'ALT_CORE_B_AX_01_C',
    CardRef::heroPortraitRef('ALT_BISE_P_AX_01_C'),
    'BISE hero maps to CORE and P -> B'
);
assertSame(
    'ALT_CORE_B_AX_01_C',
    CardRef::heroPortraitRef('ALT_BISEOP_P_AX_01_C'),
    'TOP/CB/OP suffix stripped BEFORE BISE -> CORE mapping'
);
assertSame(
    'ALT_EOLE_B_OR_10_C',
    CardRef::heroPortraitRef('ALT_EOLETOP_A_OR_10_C'),
    'EOLETOP alt-art maps to EOLE _B_'
);
assertSame(
    'ALT_EOLE_B_OR_10_C',
    CardRef::heroPortraitRef('ALT_EOLECB_P_OR_10_C_001'),
    'Non-DUSTERCB 7-part CB ref slices to 6 and strips CB'
);
assertSame(
    'ALT_DUSTER_B_AX_01_C',
    CardRef::heroPortraitRef('ALT_DUSTEROP_P_AX_01_C'),
    'DUSTEROP promo maps to DUSTER _B_'
);
assertSame('', CardRef::heroPortraitRef('..'), 'Invalid traversal ref returns empty string');
assertSame('', CardRef::heroPortraitRef('ALT_CORE_B'), 'Short ref (<6 parts) returns empty string');
assertSame('', CardRef::heroPortraitRef('ALT__B_AX_01_C'), 'Empty segment ref returns empty string');

// 4. alteredData & loadAlteredData
$factions = alteredData('factions');
assertSame(true, isset($factions['AX']), 'alteredData loads AX faction');
assertSame($factions, loadAlteredData('factions'), 'loadAlteredData aliases alteredData');

// 5. alteredIsValidUniquesFormatId & alteredFormatForGgMode
assertSame(true, alteredIsValidUniquesFormatId('frontier-s04.beta_1'), 'Valid uniques format id accepted');
assertSame(false, alteredIsValidUniquesFormatId('bad format!'), 'Invalid uniques format id rejected');
assertSame('standard', alteredFormatForGgMode('standard'), 'GG STANDARD maps to standard');
assertSame('nuc', alteredFormatForGgMode('NO_UNIQUE'), 'GG NO_UNIQUE maps to nuc');
assertSame('sandbox', alteredFormatForGgMode('SEALED'), 'Unknown GG mode falls back to sandbox');
