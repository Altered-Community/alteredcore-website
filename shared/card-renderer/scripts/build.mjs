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

// 1. Generate TypeScript declaration files (`dist/*.d.ts`) portably without shell spawning
const tscEntry = resolve(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
execFileSync(process.execPath, [tscEntry, '-p', resolve(rootDir, 'tsconfig.json')], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: false,
});

const externalDeps = ['html-to-image', 'qrcode-generator'];

// 2. Single multi-entry ESM build with code-splitting so shared singletons & modules are never duplicated
await esbuild.build({
  entryPoints: {
    index: resolve(rootDir, 'src/index.ts'),
    cdn: resolve(rootDir, 'src/cdn.ts'),
    dom: resolve(rootDir, 'src/dom.ts'),
    text: resolve(rootDir, 'src/text.ts'),
    export: resolve(rootDir, 'src/export.ts'),
    'web-component': resolve(rootDir, 'src/web-component.ts'),
  },
  outdir: distDir,
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  sourcemap: true,
  sourcesContent: false,
  external: externalDeps,
});

// 3. Bundle standalone <altered-card> Web Component (`assets/js/card-renderer/altered-card.js`) — fully self-contained IIFE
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

console.log('Built @alteredcore/card-renderer -> dist/{index,cdn,dom,text,export,web-component}.js (split) + assets/js/card-renderer/altered-card.js');
