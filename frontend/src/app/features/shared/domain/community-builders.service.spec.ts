import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { DEFAULT_HOST_CONFIG, setHostConfig } from '../../../core/host/host-config';
import { CommunityBuildersService } from './community-builders.service';

describe('CommunityBuildersService', () => {
  let http: HttpTestingController;
  let service: CommunityBuildersService;

  beforeEach(() => {
    setRuntimeConfigForTests({ baseUrl: '/sub' });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(CommunityBuildersService);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('fetches community builders with the current UI locale', async () => {
    const promise = lastValueFrom(service.list());
    const req = http.expectOne((r) => r.url === '/sub/api/rebuilder/community-builders' && r.params.has('locale'));
    expect(req.request.method).toBe('GET');
    req.flush([{ title: 'Builder A', description: 'Desc', image: null, url: 'https://example.test' }]);
    await expect(promise).resolves.toEqual([{ title: 'Builder A', description: 'Desc', image: null, url: 'https://example.test' }]);
  });

  it('asks nothing without the site', async () => {
    setHostConfig({ ...DEFAULT_HOST_CONFIG, features: { ...DEFAULT_HOST_CONFIG.features, siteApi: false } });
    await expect(lastValueFrom(service.list())).resolves.toEqual([]);
  });

  it('returns an empty array on non-array responses and HTTP errors', async () => {
    const badShape = lastValueFrom(service.list());
    http.expectOne((r) => r.url === '/sub/api/rebuilder/community-builders').flush({ bad: true });
    await expect(badShape).resolves.toEqual([]);

    const errored = lastValueFrom(service.list());
    http.expectOne((r) => r.url === '/sub/api/rebuilder/community-builders').flush('fail', { status: 500, statusText: 'Error' });
    await expect(errored).resolves.toEqual([]);
  });
});
