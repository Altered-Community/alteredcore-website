import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const browser = join(dist, 'browser');
const files = readdirSync(browser);

const PRELOAD_WARN_RAW_BYTES = 750 * 1024;
const PRELOAD_ERROR_RAW_BYTES = 1200 * 1024;

function one(re) {
  const found = files.filter((f) => re.test(f));
  if (found.length !== 1) throw new Error(`embed-manifest: expected one file matching ${re} in ${browser}, found ${found.length}`);
  return found[0];
}

function versioned(file) {
  const hash = createHash('sha256').update(readFileSync(join(browser, file))).digest('hex').slice(0, 12);
  return `${file}?v=${hash}`;
}

const PRELOAD_ENTRIES = {
  '*': 'src/app/embed/bootstrap.ts',
  'lang:en': 'src/locale/messages.en.json',
};

function preloads() {
  const statsFile = existsSync(join(dist, 'stats.json')) ? join(dist, 'stats.json') : join(dist, 'browser-stats.json');
  if (!existsSync(statsFile)) throw new Error('embed-manifest: ../dist/stats.json or browser-stats.json missing (ng build --stats-json)');
  const { outputs } = JSON.parse(readFileSync(statsFile, 'utf8'));
  rmSync(statsFile);
  const name = (path) => path.replace(/^.*\//, '');
  const byEntry = new Map(Object.entries(outputs).filter(([, o]) => o.entryPoint).map(([path, o]) => [o.entryPoint, name(path)]));
  const imports = new Map(
    Object.entries(outputs).map(([path, o]) => [name(path), (o.imports ?? []).filter((i) => i.kind === 'import-statement').map((i) => name(i.path))]),
  );
  const initial = new Set([one(/^main-[A-Za-z0-9_-]+\.js$/), one(/^polyfills-[A-Za-z0-9_-]+\.js$/)]);
  const closure = (file, seen) => {
    if (seen.has(file) || initial.has(file)) return [];
    seen.add(file);
    return [...(imports.get(file) ?? []).flatMap((dep) => closure(dep, seen)), file];
  };
  const common = new Set();
  const out = {};
  for (const [key, entry] of Object.entries(PRELOAD_ENTRIES)) {
    const file = byEntry.get(entry);
    if (!file) throw new Error(`embed-manifest: no output chunk for ${entry}`);
    const list = closure(file, key === '*' ? common : new Set(common));
    for (const f of list) if (!files.includes(f)) throw new Error(`embed-manifest: ${f} not in ${browser}`);
    out[key] = list;
  }
  return out;
}

function checkPreloadBudget(preloadList) {
  let rawBytes = 0;
  let gzipBytes = 0;
  for (const file of preloadList) {
    if (!file.endsWith('.js')) continue;
    const buf = readFileSync(join(browser, file));
    rawBytes += buf.length;
    gzipBytes += gzipSync(buf).length;
  }
  const rawKb = (rawBytes / 1024).toFixed(1);
  const gzipKb = (gzipBytes / 1024).toFixed(1);
  console.log(`embed-manifest: preload["*"] JS = ${rawKb} kB raw / ${gzipKb} kB gzip (${preloadList.length} chunk(s))`);
  if (rawBytes > PRELOAD_ERROR_RAW_BYTES) {
    throw new Error(
      `embed-manifest: preload["*"] raw JS size (${rawKb} kB) exceeds error budget (${(PRELOAD_ERROR_RAW_BYTES / 1024).toFixed(0)} kB)`,
    );
  }
  if (rawBytes > PRELOAD_WARN_RAW_BYTES) {
    console.warn(
      `embed-manifest: WARNING preload["*"] raw JS size (${rawKb} kB) exceeds warning budget (${(PRELOAD_WARN_RAW_BYTES / 1024).toFixed(0)} kB)`,
    );
  }
}

const preloadMap = preloads();
checkPreloadBudget(preloadMap['*'] ?? []);

const manifest = {
  version: 1,
  base: 'browser/',
  js: [one(/^polyfills-[A-Za-z0-9_-]+\.js$/), one(/^main-[A-Za-z0-9_-]+\.js$/)],
  css: [versioned(one(/^embed\.css$/))],
  documentCss: [versioned(one(/^document\.css$/))],
  preload: preloadMap,
};
writeFileSync(join(dist, 'embed-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`embed-manifest: ${JSON.stringify(manifest)}`);
