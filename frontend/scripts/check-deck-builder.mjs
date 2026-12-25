// Checks that the deck builder does not depend on the site: follows every import of its routes, its providers and its
// package for other applications (`src/deckbuilder`), lazy and type-only ones included. TumultEngine's app shows the
// same deck builder, without the site's session, startup data, shell or other pages; what the deck builder needs of them
// goes through `src/app/core/host/`.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const app = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app');
const entries = ['features/decks/deck-builder.routes.ts', 'features/decks/deck-builder.providers.ts', '../deckbuilder/main.ts'];
const allowed = [
  /^core\/(host|http|i18n|router)\//,
  /^core\/[^/]+\.ts$/,
  /^features\/(deck|decks|editor|search|shared)\//,
  /^ui\//,
];
/** In the allowed folders, but the site's: they read its startup data. */
const site = /^core\/(http\/(prefetch|.+\.interceptor)|i18n\/locale\.service|router\/(ac-title\.strategy|chunk-error\.handler))\.ts$/;

const name = (file) => relative(app, file).replaceAll('\\', '/');
const target = (from, specifier) => {
  if (!specifier.startsWith('.') && !specifier.startsWith('@ac/')) return null;
  const path = specifier.startsWith('.') ? resolve(dirname(from), specifier) : join(app, specifier.slice('@ac/'.length));
  return [`${path}.ts`, join(path, 'index.ts'), path].find((f) => existsSync(f) && statSync(f).isFile()) ?? null;
};

const importedBy = new Map(entries.map((entry) => [join(app, entry), null]));
for (const file of importedBy.keys()) {
  if (!file.endsWith('.ts')) continue;
  for (const { fileName } of ts.preProcessFile(readFileSync(file, 'utf8'), true, true).importedFiles) {
    const next = target(file, fileName);
    if (next && !importedBy.has(next)) importedBy.set(next, file);
  }
}

const errors = [];
for (const file of importedBy.keys()) {
  const path = name(file);
  if (path.startsWith('..') || (allowed.some((rule) => rule.test(path)) && !site.test(path))) continue;
  const chain = [];
  for (let f = file; f; f = importedBy.get(f)) chain.push(name(f));
  // The first file out of bounds says it all: not what it imports in turn.
  if (chain.slice(1).some((p) => !allowed.some((rule) => rule.test(p)) || site.test(p))) continue;
  errors.push(chain.join('\n    ← '));
}

if (errors.length) {
  console.error(`deck builder: ${errors.length} import(s) of the site, to replace with src/app/core/host/\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`deck builder: ${importedBy.size} modules, none of the site's`);
