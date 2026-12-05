/**
 * Reads one file out of a ZIP archive in the browser: central directory lookup, then the entry
 * stored as is or inflated with `DecompressionStream('deflate-raw')`. No ZIP64, no encryption:
 * enough for the altered.gg personal-data export. Size limits keep a crafted archive (a « zip
 * bomb ») from filling the memory: the file, and each entry read, compressed and inflated.
 */

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** End of central directory record without comment, plus the longest comment. */
const EOCD_SEARCH = 22 + 0xffff;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;

export class ZipError extends Error {}

interface ZipEntryRecord {
  normPath: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

function normalizeZipPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

/**
 * Text of the entry matching `name` (case-insensitive path suffix like `clear/collection.csv`,
 * falling back to basename `collection.csv` only if no suffix match exists); `null` when absent.
 */
export async function readZipText(file: Blob, name: string): Promise<string | null> {
  if (file.size > MAX_FILE_BYTES) throw new ZipError('archive too large');
  const tailStart = Math.max(0, file.size - EOCD_SEARCH);
  const tail = new DataView(await file.slice(tailStart).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === EOCD && tail.getUint16(i + 20, true) === tail.byteLength - (i + 22)) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('not a zip archive');
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipError('ZIP64 unsupported');
  }
  if (cdOffset + cdSize > file.size) throw new ZipError('corrupt central directory');
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const decoder = new TextDecoder();
  const entries: ZipEntryRecord[] = [];
  for (let p = 0, n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== CENTRAL) throw new ZipError('corrupt central directory');
    const method = cd.getUint16(p + 10, true);
    const compressedSize = cd.getUint32(p + 20, true);
    const size = cd.getUint32(p + 24, true);
    const nameLength = cd.getUint16(p + 28, true);
    const extraLength = cd.getUint16(p + 30, true);
    const commentLength = cd.getUint16(p + 32, true);
    const localOffset = cd.getUint32(p + 42, true);
    if (p + 46 + nameLength > cd.byteLength) throw new ZipError('corrupt central directory');
    const path = decoder.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    if (path.endsWith('/') || path.endsWith('\\')) continue;
    entries.push({ normPath: normalizeZipPath(path), method, compressedSize, size, localOffset });
  }

  const wanted = normalizeZipPath(name);
  let target = entries.find((e) => e.normPath === wanted || e.normPath.endsWith(`/${wanted}`));
  if (!target && wanted.includes('/')) {
    const base = wanted.split('/').pop() ?? wanted;
    target = entries.find((e) => e.normPath === base || e.normPath.endsWith(`/${base}`));
  }
  if (!target) return null;

  const { method, compressedSize, size, localOffset } = target;
  if (size > MAX_ENTRY_BYTES || compressedSize > MAX_ENTRY_BYTES) throw new ZipError('entry too large');
  const local = new DataView(await file.slice(localOffset, localOffset + 30).arrayBuffer());
  if (local.byteLength < 30 || local.getUint32(0, true) !== LOCAL) throw new ZipError('corrupt local header');
  const start = localOffset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  if (start + compressedSize > file.size) throw new ZipError('corrupt archive');
  const data = file.slice(start, start + compressedSize);
  if (method === 0) return data.text();
  if (method !== 8) throw new ZipError(`unsupported compression method ${method}`);
  // The declared size can lie: the inflated bytes are counted as they come. (`data.stream()`
  // would spare a copy, but jsdom's Blob has none; the compressed size is capped above.)
  const inflated = new Response(await data.arrayBuffer()).body!.pipeThrough(new DecompressionStream('deflate-raw')).pipeThrough(sizeGuard(MAX_ENTRY_BYTES));
  return new Response(inflated).text();
}

/** Passes the chunks through, and errors the stream past `max` bytes. */
function sizeGuard(max: number): TransformStream<Uint8Array, Uint8Array> {
  let total = 0;
  return new TransformStream({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > max) throw new ZipError('entry too large');
      controller.enqueue(chunk);
    },
  });
}
