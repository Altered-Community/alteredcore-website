import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import jsQR from 'jsqr';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { extractDirectRef } from './qr-ref';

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
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return this.decodeImageData(imageData.data, imageData.width, imageData.height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async resolveRawQr(raw: string): Promise<{ ref: string | null; reason: 'qr' | 'resolve' | null }> {
    const direct = extractDirectRef(raw);
    const apiUrl = this.bootstrap.flags().cardScanApiUrl || 'https://qr.altered.re/api.php';
    try {
      const res = await firstValueFrom(
        this.http.get<{ ref?: string }>(apiUrl, { params: { q: raw } }),
      );
      if (res?.ref) return { ref: res.ref, reason: null };
      if (direct) return { ref: direct, reason: null };
      return { ref: null, reason: 'qr' };
    } catch {
      if (direct) return { ref: direct, reason: null };
      return { ref: null, reason: 'resolve' };
    }
  }
}
