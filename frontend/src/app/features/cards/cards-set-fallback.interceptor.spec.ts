import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { cardsSetFallbackInterceptor } from './cards-set-fallback.interceptor';

describe('cardsSetFallbackInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([cardsSetFallbackInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    controller.verify();
  });

  it('populates missing set.reference from reference and cardReference without mutating frozen inputs', () => {
    const rawItem1 = Object.freeze({ reference: 'ALT_CORE_B_AX_01_C' });
    const rawItem2 = Object.freeze({ cardReference: 'ALT_EOLE_B_LY_12_R1', set: Object.freeze({}) });
    const rawItem3 = Object.freeze({ reference: 'ALT_ALIZE_B_BR_03_C', set: Object.freeze({ reference: 'ALIZE' }) });
    const rawBody = Object.freeze({ member: Object.freeze([rawItem1, rawItem2, rawItem3]) });

    let result: { member: { set?: { reference?: string } }[] } | undefined;
    http.get<{ member: { set?: { reference?: string } }[] }>('/api/cards?page=1').subscribe((r) => (result = r));
    controller.expectOne('/api/cards?page=1').flush(rawBody);

    expect(result?.member[0].set?.reference).toBe('CORE');
    expect(result?.member[1].set?.reference).toBe('EOLE');
    expect(result?.member[2]).toBe(rawItem3);
    expect((rawItem1 as { set?: unknown }).set).toBeUndefined();
  });

  it('populates missing set.reference for community FAN_ references too', () => {
    let result: { member: { set?: { reference?: string } }[] } | undefined;
    http.get<{ member: { set?: { reference?: string } }[] }>('/api/cards?page=1').subscribe((r) => (result = r));
    controller.expectOne('/api/cards?page=1').flush({
      member: [{ reference: 'FAN_VMMIX_B_AX_01_C' }, { cardReference: 'FAN_RUA1_B_LY_01_C', set: {} }],
    });
    expect(result?.member[0].set?.reference).toBe('VMMIX');
    expect(result?.member[1].set?.reference).toBe('RUA1');
  });

  it('ignores non-cards URLs and returns unchanged body reference when all sets are present', () => {
    const existing = { reference: 'ALT_CORE_B_AX_01_C', set: { reference: 'CORE' } };
    let cardsResult: unknown;
    http.get('/api/cards/single').subscribe((r) => (cardsResult = r));
    controller.expectOne('/api/cards/single').flush(existing);
    expect(cardsResult).toBe(existing);

    const other = { reference: 'ALT_CORE_B_AX_01_C' };
    let otherResult: unknown;
    http.get('/api/decks').subscribe((r) => (otherResult = r));
    controller.expectOne('/api/decks').flush(other);
    expect(otherResult).toBe(other);
  });

  it('normalizes scalar string set (e.g. ownership-search DTO) to { reference } without spreading characters', () => {
    let result: { member: { set?: Record<string, unknown> }[] } | undefined;
    http.get<{ member: { set?: Record<string, unknown> }[] }>('/api/cards/ownership-search').subscribe((r) => (result = r));
    controller.expectOne('/api/cards/ownership-search').flush({
      member: [{ reference: 'ALT_CORE_B_AX_01_C', set: 'CORE' }],
    });
    expect(result?.member[0].set).toEqual({ reference: 'CORE' });
    expect(Object.keys(result?.member[0].set ?? {})).toEqual(['reference']);
  });
});
