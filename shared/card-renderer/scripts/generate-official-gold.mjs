// Regenerates src/official-gold.ts: the gold zones Equinox printed on Rares, for every effect line on which
// highlightRareEffectDiff() would guess otherwise. Run it again after changing that comparison.
//
//   node scripts/generate-official-gold.mjs <CardsData repository> <CardApi URL>
//
// CardsData v6 is the last release whose effect texts carry Equinox's `#...#` marks; CardApi serves the current texts.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const [cardsData, cardApi] = process.argv.slice(2);
if (!cardsData || !cardApi) {
  console.error('Usage: node scripts/generate-official-gold.mjs <CardsData repository> <CardApi URL>');
  process.exit(1);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TAG = 'v6';
const LOCALES = { en: 'en_US', fr: 'fr_FR', es: 'es_ES', de: 'de_DE', it: 'it_IT' };

// The comparison itself, without the official marks.
const bundle = await build({
  stdin: {
    contents: `export { goldBody, goldKey, highlightRareEffectDiff } from './src/rare-diff';
export { splitEffectRawLines } from './src/internal-utils';
export { splitFeatCompletedEffect } from './src/text';`,
    resolveDir: root,
    loader: 'ts',
  },
  plugins: [
    {
      name: 'no-official-gold',
      setup(b) {
        b.onLoad({ filter: /official-gold\.ts$/ }, () => ({ contents: "export const OFFICIAL_GOLD = '';", loader: 'ts' }));
      },
    },
  ],
  bundle: true,
  format: 'esm',
  write: false,
});
const { goldBody, goldKey, highlightRareEffectDiff, splitEffectRawLines, splitFeatCompletedEffect } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`
);

const git = (...args) => execFileSync('git', ['-C', cardsData, ...args], { encoding: 'utf8', maxBuffer: 1 << 30 });
function csv(path) {
  const rows = [];
  let row = [''];
  let quoted = false;
  const text = git('show', `${TAG}:${path}`).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') row[row.length - 1] += ch;
      else if (text[i + 1] === '"') row[row.length - 1] += text[++i];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') row.push('');
    else if (ch === '\n') {
      rows.push(row);
      row = [''];
    } else if (ch !== '\r') row[row.length - 1] += ch;
  }
  if (row.length > 1) rows.push(row);
  const header = rows.shift();
  return rows.map((r) => Object.fromEntries(header.map((name, i) => [name, r[i] ?? ''])));
}

/** Gold `[start, end, …]` offsets in goldBody() of a `#`-marked line; `({T})` is not a reminder. */
function marks(line) {
  const plain = line.replaceAll('#', '');
  const body = goldBody(plain);
  const offsets = [];
  let gold = false;
  let depth = 0;
  let pos = 0;
  let open = false;
  const hasReminder = body.length !== plain.replace(/\s+/g, '').length;
  for (const ch of line.replaceAll('({T})', '\u0001{T}\u0002')) {
    if (ch === '#') {
      gold = !gold;
      continue;
    }
    if (hasReminder && ch === '(' ) depth++;
    if (depth === 0 && !/\s/.test(ch)) {
      if (gold !== open) {
        offsets.push(pos);
        open = gold;
      }
      pos += ch.length;
    }
    if (hasReminder && ch === ')' && depth > 0) depth--;
  }
  if (open) offsets.push(pos);
  return pos === body.length ? { body, offsets } : null;
}

const files = git('ls-tree', '-r', '--name-only', TAG).split('\n');
const fragments = new Map(csv('data/csv/EffectFragments.csv').map((r) => [r.IdGd, r]));
const keywords = new Map(csv('data/csv/Keywords.csv').map((r) => [r.Reference, r]));
const references = new Map();
for (const file of files.filter((f) => f.endsWith('/NonUniquePrints.csv'))) {
  for (const r of csv(file)) references.set(r.Id || r.PrintId, r.Reference);
}
const official = new Map();
for (const file of files.filter((f) => f.startsWith('data/csv/NonUnique/') && f.endsWith('PrintEffectFragments.csv'))) {
  for (const r of csv(file)) {
    const reference = references.get(r.PrintId);
    if (!/_R\d?$/.test(reference ?? '')) continue;
    if (!official.has(reference)) official.set(reference, []);
    official.get(reference).push([r.TriggerId, r.ConditionId, r.EffectId].map((id) => fragments.get(id)).filter(Boolean));
  }
}
function officialLines(reference, locale) {
  const column = LOCALES[locale];
  return official.get(reference).flatMap((line) =>
    splitEffectRawLines(
      line
        .map((fragment) => fragment[`Text_${column}`] || fragment.Text_en_US)
        .filter((text) => text.trim() !== '[]')
        .join(' ')
        .replace(/\$?\[([A-Z][A-Z_0-9]*)\]/g, (_, ref) => `[${keywords.get(ref)?.[`DisplayWeb_${column}`] || ref}]`),
    ),
  );
}

const rares = [...official.keys()];
const wanted = [...new Set(rares.flatMap((r) => [r, r.replace(/_R\d?$/, '_C')]))];
const cards = new Map();
const chunks = [];
for (let i = 0; i < wanted.length; i += 200) chunks.push(wanted.slice(i, i + 200));
for (const chunk of chunks) {
  const response = await fetch(`${cardApi}/api/cards/batch?reminders=expert`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ references: chunk }),
  });
  if (!response.ok) throw new Error(`CardApi: HTTP ${response.status}`);
  for (const card of await response.json()) cards.set(card.reference, card);
}

