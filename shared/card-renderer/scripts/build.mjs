import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(rootDir, 'dist');
const assetsJsDir = resolve(rootDir, '../../assets/js/card-renderer');

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });
mkdirSync(assetsJsDir, { recursive: true });

// 1. Generate TypeScript declaration files (`dist/*.d.ts`)
const tscBin = resolve(rootDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');
execFileSync(tscBin, ['-p', resolve(rootDir, 'tsconfig.json')], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

// 2. Bundle shared library ESM (`dist/index.js`) with all dependencies included for CI zero-install plugins
await esbuild.build({
  entryPoints: [resolve(rootDir, 'src/index.ts')],
  outfile: resolve(distDir, 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  sourcemap: true,
});

// 3. Bundle zero-dependency CDN subpath ESM (`dist/cdn.js`) for lightweight consumers (e.g. public frontend)
await esbuild.build({
  entryPoints: [resolve(rootDir, 'src/cdn.ts')],
  outfile: resolve(distDir, 'cdn.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  sourcemap: true,
});

// 4. Bundle standalone <altered-card> Web Component (`assets/js/card-renderer/altered-card.js`)
await esbuild.build({
  entryPoints: [resolve(rootDir, 'src/browser-entry.ts')],
  outfile: resolve(assetsJsDir, 'altered-card.js'),
  bundle: true,
  format: 'iife',
  minify: true,
  platform: 'browser',
  target: ['es2022'],
  sourcemap: false,
});

console.log('Built @alteredcore/card-renderer -> dist/index.js + dist/cdn.js + assets/js/card-renderer/altered-card.js');
