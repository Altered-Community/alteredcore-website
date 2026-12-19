import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, OnDestroy, OnInit, effect, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { normalizeCardRef } from '../qr-ref';
import { QrScannerService } from '../qr-scanner.service';

interface ZoomCapability {
  min: number;
  max: number;
  step?: number;
}

interface ExtendedTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  zoom?: ZoomCapability;
}

interface ZoomState {
  min: number;
  max: number;
  step: number;
  value: number;
  software: boolean;
}

const SW_ZOOM_MIN = 1;
const SW_ZOOM_MAX = 3;
const SW_ZOOM_STEP = 0.25;
const ZOOM_STORE_KEY = 'cs-zoom';
const RETICLE_INSET = 0.14;
const ZOOM_INSET = 0.3;

const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1920 },
  height: { ideal: 1080 },
  advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
};

@Component({
  selector: 'app-qrscan-page',
  imports: [AcButton, AcIconButton, AcIcon],
  host: { '(document:visibilitychange)': 'onVisibilityChange()' },
  templateUrl: './qrscan.page.html',
  styleUrl: './qrscan.page.scss',
})
export class QrscanPage implements OnInit, OnDestroy {
  private readonly doc = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly scanner = inject(QrScannerService);
  private readonly features = inject(FeatureAccess);

  private readonly videoRef = viewChild<ElementRef<HTMLVideoElement>>('videoEl');

  protected readonly scanning = signal(false);
  protected readonly starting = signal(false);
  protected readonly busy = signal(false);
  protected readonly errorMsg = signal('');
  protected readonly torchSupported = signal(false);
  protected readonly torchOn = signal(false);
  protected readonly canZoomIn = signal(false);
  protected readonly canZoomOut = signal(false);
  /** CSS scale applied to `<video>` when hardware optical zoom is unavailable (1 when hardware zoom is active). */
  protected readonly cssZoom = signal(1);

  protected readonly zoomInLabel = $localize`:@@qrscan.zoomIn:Zoom avant`;
  protected readonly zoomOutLabel = $localize`:@@qrscan.zoomOut:Zoom arrière`;
  protected readonly torchLabel = $localize`:@@qrscan.torch:Torche`;

  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private zoomState: ZoomState | null = null;
  private rafId: number | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private destroyed = false;
  private startSeq = 0;
  private lastDecodeAt = 0;