/** Marks of a line reworded since v6, carried over from the closest official line; null when none is close. */
function carryOver(plainLine, candidates) {
  const words = (line) => [...line.matchAll(/\[.*?\]|\{\w\}|[^\s[\]{}.,;:!?—•]+|[.,;:!?—•]+/gu)].map((m) => m[0].replace(/\s+/g, ''));
  const body = goldBody(plainLine);
  const rare = words(plainLine.replace(/\((?!\{T\}\))[^()]*(?:\([^()]*\)[^()]*)*\)/g, ' '));
  if (rare.join('') !== body) return null;
  let best = null;
  for (const line of candidates) {
    let gold = false;
    const from = [];
    for (const part of line.split('#')) {
      for (const w of words(part)) from.push([w.toLowerCase(), gold]);
      gold = !gold;
    }
    const n = from.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(rare.length + 1).fill(0));
    const same = (i, j) => from[i][0] === rare[j].toLowerCase();
    for (let i = n - 1; i >= 0; i--)
      for (let j = rare.length - 1; j >= 0; j--) dp[i][j] = same(i, j) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const score = dp[0][0] / rare.length;
    if (score < 0.5 || (best && score <= best.score)) continue;
    const colours = new Array(rare.length).fill(null);
    for (let i = 0, j = 0; i < n && j < rare.length; ) {
      if (same(i, j)) colours[j++] = from[i++][1];
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
      else j++;
    }
    best = { score, colours };
  }
  if (!best) return null;
  // A reworded run is gold when it touches no plain word.
  const { colours } = best;
  const filled = colours.map((c, j) => {
    if (c !== null) return c;
    const before = colours.slice(0, j).findLast((x) => x !== null);
    const after = colours.slice(j).find((x) => x !== null);
    return (before ?? after) && (after ?? before);
  });
  // The full stop of another sentence is not gold on its own.
  rare.forEach((w, j) => {
    if (filled[j] && !filled[j - 1] && !filled[j + 1] && /^[.,;:!?—•]+$/.test(w)) filled[j] = false;
  });
  const offsets = [];
  let pos = 0;
  let open = false;
  rare.forEach((w, j) => {
    if (filled[j] !== open) offsets.push(pos);
    open = filled[j];
    pos += w.length;
  });
  if (open) offsets.push(pos);
  return { body, offsets };
}

