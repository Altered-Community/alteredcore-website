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

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** Computes the IEEE 802.3 CRC-32 checksum (unsigned 32-bit) used in ZIP headers. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c = CRC32_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export class ZipError extends Error {}

interface ZipEntryRecord {
  normPath: string;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

function normalizeZipPath(path: string): string {
  if (path.includes('\0')) throw new ZipError('unsafe entry path');
  const cleaned = path.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = cleaned.split('/');
  if (segments.some((seg) => seg === '..')) {
    throw new ZipError('unsafe entry path');
  }
  return cleaned.toLowerCase();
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
  const disk = tail.getUint16(eocd + 4, true);
  const cdDisk = tail.getUint16(eocd + 6, true);
  const diskEntries = tail.getUint16(eocd + 8, true);
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipError('ZIP64 unsupported');
  }
  if (disk !== 0 || cdDisk !== 0 || diskEntries !== count) {
    throw new ZipError('multi-disk archive unsupported');
  }
  if (cdOffset + cdSize > file.size) throw new ZipError('corrupt central directory');
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const decoder = new TextDecoder();
  const entries: ZipEntryRecord[] = [];
  let n = 0;
  for (let p = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== CENTRAL) throw new ZipError('corrupt central directory');
    const flags = cd.getUint16(p + 8, true);
    if ((flags & 1) !== 0) throw new ZipError('encrypted zip entry unsupported');
    const method = cd.getUint16(p + 10, true);
    const crc = cd.getUint32(p + 16, true);
    const compressedSize = cd.getUint32(p + 20, true);
    const size = cd.getUint32(p + 24, true);
    const nameLength = cd.getUint16(p + 28, true);
    const extraLength = cd.getUint16(p + 30, true);
    const commentLength = cd.getUint16(p + 32, true);
    const localOffset = cd.getUint32(p + 42, true);
    if (p + 46 + nameLength + extraLength + commentLength > cd.byteLength) {
      throw new ZipError('corrupt central directory');
    }
    const path = decoder.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    const normPath = normalizeZipPath(path);
    if (path.endsWith('/') || path.endsWith('\\')) continue;
    entries.push({ normPath, method, crc, compressedSize, size, localOffset });
  }
  if (n !== count) throw new ZipError('corrupt central directory');

  const wanted = normalizeZipPath(name);
  let target = entries.find((e) => e.normPath === wanted || e.normPath.endsWith(`/${wanted}`));
  if (!target && wanted.includes('/')) {
    const base = wanted.split('/').pop() ?? wanted;
    target = entries.find((e) => e.normPath === base || e.normPath.endsWith(`/${base}`));
  }
  if (!target) return null;

  const { method, crc, compressedSize, size, localOffset } = target;
  if (size > MAX_ENTRY_BYTES || compressedSize > MAX_ENTRY_BYTES) throw new ZipError('entry too large');
  const local = new DataView(await file.slice(localOffset, localOffset + 30).arrayBuffer());
  if (local.byteLength < 30 || local.getUint32(0, true) !== LOCAL) throw new ZipError('corrupt local header');
  if ((local.getUint16(6, true) & 1) !== 0) throw new ZipError('encrypted zip entry unsupported');
  const start = localOffset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  if (start + compressedSize > file.size) throw new ZipError('corrupt archive');
  const data = file.slice(start, start + compressedSize);
  let rawBytes: Uint8Array;
  if (method === 0) {
    if (compressedSize !== size) throw new ZipError('corrupt stored entry');
    rawBytes = new Uint8Array(await data.arrayBuffer());
  } else if (method === 8) {
    // The declared size can lie: the inflated bytes are counted as they come. (`data.stream()`
    // would spare a copy, but jsdom's Blob has none; the compressed size is capped above.)
    try {
      const inflated = new Response(await data.arrayBuffer())
        .body!
        .pipeThrough(new DecompressionStream('deflate-raw'))
        .pipeThrough(sizeGuard(MAX_ENTRY_BYTES));
      rawBytes = new Uint8Array(await new Response(inflated).arrayBuffer());
    } catch (err) {
      if (err instanceof ZipError) throw err;
      throw new ZipError('corrupt deflate stream');
    }
    if (rawBytes.byteLength !== size) throw new ZipError('corrupt entry size');
  } else {
    throw new ZipError(`unsupported compression method ${method}`);
  }
  if (crc32(rawBytes) !== crc) throw new ZipError('corrupt entry checksum');
  return decoder.decode(rawBytes);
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