  constructor() {
    effect(() => {
      const video = this.videoRef()?.nativeElement;
      if (!video || !this.stream || !this.scanning() || this.destroyed) return;
      if (video.srcObject !== this.stream) {
        video.srcObject = this.stream;
        void video.play?.()?.catch(() => undefined);
      }
      if (this.rafId === null) this.scheduleTick();
    });
  }

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const rawLegacyRef = qp.get('r');
    if (rawLegacyRef !== null && rawLegacyRef.trim() !== '') {
      const safeRef = normalizeCardRef(rawLegacyRef);
      if (!safeRef) {
        this.errorMsg.set($localize`:@@qrscan.qrUnsupported:Ce QR code n’est pas pris en charge.`);
        return;
      }
      if (this.features.isPageVisible('card')) {
        const lang = qp.get('l') || 'en';
        void this.router.navigate(['/pages/card'], {
          queryParams: { ref: safeRef, card_lang: lang },
          replaceUrl: true,
        });
        return;
      }
      this.errorMsg.set($localize`:@@qrscan.cardPageHidden:Carte détectée (${safeRef}:ref:), mais la fiche carte est désactivée.`);
      return;
    }
    void this.startCamera();
  }

  protected onVisibilityChange(): void {
    if (this.doc.hidden && (this.scanning() || this.starting())) {
      this.stopCamera();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.stopCamera();
  }

  protected async startCamera(): Promise<void> {
    if (this.starting() || this.destroyed) return;
    this.errorMsg.set('');
    this.stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      this.errorMsg.set(
        typeof window !== 'undefined' && !window.isSecureContext
          ? $localize`:@@qrscan.cameraHttps:La caméra nécessite une connexion sécurisée (HTTPS ou localhost). Utilisez « Importer une photo » à la place.`
          : $localize`:@@qrscan.cameraUnavailable:Accès à la caméra refusé ou indisponible.`,
      );
      return;
    }
    this.starting.set(true);
    const seq = ++this.startSeq;
    try {
      const mediaStream = await this.requestCameraStream();
      if (this.destroyed || this.doc.hidden || seq !== this.startSeq) {
        for (const t of mediaStream.getTracks()) t.stop();
        return;
      }
      this.stream = mediaStream;
      this.track = mediaStream.getVideoTracks()[0] ?? null;
      this.setupControls();
      this.scanning.set(true);
    } catch (err: unknown) {
      if (!this.destroyed && !this.doc.hidden && seq === this.startSeq) {
        this.errorMsg.set(this.cameraErrorMessage(err));
      }
    } finally {
      if (!this.destroyed && seq === this.startSeq) {
        this.starting.set(false);
      }
    }
  }

  private async requestCameraStream(): Promise<MediaStream> {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: 'environment' }, ...VIDEO_CONSTRAINTS },
      });
    } catch (err: unknown) {
      if (this.destroyed || this.doc.hidden) throw err;
      const name = err instanceof DOMException || err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw err;
      }
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, ...VIDEO_CONSTRAINTS },
      });
    }
  }

  private setupControls(): void {
    const caps = (this.track?.getCapabilities?.() ?? {}) as ExtendedTrackCapabilities;
    this.torchSupported.set(!!caps.torch);
    const stored = this.loadStoredZoom();

    if (caps.zoom && caps.zoom.max > caps.zoom.min) {
      const { min, max } = caps.zoom;
      const step = caps.zoom.step || (max - min) / 10;
      this.zoomState = { min, max, step, software: false, value: min };
      const hwStart =
        stored && stored.software === false
          ? Math.min(max, Math.max(min, stored.value))
          : min + (max - min) * 0.25;
      this.applyZoom(hwStart);
    } else {
      this.zoomState = {
        min: SW_ZOOM_MIN,
        max: SW_ZOOM_MAX,
        step: SW_ZOOM_STEP,
        software: true,
        value: SW_ZOOM_MIN,
      };
      const swStart =
        stored && stored.software === true
          ? Math.min(SW_ZOOM_MAX, Math.max(SW_ZOOM_MIN, stored.value))
          : SW_ZOOM_MIN;
      this.applyZoom(swStart);
    }
  }

  private loadStoredZoom(): { software: boolean; value: number } | null {
    try {
      const raw = window.localStorage.getItem(ZOOM_STORE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as unknown;
      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof (parsed as { value?: unknown }).value === 'number' &&
        typeof (parsed as { software?: unknown }).software === 'boolean'
      ) {
        return parsed as { software: boolean; value: number };
      }
    } catch {
      // Ignore storage errors (private mode, quota, invalid JSON)
    }
    return null;
  }

  private saveZoom(): void {
    if (!this.zoomState) return;
    try {
      window.localStorage.setItem(
        ZOOM_STORE_KEY,
        JSON.stringify({ software: this.zoomState.software, value: this.zoomState.value }),
      );
    } catch {
      // Ignore storage errors
    }
  }

  private applyZoom(nextValue: number): void {
    if (!this.zoomState) return;
    const clamped = Math.min(this.zoomState.max, Math.max(this.zoomState.min, Number(nextValue.toFixed(4))));
    this.zoomState.value = clamped;
    this.canZoomOut.set(clamped > this.zoomState.min + 1e-6);
    this.canZoomIn.set(clamped < this.zoomState.max - 1e-6);
    if (this.zoomState.software) {
      this.cssZoom.set(clamped);
    } else {
      this.cssZoom.set(1);
      if (this.track) {
        void this.track
          .applyConstraints({ advanced: [{ zoom: clamped }] } as unknown as MediaTrackConstraints)
          .catch(() => undefined);
      }
    }
    this.saveZoom();
  }

  private cameraErrorMessage(err: unknown): string {
    const name = err instanceof DOMException || err instanceof Error ? err.name : '';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return $localize`:@@qrscan.cameraNotFound:Aucune caméra détectée sur cet appareil. Utilisez « Importer une photo ».`;
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return $localize`:@@qrscan.cameraDenied:Accès à la caméra refusé par le navigateur. Autorisez la caméra dans les paramètres du site puis réessayez.`;
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return $localize`:@@qrscan.cameraBusy:La caméra est déjà utilisée par une autre application.`;
    }
    return $localize`:@@qrscan.cameraUnavailable:Accès à la caméra refusé ou indisponible.`;
  }

  protected stopCamera(): void {
    this.startSeq++;
    this.starting.set(false);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const video = this.videoRef()?.nativeElement;
    if (video && video.srcObject) {
      video.srcObject = null;
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas = null;
    }
    this.track = null;
    this.zoomState = null;
    this.canZoomIn.set(false);
    this.canZoomOut.set(false);
    this.cssZoom.set(1);
    this.scanning.set(false);
    this.torchOn.set(false);
    this.torchSupported.set(false);
  }

  protected zoomIn(): void {
    if (!this.zoomState) return;
    this.applyZoom(this.zoomState.value + this.zoomState.step);
  }

  protected zoomOut(): void {
    if (!this.zoomState) return;
    this.applyZoom(this.zoomState.value - this.zoomState.step);
  }

  protected async toggleTorch(): Promise<void> {
    const activeTrack = this.track;
    if (!activeTrack || this.destroyed) return;
    const next = !this.torchOn();
    try {
      await activeTrack.applyConstraints({ advanced: [{ torch: next }] } as unknown as MediaTrackConstraints);
      if (!this.destroyed && this.track === activeTrack) {
        this.torchOn.set(next);
      }
    } catch {
      // Unsupported on device
    }
  }

  protected async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.errorMsg.set('');
    this.busy.set(true);
    try {
      const raw = await this.scanner.decodeFile(file);
      if (this.destroyed) return;
      if (!raw) {
        this.errorMsg.set($localize`:@@qrscan.qrUnsupported:Ce QR code n’est pas pris en charge.`);
        return;
      }
      await this.handleRawQr(raw);
    } catch {
      if (!this.destroyed) {
        this.errorMsg.set($localize`:@@qrscan.imageReadFailed:Impossible de lire cette image. Veuillez réessayer avec une autre photo.`);
      }
    } finally {
      if (!this.destroyed) {
        this.busy.set(false);
        if (this.scanning() && this.rafId === null) {
          this.scheduleTick();
        }
      }
      input.value = '';
    }
  }

  private scheduleTick(): void {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(() => this.tick());
  }

  private decodeCrop(video: HTMLVideoElement, sx: number, sy: number, sw: number, sh: number): string | null {
    const srcW = Math.floor(sw);
    const srcH = Math.floor(sh);
    if (srcW <= 0 || srcH <= 0) return null;
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.floor(srcW * scale));
    const dstH = Math.max(1, Math.floor(srcH * scale));
    if (!this.canvas) this.canvas = document.createElement('canvas');
    this.canvas.width = dstW;
    this.canvas.height = dstH;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, Math.floor(sx), Math.floor(sy), srcW, srcH, 0, 0, dstW, dstH);
    const img = ctx.getImageData(0, 0, dstW, dstH);
    return this.scanner.decodeImageData(img.data, img.width, img.height);
  }

  /**
   * Two-pass decode matching preprod: outer reticle (`0.14` inset, adjusted for software zoom)
   * followed by an inner tight crop (`0.30` inset) for whole-card framing without macro blur.
   */
  protected decodeFrame(video: HTMLVideoElement): string | null {
    if (video.readyState !== video.HAVE_ENOUGH_DATA || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return null;
    }
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const z = this.zoomState?.software ? this.zoomState.value : 1;
    const side = (Math.min(vw, vh) * (1 - 2 * RETICLE_INSET)) / z;
    const mx = (vw - side) / 2;
    const my = (vh - side) / 2;
    const outer = this.decodeCrop(video, mx, my, side, side);
    if (outer) return outer;
    const zx = mx + side * ZOOM_INSET;
    const zy = my + side * ZOOM_INSET;
    const zSide = side * (1 - 2 * ZOOM_INSET);
    return this.decodeCrop(video, zx, zy, zSide, zSide);
  }

  private tick(): void {
    this.rafId = null;
    if (this.destroyed || !this.scanning() || this.busy()) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastDecodeAt < 125) {
      this.scheduleTick();
      return;
    }
    this.lastDecodeAt = now;
    const video = this.videoRef()?.nativeElement;
    if (video) {
      const raw = this.decodeFrame(video);
      if (raw) {
        void this.handleRawQr(raw);
        return;
      }
    }
    this.scheduleTick();
  }

  private async handleRawQr(raw: string): Promise<void> {
    this.busy.set(true);
    this.stopCamera();
    try {
      const res = await this.scanner.resolveRawQr(raw);
      if (this.destroyed) return;
      const safeRef = normalizeCardRef(res.ref);
      if (safeRef) {
        if (this.features.isPageVisible('card')) {
          await this.router.navigate(['/pages/card'], { queryParams: { ref: safeRef } });
        } else {
          this.errorMsg.set($localize`:@@qrscan.cardPageHidden:Carte détectée (${safeRef}:ref:), mais la fiche carte est désactivée.`);
        }
        return;
      }
      this.errorMsg.set(
        res.reason === 'qr'
          ? $localize`:@@qrscan.qrUnsupported:Ce QR code n’est pas pris en charge.`
          : $localize`:@@qrscan.resolveFailed:Une erreur est survenue. Veuillez réessayer.`,
      );
    } finally {
      if (!this.destroyed) {
        this.busy.set(false);
      }
    }
  }
}
