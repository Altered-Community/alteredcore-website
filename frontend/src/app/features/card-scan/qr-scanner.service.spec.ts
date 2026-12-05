import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../core/bootstrap/site-bootstrap.service';
import { QrScannerService } from './qr-scanner.service';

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
});
