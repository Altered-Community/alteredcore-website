<?php
require_once __DIR__ . '/../includes/text-search.php';

assertSame('elementaire de kelon', acNormalizeSearchText('Élémentaire de Kélon'), 'folds French accents and case');
assertSame('elementaire de kelon', acNormalizeSearchText("E\u{0301}le\u{0301}mentaire de Ke\u{0301}lon"), 'folds NFD decomposed accents');
assertSame("vaike, l'energeticienne", acNormalizeSearchText('Vaike, l’Énergéticienne'), 'folds curly apostrophe and accents');
assertSame('coeur de la foret', acNormalizeSearchText('Cœur de la Forêt'), 'folds oe ligature');
assertSame('aether', acNormalizeSearchText('Æther'), 'folds ae ligature');
assertSame('grosser bwa', acNormalizeSearchText('Großer Bwa'), 'folds lowercase eszett');
assertSame('grosser bwa', acNormalizeSearchText('GROẞER BWA'), 'folds uppercase sharp S (ẞ)');
assertSame('soren lodz dorde thor stefan', acNormalizeSearchText('Søren Łódź Đorđe Þór Ștefan'), 'folds non-NFD Latin letters and Romanian comma-below');
assertSame('cafe final', acNormalizeSearchText('café ﬁnal'), 'folds fi ligature and accent');
assertSame('петр αλφα', acNormalizeSearchText('Пётр άλφα'), 'strips Greek/Cyrillic diacritics like PostgreSQL unaccent');
assertSame('', acNormalizeSearchText("\u{0301}"), 'strips lone combining mark to empty');

assertSame(['elementaire'], acParseSearchTerms("Élémentaire ELEMENTAIRE elementaire \u{0301}"), 'deduplicates terms and drops empty combining tokens');
assertSame(AC_TEXT_SEARCH_MAX_TERMS, count(acParseSearchTerms('t1 t2 t3 t4 t5 t6 t7 t8 t9 t10 t11 t12')), 'caps terms at AC_TEXT_SEARCH_MAX_TERMS');

assertTrue(acSearchMatches('GROẞER BWA', 'grosser'), 'matches uppercase sharp S query');
assertTrue(acSearchMatches('Søren Łódź', 'soren lodz'), 'matches non-NFD Latin multi-word query');
assertTrue(!acSearchMatches('Élémentaire de Kélon', 'elementaire bravos'), 'rejects missing multi-word term');
assertTrue(acSearchMatches('Martengale', '   '), 'blank query matches everything');
assertTrue(acSearchMatches('Martengale', "\u{0301}"), 'combining-mark-only query matches everything');
