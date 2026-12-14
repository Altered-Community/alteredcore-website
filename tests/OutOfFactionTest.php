<?php
require_once __DIR__ . '/../plugins/core-altered-cards/includes/out-of-faction.php';

assertSame(true, cacIsOutOfFaction(['cardReference' => 'ALT_CORE_B_AX_04_R2', 'faction' => 'BR']), 'R2: the rare of another faction');
assertSame(true, cacIsOutOfFaction(['reference' => 'ALT_EOLE_A_AX_104_R2']), 'an R2 without its faction');
assertSame(true, cacIsOutOfFaction(['cardReference' => 'ALT_EOLE_B_AX_106_U_1086', 'faction' => 'LY']), 'a Unique of another faction than its reference');
assertSame(true, cacIsOutOfFaction(['cardReference' => 'ALT_EOLE_B_AX_106_U_1086', 'faction' => ['code' => 'LY']]), 'the faction as an object');
assertSame(false, cacIsOutOfFaction(['cardReference' => 'ALT_EOLE_B_AX_106_U_2', 'faction' => 'AX']), 'a Unique of its reference’s faction');
assertSame(false, cacIsOutOfFaction(['cardReference' => 'ALT_EOLE_B_AX_106_U_2']), 'a Unique of an unknown faction');
foreach (['C', 'R1', 'E'] as $rarity) {
    assertSame(false, cacIsOutOfFaction(['cardReference' => "ALT_EOLE_B_AX_104_$rarity", 'faction' => 'AX']), "$rarity: in its faction");
}

assertSame(true, cacOutOfFactionFilter(['outOfFaction' => 'true']), 'only the out-of-faction cards');
assertSame(false, cacOutOfFactionFilter(['outOfFaction' => 'false']), 'without them');
assertSame(null, cacOutOfFactionFilter([]), 'no filter by default');
assertSame(null, cacOutOfFactionFilter(['outOfFaction' => ['true']]), 'an unknown value does not filter');

$items = [['cardReference' => 'ALT_CORE_B_AX_04_C'], ['cardReference' => 'ALT_CORE_B_AX_04_R2'], ['reference' => 'ALT_CORE_B_AX_05_R2']];
assertSame([$items[1], $items[2]], cacFilterItemsByOutOfFaction($items, true), 'only');
assertSame([$items[0]], cacFilterItemsByOutOfFaction($items, false), 'without');
assertSame($items, cacFilterItemsByOutOfFaction($items, null), 'all');
