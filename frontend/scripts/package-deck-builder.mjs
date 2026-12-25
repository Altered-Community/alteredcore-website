// Builds the deck builder as a package for another application (TumultEngine's app): `npm run deck-builder:package`,
// or with a version, `npm run deck-builder:package -- 1.2.0`. Result: `dist-deckbuilder/package/`, the files to serve,
// and `dist-deckbuilder/altered-deckbuilder-<version>.tgz`, the same for `npm install`.
import { execFileSync, execSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const version = process.argv[2] ?? '0.0.0';
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) throw new Error(`deck builder: « ${version} » is not a version`);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..');
const out = join(root, 'dist-deckbuilder');
const pkg = join(out, 'package');
const source = join(root, 'src', 'deckbuilder');

rmSync(out, { recursive: true, force: true });
execFileSync(process.execPath, [join(root, 'node_modules/@angular/cli/bin/ng.js'), 'run', 'site:deck-builder'], {
  cwd: root,
  stdio: 'inherit',
});

// The tokens are on <html> on the site, on the shadow root's host here.
const css = join(pkg, 'deckbuilder.css');
const styles = readFileSync(css, 'utf8').replace(/:root((?:\[[^\]]+\])+)/g, ':host($1)').replaceAll(':root', ':host');
if (!styles.includes(':host([data-theme=dark])')) throw new Error('deck builder: no dark tokens on :host');
if (!styles.includes(':host([data-density=touch])')) throw new Error('deck builder: no touch density tokens on :host');
writeFileSync(css, styles);

// The chunks import `./main.js`: this file can take a `?v=`, not that one, which would then load twice.
writeFileSync(join(pkg, 'index.js'), "export { mountDeckbuilder } from './main.js';\n");
const { outputText } = ts.transpileDeclaration(readFileSync(join(source, 'options.ts'), 'utf8'), {
  fileName: 'options.ts',
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(pkg, 'index.d.ts'), `${outputText}export declare const mountDeckbuilder: MountDeckbuilder;\n`);

cpSync(join(repo, 'design-system/icons/sprite.svg'), join(pkg, 'icons.svg'));
// Uniques have no printed image and are always drawn. The frames of the other rarities (35 MB) stay on the site.
const renderer = join(repo, 'assets/card-renderer');
for (const folder of ['biomes', 'fonts', 'logos']) {
  cpSync(join(renderer, folder), join(pkg, 'card-renderer', folder), {
    recursive: true,
    filter: (file) => !file.endsWith('.ttf'),
  });
}
for (const faction of readdirSync(join(renderer, 'frames/OFFICIAL'))) {
  const frames = readdirSync(join(renderer, 'frames/OFFICIAL', faction)).filter((f) => f.includes('_U_FRAME_'));
  if (!frames.length) continue;
  const folder = join(pkg, 'card-renderer/frames/OFFICIAL', faction);
  mkdirSync(folder, { recursive: true });
  for (const frame of frames) cpSync(join(renderer, 'frames/OFFICIAL', faction, frame), join(folder, frame));
}

cpSync(join(out, '3rdpartylicenses.txt'), join(pkg, '3rdpartylicenses.txt'));
cpSync(join(repo, 'LICENSE-DECK-BUILDER.md'), join(pkg, 'LICENSE-DECK-BUILDER.md'));
cpSync(join(source, 'README.md'), join(pkg, 'README.md'));
writeFileSync(
  join(pkg, 'package.json'),
  `${JSON.stringify(
    {
      name: '@altered/deckbuilder',
      version,
      description: 'The deck builder of the AlteredCore site, to show in another application',
      license: 'MIT',
      repository: 'github:Altered-Community/alteredcore-website',
      type: 'module',
      exports: { '.': { types: './index.d.ts', default: './index.js' }, './*': './*' },
    },
    null,
    2,
  )}\n`,
);

execSync('npm pack --silent --pack-destination ..', { cwd: pkg, stdio: 'inherit' });
