import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

const alteredData = JSON.parse(fs.readFileSync(path.join(ROOT, 'features/cards/data/altered.json'), 'utf8'));
const searchSettings = JSON.parse(fs.readFileSync(path.join(ROOT, 'features/cards/data/search_settings.json'), 'utf8'));
const rebuilderVocabSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/app/features/shared/domain/card-vocabulary.ts'), 'utf8');
const rebuilderFiltersSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/app/features/shared/domain/card-filters.ts'), 'utf8');
const rebuilderCardSearchSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/app/features/search/card-search/card-search.ts'), 'utf8');

let pass = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok   - ' + msg); }
  else { console.log('  FAIL - ' + msg); process.exitCode = 1; }
}
function eq(a, b, msg) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  ok(sa === sb, `${msg} (got ${sa}, want ${sb})`);
}

// 1. Promo editions catalog stays synchronized between standard altered.json and beta card-vocabulary.ts
{
  const stdPromos = Object.entries(alteredData.sets)
    .filter(([, s]) => s.subtype === 'sub')
    .map(([code, s]) => ({ code, parent: s.parent }));
  const betaPromos = [...rebuilderVocabSrc.matchAll(/\{\s*code:\s*"([^"]+)",\s*parent:\s*"([^"]+)"/g)].map((m) => ({
    code: m[1],
    parent: m[2],
  }));
  eq(betaPromos, stdPromos, 'beta PROMO_SETS matches standard altered.json sub-editions and parents');
}

// 2. Default rarities & main sets align between search_settings.json and beta card-filters.ts
{
  const stdMainSets = Object.entries(alteredData.sets)
    .filter(([, s]) => s.subtype === 'main')
    .map(([code]) => code)
    .sort();
  const betaSetsMatch = rebuilderFiltersSrc.match(/ALL_CARDS_SETS\s*=\s*\[([^\]]+)\]/);
  const betaMainSets = betaSetsMatch ? [...betaSetsMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort() : [];
  eq(betaMainSets, stdMainSets, 'beta ALL_CARDS_SETS matches standard altered.json main sets');
  eq(searchSettings.default_rarities, ['COMMON', 'RARE', 'EXALTED'], 'standard default rarities are C, R, E (U off by default)');
}

// 3. Tab order matches canonical card search tabs (all -> collection -> owned -> favorites)
{
  const tabIds = [...rebuilderCardSearchSrc.match(/CARD_SOURCES:[\s\S]*?\];/)[0].matchAll(/id:\s*'([^']+)'/g)].map((m) => m[1]);
  eq(tabIds, ['all', 'collection', 'owned', 'favorites'], 'beta CARD_SOURCES follows standard tab order (all, collection, owned, favorites)');
}

console.log(`\n${pass} passed`);
