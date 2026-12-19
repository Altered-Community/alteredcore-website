import { HttpClient, HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import { AuthService } from '../auth/auth.service';
import { authExpiryInterceptor } from './auth-expiry.interceptor';

describe('authExpiryInterceptor', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'Alice', email: null, sub: null, isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([authExpiryInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    ctrl.verify();
    resetRuntimeConfigForTests();
  });

  it('marks client unauthenticated on same-origin responses with X-Ac-Auth-State: unauthenticated', async () => {
    expect(auth.isLoggedIn()).toBe(true);
    const p = lastValueFrom(http.get('/api/v1/services/collection/api/collection'));
    ctrl.expectOne('/api/v1/services/collection/api/collection').flush(
      { ok: false },
      { headers: new HttpHeaders({ 'X-Ac-Auth-State': 'unauthenticated' }) },
    );
    await p;
    ctrl.expectOne('/api/v1/site/bootstrap').flush({ user: null });
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('marks client unauthenticated on 401 errors carrying X-Ac-Auth-State: unauthenticated', async () => {
    const p = lastValueFrom(http.post('/api/v1/site/feedback', {})).catch(() => 'failed');
    ctrl.expectOne('/api/v1/site/feedback').flush(
      { error: 'Auth required' },
      { status: 401, statusText: 'Unauthorized', headers: new HttpHeaders({ 'X-Ac-Auth-State': 'unauthenticated' }) },
    );
    expect(await p).toBe('failed');
    ctrl.expectOne('/api/v1/site/bootstrap').flush({ user: null });
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('ignores cross-origin responses', async () => {
    const p = lastValueFrom(http.get('https://cards.alteredcore.org/api/cards'));
    ctrl.expectOne('https://cards.alteredcore.org/api/cards').flush(
      {},
      { headers: new HttpHeaders({ 'X-Ac-Auth-State': 'unauthenticated' }) },
    );
    await p;
    expect(auth.isLoggedIn()).toBe(true);

    const pBackslash = lastValueFrom(http.get('/\\evil.com/api'));
    ctrl.expectOne('/\\evil.com/api').flush({}, { headers: new HttpHeaders({ 'X-Ac-Auth-State': 'unauthenticated' }) });
    await pBackslash;
    expect(auth.isLoggedIn()).toBe(true);
  });
});
