import { DOCUMENT } from '@angular/common';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import { siteCsrfInterceptor } from './site-csrf.interceptor';

describe('siteCsrfInterceptor', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;

  beforeEach(() => {
    setRuntimeConfigForTests({ baseUrl: '/sub', csrf: 'csrf-secret' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([siteCsrfInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    ctrl.verify();
    resetRuntimeConfigForTests();
  });

  it('adds X-CSRF-Token and Accept on same-site write requests', async () => {
    const p = lastValueFrom(http.post('/sub/api/v1/services/collection/api/collection', { quantity: 1 }));
    const req = ctrl.expectOne('/sub/api/v1/services/collection/api/collection');
    expect(req.request.headers.get('X-CSRF-Token')).toBe('csrf-secret');
    expect(req.request.headers.get('Accept')).toBe('application/json');
    req.flush({ ok: true });
    await p;
  });

  it('adds Accept without X-CSRF-Token on same-site GET requests', async () => {
    const p = lastValueFrom(http.get('/sub/api/v1/site/home'));
    const req = ctrl.expectOne('/sub/api/v1/site/home');
    expect(req.request.headers.has('X-CSRF-Token')).toBe(false);
    expect(req.request.headers.get('Accept')).toBe('application/json');
    req.flush({});
    await p;
  });

  it('never leaks X-CSRF-Token to external upstream services', async () => {
    const p = lastValueFrom(http.post('https://search.altered.re/api/v2/search', {}));
    const req = ctrl.expectOne('https://search.altered.re/api/v2/search');
    expect(req.request.headers.has('X-CSRF-Token')).toBe(false);
    req.flush({});
    await p;
  });

  it('rejects /\\ and // URLs and supports same-origin absolute baseUrl (NCS-006)', async () => {
    for (const url of ['/\\evil.com/sub/api', '//evil.com/sub/api', '/sub/../other/api']) {
      const p = lastValueFrom(http.post(url, {}));
      const req = ctrl.expectOne(url);
      expect(req.request.headers.has('X-CSRF-Token')).toBe(false);
      req.flush({});
      await p;
    }

    TestBed.resetTestingModule();
    setRuntimeConfigForTests({ baseUrl: 'https://ac.test/sub/', csrf: 'csrf-abs' });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([siteCsrfInterceptor])),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: { getElementById: () => null, defaultView: { location: { origin: 'https://ac.test' } } } },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);

    const pOk = lastValueFrom(http.post('https://ac.test/sub/api/item', {}));
    const reqOk = ctrl.expectOne('https://ac.test/sub/api/item');
    expect(reqOk.request.headers.get('X-CSRF-Token')).toBe('csrf-abs');
    reqOk.flush({});
    await pOk;

    const pOut = lastValueFrom(http.post('https://ac.test/other/api/item', {}));
    const reqOut = ctrl.expectOne('https://ac.test/other/api/item');
    expect(reqOut.request.headers.has('X-CSRF-Token')).toBe(false);
    reqOut.flush({});
    await pOut;
  });
});