const byLine = new Map();
const stats = { lines: 0, guessed: 0, carriedOver: 0, unknown: 0, perCommon: 0, ambiguous: 0 };
const textOf = (slot, locale) => slot?.[LOCALES[locale]] ?? slot?.[locale] ?? '';
/** The slots the renderer compares: a Feat's completed lines are apart. */
function slots(card, locale) {
  const { main, completed } = splitFeatCompletedEffect(textOf(card.mainEffect, locale));
  const echo = textOf(card.echoEffect, locale);
  return completed && !echo ? [main, completed] : [textOf(card.mainEffect, locale), echo];
}
for (const reference of rares) {
  const rare = cards.get(reference);
  const common = cards.get(reference.replace(/_R\d?$/, '_C'));
  if (!rare || !common) continue;
  for (const locale of Object.keys(LOCALES)) {
    const lines = officialLines(reference, locale);
    const known = new Map();
    for (const line of lines) {
      const m = marks(line);
      if (m) known.set(goldKey(m.body), m);
    }
    const commonSlots = slots(common, locale);
    slots(rare, locale).forEach((slot, i) => {
      for (const line of highlightRareEffectDiff(commonSlots[i], slot).split('\n')) {
        const guess = line.trim() ? marks(line) : null;
        if (!guess?.body) continue;
        stats.lines++;
        let truth = known.get(goldKey(guess.body));
        if (!truth) {
          truth = carryOver(line.replaceAll('#', ''), lines);
          if (truth) {
            stats.carriedOver++;
            if (process.env.VERBOSE) console.log('carried', reference, locale, '|', line, '|', truth.offsets.join());
          }
        }
        if (!truth) {
          stats.unknown++;
          if (process.env.VERBOSE) console.log('unknown', reference, locale, '|', line);
          continue;
        }
        const encode = (offsets) => offsets.map((n) => n.toString(36)).join(',');
        const right = encode(truth.offsets) === encode(guess.offsets);
        if (right) stats.guessed++;
        else if (process.env.VERBOSE) console.log('fix', reference, locale, '|', line, '|', truth.body, truth.offsets.join());
        const key = goldKey(guess.body);
        const cases = byLine.get(key) ?? [];
        cases.push({ body: guess.body, common: commonSlots[i], offsets: encode(truth.offsets), right });
        byLine.set(key, cases);
      }
    });
  }
}

const entries = new Map();
function add(key, cases) {
  const votes = new Map();
  for (const { offsets } of cases) votes.set(offsets, (votes.get(offsets) ?? 0) + 1);
  if (votes.size > 1) stats.ambiguous++;
  if (cases.every((c) => c.right)) return;
  if (entries.has(key)) throw new Error(`Hash collision: ${cases[0].body}`);
  entries.set(key, [...votes].sort((a, b) => b[1] - a[1])[0][0]);
}
for (const [key, cases] of byLine) {
  if (new Set(cases.map((c) => c.body.toLowerCase())).size > 1) throw new Error(`Hash collision: ${cases[0].body}`);
  if (new Set(cases.map((c) => c.offsets)).size === 1) {
    add(key, cases);
    continue;
  }
  const perCommon = Map.groupBy(cases, (c) => goldKey(c.body, c.common));
  stats.perCommon += perCommon.size;
  for (const [commonKey, group] of perCommon) add(commonKey, group);
}
const text = [...entries].sort(([a], [b]) => (a < b ? -1 : 1)).map((e) => e.join(':')).join(' ');
writeFileSync(
  resolve(root, 'src/official-gold.ts'),
  `// Generated by scripts/generate-official-gold.mjs from CardsData ${TAG}. Do not edit.
/** \`<line key>:<start>,<end>,…\` (base 36): the gold zones Equinox printed where the Rare/Common comparison is wrong. */
export const OFFICIAL_GOLD =
  '${text}';
`,
);
console.log(`${entries.size} lines written`, stats);
