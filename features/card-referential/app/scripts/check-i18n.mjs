import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, '..', 'dist', 'i18n', 'messages.json');
const enPath = join(root, 'src', 'locale', 'messages.en.json');

const sourceRaw = readFileSync(sourcePath, 'utf8');
const enRaw = readFileSync(enPath, 'utf8');

function findDuplicateKeys(raw, label) {
  const dupes = [];
  const matchTranslations = raw.indexOf('"translations"');
  if (matchTranslations < 0) return dupes;
  const start = raw.indexOf('{', matchTranslations);
  if (start < 0) return dupes;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let strStart = -1;
  let expectKey = false;
  const seen = new Set();
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        const val = JSON.parse(raw.slice(strStart, i + 1));
        if (depth === 1 && expectKey) {
          if (seen.has(val)) dupes.push(`${label}: duplicate key "${val}"`);
          seen.add(val);
          expectKey = false;
        }
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      strStart = i;
    } else if (ch === '{') {
      depth++;
      if (depth === 1) expectKey = true;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) break;
    } else if (ch === ',' && depth === 1) {
      expectKey = true;
    }
  }
  return dupes;
}

const source = JSON.parse(sourceRaw).translations;
const en = JSON.parse(enRaw).translations;

const ID_RE = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+$/;
const placeholdersList = (text) => [...text.matchAll(/\{\$([A-Za-z0-9_]+)\}/g)].map((m) => m[1]);
const placeholdersKey = (text) => placeholdersList(text).slice().sort().join(',');
const checkTagBalance = (text) => {
  const stack = [];
  for (const m of text.matchAll(/\{\$(START|CLOSE)_([A-Z0-9_]+)\}/g)) {
    const [, kind, tag] = m;
    if (kind === 'START') {
      stack.push(tag);
    } else {
      const top = stack.pop();
      if (top !== tag) return false;
    }
  }
  return stack.length === 0;
};

// Detect bare `{...}` inside HTML `i18n` messages (would crash Angular with NG0702 ICU parse error).
function collectHtmlFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) collectHtmlFiles(full, out);
    else if (entry.endsWith('.html')) out.push(full);
  }
  return out;
}

const templateBraceErrors = [];
for (const file of collectHtmlFiles(join(root, 'src', 'app'))) {
  const html = readFileSync(file, 'utf8');
  for (const m of html.matchAll(/<([a-z0-9-]+)[^>]*\bi18n="[^"]*"[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const content = m[2];
    if (/&#(?:123|x7b);/i.test(content)) {
      templateBraceErrors.push(`${file.replace(root + '\\', '').replace(root + '/', '')}: HTML-encoded "{" inside i18n element triggers NG0702 ICU error`);
    }
  }
}

const errors = [
  ...findDuplicateKeys(sourceRaw, 'dist/i18n/messages.json'),
  ...findDuplicateKeys(enRaw, 'src/locale/messages.en.json'),
  ...templateBraceErrors,
];
const warnings = [];

for (const [id, text] of Object.entries(source)) {
  if (!ID_RE.test(id)) {
    errors.push(`invalid id "${id}" (expected @@area.key format): « ${text} »`);
  } else if (!(id in en)) {
    errors.push(`${id}: no English translation (« ${text} »)`);
  } else {
    const enText = en[id];
    if (placeholdersKey(text) !== placeholdersKey(enText)) {
      errors.push(`${id}: placeholders differ (« ${text} » / « ${enText} »)`);
    }
    if (!checkTagBalance(text)) {
      errors.push(`${id}: unbalanced START/CLOSE tag placeholders in source (« ${text} »)`);
    }
    if (!checkTagBalance(enText)) {
      errors.push(`${id}: unbalanced START/CLOSE tag placeholders in EN (« ${enText} »)`);
    }
    if (enText !== enText.trim()) {
      warnings.push(`${id}: leading/trailing whitespace in EN translation (« ${enText} »)`);
    }
  }
}
for (const id of Object.keys(en)) {
  if (!(id in source)) errors.push(`${id}: translation of a message that no longer exists`);
}

if (warnings.length) {
  console.warn(`i18n: ${warnings.length} warning(s)\n  ${warnings.join('\n  ')}`);
}
if (errors.length) {
  console.error(`i18n: ${errors.length} problem(s) in src/locale/messages.en.json\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`i18n: ${Object.keys(source).length} messages, all translated`);
