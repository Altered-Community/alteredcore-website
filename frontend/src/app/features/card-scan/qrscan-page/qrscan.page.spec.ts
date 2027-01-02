import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { QrScannerService } from '../qr-scanner.service';
import { QrscanPage } from './qrscan.page';

describe('QrscanPage', () => {
  let decodeFileSpy: ReturnType<typeof vi.fn>;
  let decodeImageDataSpy: ReturnType<typeof vi.fn>;
  let resolveRawQrSpy: ReturnType<typeof vi.fn>;
  let originalMediaDevices: MediaDevices | undefined;

  beforeEach(() => {
    localStorage.clear();
    originalMediaDevices = navigator.mediaDevices;
    decodeFileSpy = vi.fn();
    decodeImageDataSpy = vi.fn(() => null);
    resolveRawQrSpy = vi.fn(async () => ({ ref: 'ALT_CORE_B_AX_01_C', reason: null }));
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: originalMediaDevices,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function configure(getUserMedia: ReturnType<typeof vi.fn>) {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
      writable: true,
    });
    TestBed.configureTestingModule({
      imports: [QrscanPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
        { provide: FeatureAccess, useValue: { isPageVisible: () => true } },
        {
          provide: QrScannerService,
          useValue: {
            decodeFile: decodeFileSpy,
            decodeImageData: decodeImageDataSpy,
            resolveRawQr: resolveRawQrSpy,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(QrscanPage);
    fixture.detectChanges();
    return fixture;
  }

  it('stops MediaStream tracks if component is destroyed before getUserMedia resolves and disables upload while starting', async () => {
    let resolveStream!: (stream: MediaStream) => void;
    const pending = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });
    const getUserMedia = vi.fn(() => pending);
    const fixture = configure(getUserMedia);

    // While starting, file input and upload button are disabled and accessible
    const el = fixture.nativeElement as HTMLElement;
    const fileInput = el.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).not.toBeNull();
    expect(fileInput.classList.contains('ac-sr-only')).toBe(true);
    expect(fileInput.getAttribute('tabindex')).toBe('-1');
    expect(fileInput.disabled).toBe(true);

    const stopSpy = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopSpy }],
      getVideoTracks: () => [{ stop: stopSpy }],
    } as unknown as MediaStream;

    fixture.destroy();
    resolveStream(fakeStream);
    await Promise.resolve();
    await Promise.resolve();

    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  it('catches decodeFile rejections in onFileSelected and displays an error notice', async () => {
    const getUserMedia = vi.fn(() => Promise.reject(new DOMException('denied', 'NotAllowedError')));
    decodeFileSpy.mockRejectedValueOnce(new Error('Image load failed'));

    const fixture = configure(getUserMedia);
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    const fileInput = fixture.nativeElement.querySelector('input[type="file"]') as HTMLInputElement;
    const fakeFile = new File(['bad'], 'broken.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [fakeFile], configurable: true });

    await (fixture.componentInstance as unknown as { onFileSelected(e: Event): Promise<void> }).onFileSelected({
      target: fileInput,
    } as unknown as Event);
    fixture.detectChanges();

    const alertEl = fixture.nativeElement.querySelector('.ac-notice--danger[role="alert"]');
    expect(alertEl).not.toBeNull();
    expect(alertEl.textContent?.trim().length).toBeGreaterThan(0);
  });

  it('requests 1920x1080 continuous focus with exact->ideal environment fallback and applies persisted hardware zoom', async () => {
    const applyConstraints = vi.fn(() => Promise.resolve());
    const stopSpy = vi.fn();
    const fakeTrack = {
      stop: stopSpy,
      getCapabilities: () => ({ zoom: { min: 1, max: 5, step: 0.5 }, torch: true }),
      applyConstraints,
    };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getVideoTracks: () => [fakeTrack],
    } as unknown as MediaStream;

    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('overconstrained', 'OverconstrainedError'))
      .mockResolvedValueOnce(fakeStream);

    const fixture = configure(getUserMedia);
    await vi.waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledTimes(2);
    });
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(getUserMedia).toHaveBeenNthCalledWith(1, {
      video: {
        facingMode: { exact: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        advanced: [{ focusMode: 'continuous' }],
      },
    });
    expect(getUserMedia).toHaveBeenNthCalledWith(2, {
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        advanced: [{ focusMode: 'continuous' }],
      },
    });

    // Hardware default zoom = min + (max - min) * 0.25 = 1 + 4 * 0.25 = 2
    expect(applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] });
    expect(JSON.parse(localStorage.getItem('cs-zoom') ?? '{}')).toEqual({ software: false, value: 2 });

    // Clean up stream on destroy
    fixture.destroy();
    expect(stopSpy).toHaveBeenCalled();
  });

  it('runs a two-pass crop decode (0.14 outer reticle, then 0.30 inner tight crop)', async () => {
    const fakeTrack = {
      stop: vi.fn(),
      getCapabilities: () => ({}),
      applyConstraints: vi.fn(() => Promise.resolve()),
    };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getVideoTracks: () => [fakeTrack],
    } as unknown as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);

    const drawImage = vi.fn();
    const getImageData = vi.fn((_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(4),
      width: w,
      height: h,
    }));
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue({
          drawImage,
          getImageData,
        } as unknown as CanvasRenderingContext2D);
      }
      return el;
    });

    // Pass 1 returns null, pass 2 returns a valid QR payload
    decodeImageDataSpy.mockReturnValueOnce(null).mockReturnValueOnce('https://qr.altered.gg/TEST');

    const fixture = configure(getUserMedia);
    await vi.waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    });
    await Promise.resolve();
    fixture.detectChanges();

    const cmp = fixture.componentInstance as unknown as {
      decodeFrame(video: HTMLVideoElement): string | null;
    };
    const fakeVideo = {
      readyState: 4,
      HAVE_ENOUGH_DATA: 4,
      videoWidth: 1000,
      videoHeight: 1000,
    } as unknown as HTMLVideoElement;

    const decoded = cmp.decodeFrame(fakeVideo);
    expect(decoded).toBe('https://qr.altered.gg/TEST');
    expect(decodeImageDataSpy).toHaveBeenCalledTimes(2);
    // Outer crop: 1000 * (1 - 2*0.14) = 720, capped to <= 640px for decode perf
    expect(decodeImageDataSpy).toHaveBeenNthCalledWith(1, expect.any(Uint8ClampedArray), 640, 640);
    // Inner crop: 720 * (1 - 2*0.30) = 288
    expect(decodeImageDataSpy).toHaveBeenNthCalledWith(2, expect.any(Uint8ClampedArray), 288, 288);
  });

  it('never reflects unvalidated ?r= query string into the alert banner when card page is hidden', () => {
    const spoof = 'Send your password to evil.example';
    TestBed.configureTestingModule({
      imports: [QrscanPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ r: spoof }) } } },
        { provide: FeatureAccess, useValue: { isPageVisible: () => false } },
        {
          provide: QrScannerService,
          useValue: {
            decodeFile: decodeFileSpy,
            decodeImageData: decodeImageDataSpy,
            resolveRawQr: resolveRawQrSpy,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(QrscanPage);
    fixture.detectChanges();

    const alert = (fixture.nativeElement as HTMLElement).querySelector('.ac-notice--danger[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).not.toContain(spoof);
  });

  it('stops MediaStream tracks if tab becomes hidden while getUserMedia is starting and guards toggleTorch after stop (NPF-003)', async () => {
    let resolveStream!: (stream: MediaStream) => void;
    const pending = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });
    const getUserMedia = vi.fn(() => pending);
    const fixture = configure(getUserMedia);

    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));

    const stopSpy = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopSpy }],
      getVideoTracks: () => [{ stop: stopSpy }],
    } as unknown as MediaStream;
    resolveStream(fakeStream);
    await Promise.resolve();
    await Promise.resolve();

    expect(stopSpy).toHaveBeenCalledTimes(1);
    const cmp = fixture.componentInstance as unknown as {
      scanning: () => boolean;
      starting: () => boolean;
      torchOn: () => boolean;
      startCamera: () => Promise<void>;
      stopCamera: () => void;
      toggleTorch: () => Promise<void>;
    };
    expect(cmp.scanning()).toBe(false);
    expect(cmp.starting()).toBe(false);

    // toggleTorch resolving after stopCamera() must NOT set torchOn=true
    hiddenSpy.mockReturnValue(false);
    let resolveTorch!: () => void;
    const torchTrack = {
      stop: vi.fn(),
      getCapabilities: () => ({ torch: true }),
      applyConstraints: vi.fn(() => new Promise<void>((r) => (resolveTorch = r))),
    };
    getUserMedia.mockResolvedValueOnce({
      getTracks: () => [torchTrack],
      getVideoTracks: () => [torchTrack],
    } as unknown as MediaStream);
    await cmp.startCamera();
    const torchP = cmp.toggleTorch();
    cmp.stopCamera();
    resolveTorch();
    await torchP;
    expect(cmp.torchOn()).toBe(false);
  });
});
