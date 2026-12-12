// Runs `ng test --watch=false` across Node 22 (CI) and Node 25/26+ (local),
// adding `--no-experimental-webstorage` only when supported by the running Node binary
// so jsdom's localStorage is not shadowed by Node's experimental Web Storage warning/getter.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ngBin = join(root, 'node_modules', '@angular', 'cli', 'bin', 'ng.js');

const env = { ...process.env };
const flag = '--no-experimental-webstorage';
if (process.allowedNodeEnvironmentFlags.has(flag)) {
  const existing = env['NODE_OPTIONS'] ?? '';
  if (!existing.split(/\s+/).includes(flag)) {
    env['NODE_OPTIONS'] = existing ? `${existing} ${flag}` : flag;
  }
}

const extraArgs = process.argv.slice(2);
const hasWatch = extraArgs.some((a) => a === '--watch' || a.startsWith('--watch=') || a === '--no-watch');
const args = [ngBin, 'test', ...(hasWatch ? [] : ['--watch=false']), ...extraArgs];

const result = spawnSync(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
