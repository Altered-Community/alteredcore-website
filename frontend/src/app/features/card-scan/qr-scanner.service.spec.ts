import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../core/bootstrap/site-bootstrap.service';
import { MAX_QR_QUERY_LENGTH, QR_RESOLVE_TIMEOUT_MS, QrScannerService } from './qr-scanner.service';

describe('QrScannerService.resolveRawQr', () => {
  let service: QrScannerService;
  let http: HttpTestingController;

  beforeEach(() => {
    setRuntimeConfigForTests({ flags: { cardScanApiUrl: 'https://qr.altered.re/api.php' } });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(QrScannerService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('short-circuits canonical ALT_* references without hitting the external QR resolver', async () => {
    const res = await service.resolveRawQr('https://www.altered.gg/en-us/cards/alt_core_b_ax_01_c');
    expect(res).toEqual({ ref: 'ALT_CORE_B_AX_01_C', reason: null });
    http.expectNone(() => true);
  });

  it('blocks private QR schemes (WIFI/otpauth/mailto) from being sent to the external resolver', async () => {
    expect(await service.resolveRawQr('WIFI:S:Home;T:WPA;P:secret;;')).toEqual({ ref: null, reason: 'qr' });
    expect(await service.resolveRawQr('otpauth://totp/Example:alice?secret=JBSWY3DPEHPK3PXP')).toEqual({
      ref: null,
      reason: 'qr',
    });
    http.expectNone(() => true);
  });

  it('validates and normalizes ref returned by the external resolver', async () => {
    const validPromise = service.resolveRawQr('https://qr.altered.gg/abc123');
    http
      .expectOne((r) => r.url === 'https://qr.altered.re/api.php' && r.params.get('q') === 'https://qr.altered.gg/abc123')
      .flush({ ref: 'alt_alize_b_mu_03_r1' });
    expect(await validPromise).toEqual({ ref: 'ALT_ALIZE_B_MU_03_R1', reason: null });

    const invalidPromise = service.resolveRawQr('https://qr.altered.gg/bad');
    http
      .expectOne((r) => r.url === 'https://qr.altered.re/api.php' && r.params.get('q') === 'https://qr.altered.gg/bad')
      .flush({ ref: 'not-a-valid-ref' });
    expect(await invalidPromise).toEqual({ ref: null, reason: 'qr' });
  });

  it('rejects oversized QR payloads exceeding MAX_QR_QUERY_LENGTH without calling external resolver (NPF-001)', async () => {
    const oversized = `https://qr.altered.gg/${'a'.repeat(MAX_QR_QUERY_LENGTH)}`;
    expect(await service.resolveRawQr(oversized)).toEqual({ ref: null, reason: 'qr' });
    http.expectNone(() => true);
  });

  it('returns reason=resolve when the external QR resolver times out (NPF-001)', async () => {
    vi.useFakeTimers();
    try {
      const pending = service.resolveRawQr('https://qr.altered.gg/slow');
      const req = http.expectOne((r) => r.url === 'https://qr.altered.re/api.php');
      vi.advanceTimersByTime(QR_RESOLVE_TIMEOUT_MS + 50);
      expect(await pending).toEqual({ ref: null, reason: 'resolve' });
      expect(req.cancelled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
