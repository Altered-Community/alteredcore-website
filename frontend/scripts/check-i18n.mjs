// Checks src/locale/messages.en.json against messages extracted from the sources
// (`ng extract-i18n` -> dist/i18n/messages.json, French).
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = JSON.parse(readFileSync(join(root, 'dist', 'i18n', 'messages.json'), 'utf8')).translations;
const en = JSON.parse(readFileSync(join(root, 'src', 'locale', 'messages.en.json'), 'utf8')).translations;

const placeholders = (text) => [...text.matchAll(/\{\$([A-Za-z0-9_]+)\}/g)].map((m) => m[1]).sort().join(',');
const errors = [];

for (const [id, text] of Object.entries(source)) {
  if (!/[a-zA-Z]/.test(id)) errors.push(`no custom id (i18n="@@area.key", $localize\`:@@area.key:…\`): « ${text} »`);
  else if (!(id in en)) errors.push(`${id}: no English translation (« ${text} »)`);
  else if (placeholders(text) !== placeholders(en[id])) errors.push(`${id}: placeholders differ (« ${text} » / « ${en[id]} »)`);
}
for (const id of Object.keys(en)) {
  if (!(id in source)) errors.push(`${id}: translation of a message that no longer exists`);
}

// Angular reads literal braces in a template's i18n message as an ICU expression and throws NG0702 when the view is
// created: the whole page stays blank. `$localize` messages are plain text and may have them.
const withoutPlaceholders = (text) => text.replace(/\{\$[A-Za-z0-9_]+\}/g, '');
const literalBraces = (text) => /\{(?![^{},]*,\s*(?:plural|select|selectordinal)\s*,)[^{}]*\}/.test(
  // ICU cases (`=1 {one}`, `other {…}`) are not literal braces: only messages that are no ICU expression are checked
  /,\s*(?:plural|select|selectordinal)\s*,/.test(text) ? '' : withoutPlaceholders(text),
);
const templates = globSync('src/app/**/*.{html,ts}', { cwd: root, exclude: (f) => String(f.name ?? f).endsWith('.spec.ts') })
  .map((file) => readFileSync(join(root, file), 'utf8'));
for (const [id, text] of Object.entries(source)) {
  if (!literalBraces(text) && !literalBraces(en[id] ?? '')) continue;
  const inTemplate = new RegExp(`i18n(?:-[\\w-]+)?="[^"]*@@${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`);
  if (templates.some((t) => inTemplate.test(t))) errors.push(`${id}: literal braces in a template message, interpolate them (« ${text} »)`);
}

if (errors.length) {
  console.error(`i18n: ${errors.length} problem(s) in src/locale/messages.en.json\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`i18n: ${Object.keys(source).length} messages, all translated`);
