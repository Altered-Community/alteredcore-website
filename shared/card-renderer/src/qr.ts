import qrcode from 'qrcode-generator';

export type QrVersion = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

const QR_M_BYTES = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
const QR_CACHE_MAX = 500;
const utf8Encoder = new TextEncoder();
const EMPTY_QR: QrModules = { size: 0, path: '' };

export function qrVersion(text: string): QrVersion {
  const bytes = utf8Encoder.encode(text).length;
  const i = QR_M_BYTES.findIndex((max) => bytes + 3 <= max);
  return (i === -1 ? 10 : i + 1) as QrVersion;
}

export interface QrModules {
  size: number;
  path: string;
}

const qrCache = new Map<string, QrModules>();

/** Generate cached SVG path runs for a QR code payload (error correction M, no quiet zone). */
export function qrModules(payload: string): QrModules {
  const hit = qrCache.get(payload);
  if (hit) {
    // True LRU touch-on-hit
    qrCache.delete(payload);
    qrCache.set(payload, hit);
    return hit;
  }

  let code: ReturnType<typeof qrcode>;
  try {
    code = qrcode(qrVersion(payload), 'M');
    code.addData(payload);
    code.make();
  } catch {
    return EMPTY_QR;
  }

  const n = code.getModuleCount();
  let path = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!code.isDark(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && code.isDark(r, c)) c++;
      path += `M${start} ${r}h${c - start}v1H${start}z`;
    }
  }
  const value = { size: n, path };
  if (qrCache.size >= QR_CACHE_MAX) {
    const oldest = qrCache.keys().next().value;
    if (oldest !== undefined) qrCache.delete(oldest);
  }
  qrCache.set(payload, value);
  return value;
}

const NONCE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function makeQrNonce(len = 10): string {
  const n = Math.max(0, len | 0);
  if (n === 0) return '';
  let out = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(n);
    crypto.getRandomValues(buf);
    for (let i = 0; i < n; i++) out += NONCE_CHARS[buf[i] % NONCE_CHARS.length];
  } else {
    for (let i = 0; i < n; i++) out += NONCE_CHARS[Math.floor(Math.random() * NONCE_CHARS.length)];
  }
  return out;
}

export function buildQrPayload(reference: string, rarityRef: string, withNonce = false): string {
  if (!withNonce || rarityRef.toUpperCase() === 'UNIQUE') return reference;
  return `${reference}-${makeQrNonce(10)}`;
}
