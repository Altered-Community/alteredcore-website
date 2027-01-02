// Writes dist/app-manifest.json after `ng build --stats-json` for spa-entry.php (includes/spa-shell.php).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const browser = join(dist, 'browser');
const files = readdirSync(browser);

function one(re) {
  const found = files.filter((f) => re.test(f));
  if (found.length !== 1) {
    throw new Error(`app-manifest: expected one file matching ${re} in ${browser}, found ${found.length}`);
  }
  return found[0];
}

function versioned(file) {
  const hash = createHash('sha256').update(readFileSync(join(browser, file))).digest('hex').slice(0, 12);
  return `${file}?v=${hash}`;
}

const PRELOAD_ENTRIES = {
  '*': ['src/app/app.ts', 'src/app/app.config.ts'],
  'lang:en': 'src/locale/messages.en.json',
};

function preloads() {
  const statsFile = [join(dist, 'browser-stats.json'), join(dist, 'stats.json')].find((p) => existsSync(p));
  if (!statsFile) throw new Error('app-manifest: dist/browser-stats.json missing (ng build --stats-json)');
  const { outputs } = JSON.parse(readFileSync(statsFile, 'utf8'));
  rmSync(statsFile);
  const name = (p) => p.replace(/^.*[/\\]/, '');
  const byEntry = new Map(
    Object.entries(outputs)
      .filter(([, o]) => o.entryPoint)
      .map(([p, o]) => [o.entryPoint, name(p)]),
  );
  const imports = new Map(
    Object.entries(outputs).map(([p, o]) => [
      name(p),
      (o.imports ?? []).filter((i) => i.kind === 'import-statement').map((i) => name(i.path)),
    ]),
  );
  const initial = new Set([one(/^main-[A-Za-z0-9_-]+\.js$/), one(/^polyfills-[A-Za-z0-9_-]+\.js$/)]);
  const closure = (file, seen) => {
    if (seen.has(file) || initial.has(file)) return [];
    seen.add(file);
    return [...(imports.get(file) ?? []).flatMap((dep) => closure(dep, seen)), file];
  };
  const common = new Set();
  const out = {};
  for (const [key, entrySpec] of Object.entries(PRELOAD_ENTRIES)) {
    const entries = Array.isArray(entrySpec) ? entrySpec : [entrySpec];
    const seen = key === '*' ? common : new Set(common);
    const list = [];
    for (const entry of entries) {
      const file = byEntry.get(entry);
      if (!file) {
        console.warn(`app-manifest: preload entry "${entry}" (key "${key}") not found in stats outputs`);
        continue;
      }
      list.push(...closure(file, seen));
    }
    if (!list.length) continue;
    for (const f of list) {
      if (!files.includes(f)) throw new Error(`app-manifest: ${f} not in ${browser}`);
    }
    out[key] = list;
  }
  return out;
}

const manifest = {
  version: 2,
  base: 'browser/',
  js: [one(/^polyfills-[A-Za-z0-9_-]+\.js$/), one(/^main-[A-Za-z0-9_-]+\.js$/)],
  css: [versioned(one(/^app\.css$/))],
  cardFontsCss: [versioned(one(/^card-fonts\.css$/))],
  preload: preloads(),
};
writeFileSync(join(dist, 'app-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const eagerJs = [...manifest.js, ...(manifest.preload['*'] ?? [])];
const eagerBytes = eagerJs.reduce((sum, f) => sum + statSync(join(browser, f)).size, 0);
const eagerKb = (eagerBytes / 1024).toFixed(1);
const EAGER_JS_WARN_BYTES = 850 * 1024;
if (eagerBytes > EAGER_JS_WARN_BYTES) {
  console.warn(`app-manifest: eager JS (js + preload['*']) is ${eagerKb} kB raw (warning threshold 850.0 kB)`);
}
console.log(`app-manifest: ${eagerJs.length} eager JS files (${eagerKb} kB raw) -> ${JSON.stringify(manifest)}`);
