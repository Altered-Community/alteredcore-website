import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { AccountPage } from './account.page';

interface RawAccountResponse {
  username: string;
  emailMasked: string;
  emailFull?: string;
  accountType: 'keycloak' | 'local_admin' | 'local_user';
  hasKcSub: boolean;
  kcSub: string | null;
  kcAccountUrl: string | null;
  memberSince: string;
  langPref: string;
  newsletter: {
    enabled: boolean;
    unavailable: boolean;
    blocklisted: boolean;
    subscribed: boolean;
    emailMasked: string;
    emailFull?: string;
  };
}

function makeAccountPayload(overrides: Partial<RawAccountResponse> = {}): RawAccountResponse {
  return {
    username: 'Camille',
    emailMasked: 'c•••@gmail.com',
    emailFull: 'camille.durand@gmail.com',
    accountType: 'keycloak',
    hasKcSub: true,
    kcSub: null,
    kcAccountUrl: null,
    memberSince: '01/01/2025',
    langPref: 'fr',
    newsletter: {
      enabled: true,
      unavailable: false,
      blocklisted: false,
      subscribed: true,
      emailMasked: 'c•••@gmail.com',
      emailFull: 'camille.durand@gmail.com',
      ...overrides.newsletter,
    },
    ...overrides,
  };
}

