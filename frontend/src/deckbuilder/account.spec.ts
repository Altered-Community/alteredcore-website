import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { DEFAULT_HOST_CONFIG, setHostConfig } from '../app/core/host/host-config';
import { PageAccountSession, decksTokenInterceptor } from './account';

const DECKS = 'https://decks.test';

describe('the account of the page', () => {
  const account = { user: { username: 'alice' }, token: vi.fn(), refresh: vi.fn(), login: vi.fn() };
  let http: HttpClient;
  let server: HttpTestingController;

  beforeEach(() => {
    vi.resetAllMocks();
    account.token.mockResolvedValue('t1');
    setHostConfig({ ...DEFAULT_HOST_CONFIG, services: { ...DEFAULT_HOST_CONFIG.services, decks: DECKS } });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([decksTokenInterceptor(account)])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    server = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    server.verify();
    setHostConfig(DEFAULT_HOST_CONFIG);
  });

  /** The request that goes out once the account has answered. */
  async function sent(url: string) {
    await new Promise((resolve) => setTimeout(resolve));
    return server.expectOne(url);
  }
  const refuse = { status: 401, statusText: 'Unauthorized' };

  it('is the session of the deck builder', () => {
    const session = new PageAccountSession(account);
    expect([session.isLoggedIn(), session.username()]).toEqual([true, 'alice']);
    session.user.set(null);
    expect([session.isLoggedIn(), session.username()]).toEqual([false, null]);
    session.login();
    expect(account.login).toHaveBeenCalledTimes(1);
  });

  it('signs the calls to the decks API, and no other', async () => {
    const answer = firstValueFrom(http.get(`${DECKS}/api/decks`));
    const request = await sent(`${DECKS}/api/decks`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer t1');
    request.flush([]);
    await answer;

    for (const url of ['https://decks.test.evil.test/api/decks', 'https://uniques.test/api']) {
      const other = firstValueFrom(http.get(url));
      const plain = await sent(url);
      expect(plain.request.headers.has('Authorization')).toBe(false);
      plain.flush([]);
      await other;
    }
    expect(account.token).toHaveBeenCalledTimes(1);
  });

  it('sends a refused call again with a renewed token, once', async () => {
    account.refresh.mockResolvedValue('t2');
    const answer = firstValueFrom(http.post(`${DECKS}/api/decks`, {}));
    (await sent(`${DECKS}/api/decks`)).flush(null, refuse);
    const again = await sent(`${DECKS}/api/decks`);
    expect(again.request.headers.get('Authorization')).toBe('Bearer t2');
    again.flush(null, refuse);
    await expect(answer).rejects.toMatchObject({ status: 401 });
    expect(account.refresh).toHaveBeenCalledTimes(1);
  });

  it('once the session is over, reads without a token and refuses to write', async () => {
    account.refresh.mockRejectedValue(new Error('network'));
    const read = firstValueFrom(http.get(`${DECKS}/api/decks/1`));
    (await sent(`${DECKS}/api/decks/1`)).flush(null, refuse);
    const anonymous = await sent(`${DECKS}/api/decks/1`);
    expect(anonymous.request.headers.has('Authorization')).toBe(false);
    anonymous.flush({ id: '1' });
    await expect(read).resolves.toEqual({ id: '1' });

    const write = firstValueFrom(http.patch(`${DECKS}/api/decks/1`, {}));
    (await sent(`${DECKS}/api/decks/1`)).flush(null, refuse);
    await expect(write).rejects.toMatchObject({ status: 401 });
  });

  it('does not renew the token on another error', async () => {
    const answer = firstValueFrom(http.get(`${DECKS}/api/decks`));
    (await sent(`${DECKS}/api/decks`)).flush(null, { status: 500, statusText: 'Error' });
    await expect(answer).rejects.toMatchObject({ status: 500 });
    expect(account.refresh).not.toHaveBeenCalled();
  });
});
