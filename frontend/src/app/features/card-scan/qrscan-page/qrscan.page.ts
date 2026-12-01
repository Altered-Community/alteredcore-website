import { Component, ElementRef, OnDestroy, OnInit, effect, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { QrScannerService } from '../qr-scanner.service';

@Component({
  selector: 'app-qrscan-page',
  imports: [AcButton, AcIconButton, AcIcon],
  templateUrl: './qrscan.page.html',
  styleUrl: './qrscan.page.scss',
})
export class QrscanPage implements OnInit, OnDestroy {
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
  protected readonly zoom = signal(1);

  protected readonly zoomInLabel = $localize`:@@qrscan.zoomIn:Zoom avant`;
  protected readonly zoomOutLabel = $localize`:@@qrscan.zoomOut:Zoom arrière`;
  protected readonly torchLabel = $localize`:@@qrscan.torch:Torche`;

  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private rafId: number | null = null;
  private canvas: HTMLCanvasElement | null = null;

  constructor() {
    effect(() => {
      const video = this.videoRef()?.nativeElement;
      if (!video || !this.stream || !this.scanning()) return;
      if (video.srcObject !== this.stream) {
        video.srcObject = this.stream;
        void video.play().catch(() => undefined);
      }
      if (this.rafId === null) this.scheduleTick();
    });
  }

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const legacyRef = qp.get('r');
    if (legacyRef) {
      if (this.features.isPageVisible('card')) {
        const lang = qp.get('l') || 'en';
        void this.router.navigate(['/pages/card'], {
          queryParams: { ref: legacyRef, card_lang: lang },
          replaceUrl: true,
        });
        return;
      }
      this.errorMsg.set(legacyRef);
      return;
    }
    void this.startCamera();
  }

  ngOnDestroy(): void {
    this.stopCamera();
  }

  protected async startCamera(): Promise<void> {
    if (this.starting()) return;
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
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      this.track = this.stream.getVideoTracks()[0] ?? null;
      const caps = this.track?.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean } | undefined;
      this.torchSupported.set(!!caps?.torch);
      this.scanning.set(true);
    } catch (err: unknown) {
      this.errorMsg.set(this.cameraErrorMessage(err));
    } finally {
      this.starting.set(false);
    }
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
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    this.track = null;
    this.scanning.set(false);
    this.torchOn.set(false);
  }

  protected adjustZoom(delta: number): void {
    this.zoom.update((z) => Math.min(3, Math.max(1, Number((z + delta).toFixed(2)))));
  }

  protected async toggleTorch(): Promise<void> {
    if (!this.track) return;
    const next = !this.torchOn();
    try {
      await this.track.applyConstraints({ advanced: [{ torch: next }] } as unknown as MediaTrackConstraints);
      this.torchOn.set(next);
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
      if (!raw) {
        this.errorMsg.set($localize`:@@qrscan.qrUnsupported:Ce QR code n’est pas pris en charge.`);
        return;
      }
      await this.handleRawQr(raw);
    } finally {
      this.busy.set(false);
      input.value = '';
    }
  }

  private scheduleTick(): void {
    this.rafId = requestAnimationFrame(() => this.tick());
  }

  private tick(): void {
    if (!this.scanning() || this.busy()) return;
    const video = this.videoRef()?.nativeElement;
    if (video && video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const z = this.zoom();
      const side = Math.floor((Math.min(vw, vh) * 0.72) / z);
      const sx = Math.floor((vw - side) / 2);
      const sy = Math.floor((vh - side) / 2);
      if (!this.canvas) this.canvas = document.createElement('canvas');
      this.canvas.width = side;
      this.canvas.height = side;
      const ctx = this.canvas.getContext('2d');
      if (ctx && side > 0) {
        ctx.drawImage(video, sx, sy, side, side, 0, 0, side, side);
        const img = ctx.getImageData(0, 0, side, side);
        const raw = this.scanner.decodeImageData(img.data, img.width, img.height);
        if (raw) {
          void this.handleRawQr(raw);
          return;
        }
      }
    }
    this.scheduleTick();
  }

  private async handleRawQr(raw: string): Promise<void> {
    this.busy.set(true);
    this.stopCamera();
    try {
      const res = await this.scanner.resolveRawQr(raw);
      if (res.ref) {
        if (this.features.isPageVisible('card')) {
          await this.router.navigate(['/pages/card'], { queryParams: { ref: res.ref } });
        } else {
          this.errorMsg.set(res.ref);
        }
        return;
      }
      this.errorMsg.set(
        res.reason === 'qr'
          ? $localize`:@@qrscan.qrUnsupported:Ce QR code n’est pas pris en charge.`
          : $localize`:@@qrscan.resolveFailed:Une erreur est survenue. Veuillez réessayer.`,
      );
    } finally {
      this.busy.set(false);
    }
  }
}
