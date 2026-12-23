// Serves the package under /deckbuilder/ and page.html for every other URL, as an application with its own router does.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const files = join(here, '../../../frontend/dist-deckbuilder/package');
if (!existsSync(files)) throw new Error('No package: npm run deck-builder:package in frontend/');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };

createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const inPackage = pathname.startsWith('/deckbuilder/');
  const file = inPackage ? join(files, normalize(pathname.slice('/deckbuilder'.length))) : join(here, 'page.html');
  if (!existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': inPackage ? (types[extname(file)] ?? 'application/octet-stream') : 'text/html' });
  createReadStream(file).pipe(res);
}).listen(4390);
