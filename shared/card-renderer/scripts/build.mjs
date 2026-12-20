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

const externalDeps = ['html-to-image', 'qrcode-generator'];

// 2. Bundle shared library ESM (`dist/index.js`) with workspace deps externalized
await esbuild.build({
  entryPoints: [resolve(rootDir, 'src/index.ts')],
  outfile: resolve(distDir, 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  sourcemap: true,
  sourcesContent: false,
  external: externalDeps,
});

// 3. Bundle granular subpath ESM entries (`dist/{cdn,dom,text,export,web-component}.js`)
const subpaths = ['cdn', 'dom', 'text', 'export', 'web-component'];
await Promise.all(
  subpaths.map((name) =>
    esbuild.build({
      entryPoints: [resolve(rootDir, `src/${name}.ts`)],
      outfile: resolve(distDir, `${name}.js`),
      bundle: true,
      format: 'esm',
      platform: 'browser',
      target: ['es2022'],
      sourcemap: true,
      sourcesContent: false,
      external: externalDeps,
    }),
  ),
);

// 4. Bundle standalone <altered-card> Web Component (`assets/js/card-renderer/altered-card.js`) — fully self-contained IIFE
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

console.log('Built @alteredcore/card-renderer -> dist/{index,cdn,dom,text,export,web-component}.js + assets/js/card-renderer/altered-card.js');
