import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests, SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { AcSiteShell } from './site-shell';

@Component({ selector: 'app-dummy-route', template: '<p class="dummy-route">ok</p>' })
class DummyRoute {}

describe('AcSiteShell maintenance mode', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    window.history.replaceState({}, '', '/');
  });

  async function mountAt(
    url: string,
    maintenanceEnabled: boolean,
    isAdmin = false,
    disabledFeatures: string[] = [],
  ) {
    setRuntimeConfigForTests({
      user: isAdmin ? { id: 1, username: 'Admin', email: null, sub: null, isAdmin: true } : null,
      flags: { maintenanceEnabled, disabledFeatures },
    });
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: '', component: DummyRoute },
          { path: 'pages/login', component: DummyRoute },
          { path: 'admin', component: DummyRoute },
          { path: 'admin/news', component: DummyRoute },
        ]),
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(AcSiteShell);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('renders MaintenancePage and hides FAB/overlays when maintenanceEnabled for non-admins', async () => {
    const fixture = await mountAt('/', true, false);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-maintenance-page')).not.toBeNull();
    expect(el.querySelector('app-card-scan-fab')).toBeNull();
  });

  it('allows /pages/login even during maintenance so admins can authenticate', async () => {
    const fixture = await mountAt('/pages/login', true, false);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-maintenance-page')).toBeNull();
    expect(el.querySelector('.dummy-route')).not.toBeNull();
  });

  it('bypasses MaintenancePage for admin users', async () => {
    const fixture = await mountAt('/', true, true);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-maintenance-page')).toBeNull();
    expect(el.querySelector('.dummy-route')).not.toBeNull();
  });

  it('omits card-scan FAB when that feature is deactivated', async () => {
    const fixture = await mountAt('/', false, true, ['card-scan']);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-card-scan-fab')).toBeNull();
  });

  it('bypasses MaintenancePage when flags.isAdmin is true even with user null (Super Admin)', async () => {
    setRuntimeConfigForTests({
      user: null,
      flags: { maintenanceEnabled: true, isAdmin: true },
    });
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '', component: DummyRoute }]),
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    const fixture = TestBed.createComponent(AcSiteShell);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-maintenance-page')).toBeNull();
    expect(el.querySelector('.dummy-route')).not.toBeNull();
  });

  it('renders skip-to-content link and warning/info flash variants', async () => {
    setRuntimeConfigForTests({
      flash: { type: 'warning', msg: 'Maintenance prévue' },
    });
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '', component: DummyRoute }]),
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    const fixture = TestBed.createComponent(AcSiteShell);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('a.ac-skip-link')?.getAttribute('href')).toBe('#main-content');
    expect(el.querySelector('main#main-content')).not.toBeNull();
    const notice = el.querySelector('.ac-notice');
    expect(notice?.classList.contains('ac-notice--warning')).toBe(true);
    expect(notice?.getAttribute('role')).toBe('alert');
  });

  it('hides public header, footer, FAB, and maintenance overlay on /admin routes', async () => {
    const fixture = await mountAt('/admin/news', true, true);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-site-header')).toBeNull();
    expect(el.querySelector('ac-site-footer')).toBeNull();
    expect(el.querySelector('app-maintenance-page')).toBeNull();
    expect(el.querySelector('app-card-scan-fab')).toBeNull();
    expect(el.querySelector('.dummy-route')).not.toBeNull();
  });

  it('redirects to login on auth expiry while on an /admin route', async () => {
    const fixture = await mountAt('/admin/news', false, true);
    const router = TestBed.inject(Router);
    const bootstrap = TestBed.inject(SiteBootstrapService);

    bootstrap.setAuthState(null);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(router.url).toBe('/pages/login?redirect=%2Fadmin%2Fnews');
  });
});

describe('AcSiteShell footer', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    window.history.replaceState({}, '', '/');
  });

  function setUp(maintenanceEnabled = false) {
    setRuntimeConfigForTests({ user: null, flags: { maintenanceEnabled } });
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '', component: DummyRoute }])],
    });
  }

  it('waits for the first page so it never sits on screen above an empty main', async () => {
    setUp();
    const fixture = TestBed.createComponent(AcSiteShell);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-site-footer')).toBeNull();

    await TestBed.inject(Router).navigateByUrl('/');
    fixture.detectChanges();
    expect(el.querySelector('.dummy-route')).not.toBeNull();
    expect(el.querySelector('ac-site-footer')).not.toBeNull();
  });

  it('shows at once under the maintenance page, which needs no route', () => {
    setUp(true);
    const fixture = TestBed.createComponent(AcSiteShell);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('ac-site-footer')).not.toBeNull();
  });
});
