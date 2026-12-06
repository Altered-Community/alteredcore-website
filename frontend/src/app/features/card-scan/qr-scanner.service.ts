import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import jsQR from 'jsqr';
import { firstValueFrom, timeout } from 'rxjs';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { extractDirectRef, normalizeCardRef } from './qr-ref';

const MAX_DECODE_SIDE = 1920;
export const MAX_QR_QUERY_LENGTH = 512;
export const QR_RESOLVE_TIMEOUT_MS = 10_000;
const PRIVATE_QR_PREFIX_RE = /^(?:wifi:|otpauth(?:-migration)?:|mailto:|tel:|smsto?:|begin:vcard|bitcoin:|ethereum:)/i;

@Service()
export class QrScannerService {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);

  decodeImageData(data: Uint8ClampedArray, width: number, height: number): string | null {
    const code = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
    return code?.data ?? null;
  }

  async decodeFile(file: File): Promise<string | null> {
    const url = URL.createObjectURL(file);
    let canvas: HTMLCanvasElement | null = null;
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = url;
      });
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (srcW <= 0 || srcH <= 0) return null;
      const scale = Math.min(1, MAX_DECODE_SIDE / Math.max(srcW, srcH));
      const width = Math.max(1, Math.round(srcW * scale));
      const height = Math.max(1, Math.round(srcH * scale));
      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, width, height);
      const imageData = ctx.getImageData(0, 0, width, height);
      return this.decodeImageData(imageData.data, imageData.width, imageData.height);
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      URL.revokeObjectURL(url);
    }
  }

  async resolveRawQr(raw: string): Promise<{ ref: string | null; reason: 'qr' | 'resolve' | null }> {
    const trimmed = raw.trim();
    const direct = extractDirectRef(trimmed);
    if (direct) {
      return { ref: direct, reason: null };
    }
    if (!trimmed || trimmed.length > MAX_QR_QUERY_LENGTH || PRIVATE_QR_PREFIX_RE.test(trimmed)) {
      return { ref: null, reason: 'qr' };
    }
    const apiUrl = this.bootstrap.flags().cardScanApiUrl || 'https://qr.altered.re/api.php';
    try {
      const res = await firstValueFrom(
        this.http.get<{ ref?: string }>(apiUrl, { params: { q: trimmed } }).pipe(timeout(QR_RESOLVE_TIMEOUT_MS)),
      );
      const safeRef = normalizeCardRef(res?.ref);
      if (safeRef) return { ref: safeRef, reason: null };
      return { ref: null, reason: 'qr' };
    } catch {
      return { ref: null, reason: 'resolve' };
    }
  }
}