describe('AccountPage masked email tooltips', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
  });

  async function mountAccount(payload: RawAccountResponse, bootstrapEmail: string | null) {
    setRuntimeConfigForTests({
      user: { id: 42, username: payload.username, email: bootstrapEmail, sub: 'sub-42', isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AccountPage);
    fixture.detectChanges();

    const req = http.expectOne('/api/v1/site/account');
    req.flush(payload);
    await fixture.whenStable();
    fixture.detectChanges();
    http.verify();
    return fixture;
  }

  it('renders plain masked profile and newsletter emails with unique aria-describedby tooltip ids', async () => {
    const fixture = await mountAccount(
      makeAccountPayload({
        emailMasked: 'c•••@gmail.com',
        emailFull: 'camille.durand@gmail.com',
        newsletter: {
          enabled: true,
          unavailable: false,
          blocklisted: false,
          subscribed: true,
          emailMasked: 'n•••@example.org',
          emailFull: 'newsletter@example.org',
        },
      }),
      'session@fallback.test',
    );
    const el = fixture.nativeElement as HTMLElement;
    const hosts = Array.from(el.querySelectorAll<HTMLElement>('.ac-masked.ac-tooltip-host'));
    expect(hosts.length).toBe(2);

    const [profileHost, nlHost] = hosts;
    expect(profileHost.getAttribute('tabindex')).toBe('0');
    expect(nlHost.getAttribute('tabindex')).toBe('0');

    const profileTipId = profileHost.getAttribute('aria-describedby');
    const nlTipId = nlHost.getAttribute('aria-describedby');
    expect(profileTipId).toBeTruthy();
    expect(nlTipId).toBeTruthy();
    expect(profileTipId).not.toBe(nlTipId);

    const profileTip = profileHost.querySelector<HTMLElement>('.ac-tooltip.ac-tooltip--start.ac-tooltip--below[role="tooltip"]');
    const nlTip = nlHost.querySelector<HTMLElement>('.ac-tooltip.ac-tooltip--start.ac-tooltip--below[role="tooltip"]');
    expect(profileTip?.id).toBe(profileTipId);
    expect(nlTip?.id).toBe(nlTipId);
    expect(profileTip?.textContent?.trim()).toBe('camille.durand@gmail.com');
    expect(nlTip?.textContent?.trim()).toBe('newsletter@example.org');

    // Direct masked text (excluding tooltip span) must be plain text, never raw HTML
    const profileMaskedText = Array.from(profileHost.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? '')
      .join('')
      .trim();
    const nlMaskedText = Array.from(nlHost.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? '')
      .join('')
      .trim();
    expect(profileMaskedText).toBe('c•••@gmail.com');
    expect(nlMaskedText).toBe('n•••@example.org');
  });

  it('shows DB-fallback full email tooltips even when bootstrap session user.email is null', async () => {
    const fixture = await mountAccount(
      makeAccountPayload({
        emailMasked: 'd•••@local.test',
        emailFull: 'dbuser@local.test',
        newsletter: {
          enabled: true,
          unavailable: false,
          blocklisted: false,
          subscribed: true,
          emailMasked: 'd•••@local.test',
          emailFull: '',
        },
      }),
      null,
    );
    const el = fixture.nativeElement as HTMLElement;
    const hosts = Array.from(el.querySelectorAll<HTMLElement>('.ac-masked.ac-tooltip-host'));
    expect(hosts.length).toBe(2);

    const profileTip = hosts[0].querySelector<HTMLElement>('[role="tooltip"]');
    const nlTip = hosts[1].querySelector<HTMLElement>('[role="tooltip"]');
    expect(profileTip?.textContent?.trim()).toBe('dbuser@local.test');
    expect(nlTip?.textContent?.trim()).toBe('dbuser@local.test');
    expect(hosts[0].getAttribute('aria-describedby')).toBe(profileTip?.id);
    expect(hosts[1].getAttribute('aria-describedby')).toBe(nlTip?.id);
  });

  it('falls back to bootstrap user.email when emailFull is omitted, and omits aria-describedby when no full email exists', async () => {
    const fixture = await mountAccount(
      makeAccountPayload({
        emailMasked: 's•••@kc.test',
        emailFull: undefined,
        newsletter: {
          enabled: true,
          unavailable: false,
          blocklisted: false,
          subscribed: true,
          emailMasked: 's•••@kc.test',
          emailFull: undefined,
        },
      }),
      'session@kc.test',
    );
    const el = fixture.nativeElement as HTMLElement;
    const hosts = Array.from(el.querySelectorAll<HTMLElement>('.ac-masked.ac-tooltip-host'));
    expect(hosts[0].querySelector('[role="tooltip"]')?.textContent?.trim()).toBe('session@kc.test');
    expect(hosts[1].querySelector('[role="tooltip"]')?.textContent?.trim()).toBe('session@kc.test');

    TestBed.resetTestingModule();
    const fixtureNoFull = await mountAccount(
      makeAccountPayload({
        emailMasked: 'm•••@hidden.test',
        emailFull: '',
        newsletter: {
          enabled: true,
          unavailable: false,
          blocklisted: false,
          subscribed: true,
          emailMasked: 'm•••@hidden.test',
          emailFull: '',
        },
      }),
      null,
    );
    const el2 = fixtureNoFull.nativeElement as HTMLElement;
    const hosts2 = Array.from(el2.querySelectorAll<HTMLElement>('.ac-masked.ac-tooltip-host'));
    expect(hosts2.length).toBe(2);
    expect(hosts2[0].getAttribute('aria-describedby')).toBeNull();
    expect(hosts2[0].querySelector('[role="tooltip"]')).toBeNull();
    expect(hosts2[1].getAttribute('aria-describedby')).toBeNull();
    expect(hosts2[1].querySelector('[role="tooltip"]')).toBeNull();
  });

  it('renders role="alert" danger notice and Retry button when loading account fails', async () => {
    setRuntimeConfigForTests({
      user: { id: 42, username: 'Camille', email: null, sub: null, isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AccountPage);
    fixture.detectChanges();

    http.expectOne('/api/v1/site/account').flush('err', { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
    const retryBtn = el.querySelector<HTMLButtonElement>('button[acbutton]');
    expect(retryBtn).not.toBeNull();
    retryBtn!.click();
    http.expectOne('/api/v1/site/account').flush(makeAccountPayload());
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.account-dl')).not.toBeNull();
    http.verify();
  });

  it('hides delete-account section for local_admin accounts and handles newsletter pending state (NCP-010)', async () => {
    const adminFixture = await mountAccount(
      makeAccountPayload({
        accountType: 'local_admin',
        hasKcSub: false,
        newsletter: {
          enabled: true,
          unavailable: false,
          blocklisted: false,
          subscribed: false,
          emailMasked: 'a•••@local.test',
          emailFull: 'admin@local.test',
        },
      }),
      null,
    );
    const adminEl = adminFixture.nativeElement as HTMLElement;
    expect(adminEl.textContent).not.toContain('Supprimer mon compte');

    TestBed.resetTestingModule();
    setRuntimeConfigForTests({
      user: { id: 42, username: 'Camille', email: 'c@example.com', sub: 'sub-42', isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AccountPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/site/account').flush(
      makeAccountPayload({
        accountType: 'local_user',
        hasKcSub: false,
        newsletter: {
          enabled: true,
          unavailable: false,
          blocklisted: false,
          subscribed: false,
          emailMasked: 'c•••@example.com',
          emailFull: 'c@example.com',
        },
      }),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Supprimer mon compte');
    const subBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      (b.textContent ?? '').includes("M'inscrire"),
    );
    expect(subBtn).toBeTruthy();
    subBtn!.click();
    const postReq = http.expectOne('/api/v1/site/account');
    postReq.flush({ ok: true, subscribed: false, status: 'pending' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('en attente de confirmation');
    http.verify();
  });
});
