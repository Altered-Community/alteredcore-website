import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import type { SiteFeedbackStatusPayload } from '../../../core/site-api/site-api.service';
import { FeedbackPage } from './feedback.page';

describe('FeedbackPage', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
  });

  async function mountFeedback(
    statusPayload: SiteFeedbackStatusPayload,
    username: string | null = 'Alice',
  ) {
    setRuntimeConfigForTests({
      user: username !== null ? { id: 7, username, email: 'alice@example.com', sub: 'sub-7', isAdmin: false } : null,
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(FeedbackPage);
    fixture.detectChanges();

    const req = http.expectOne('/api/v1/site/feedback');
    expect(req.request.method).toBe('GET');
    req.flush(statusPayload);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http };
  }

  it('renders both Browse existing issues and My issues links when githubRepo and username are available', async () => {
    const { fixture, http } = await mountFeedback(
      { isRateLimited: false, waitSecondsLeft: 0, githubRepo: 'Altered-Community/alteredcore-website' },
      'Alice Smith',
    );
    const el = fixture.nativeElement as HTMLElement;
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.feedback-check-row a[href]'));
    expect(links.length).toBe(2);
    expect(links[0].getAttribute('href')).toBe('https://github.com/Altered-Community/alteredcore-website/issues');
    expect(links[0].getAttribute('target')).toBe('_blank');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[1].getAttribute('href')).toBe(
      'https://github.com/Altered-Community/alteredcore-website/issues?q=is%3Aissue%20Alice%20Smith',
    );
    expect(links[1].getAttribute('target')).toBe('_blank');
    expect(links[1].getAttribute('rel')).toBe('noopener noreferrer');
    http.verify();
  });

  it('omits the My issues button when username is unavailable', async () => {
    const { fixture, http } = await mountFeedback(
      { isRateLimited: false, waitSecondsLeft: 0, githubRepo: 'Altered-Community/alteredcore-website' },
      '',
    );
    const el = fixture.nativeElement as HTMLElement;
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.feedback-check-row a[href]'));
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('https://github.com/Altered-Community/alteredcore-website/issues');
    http.verify();
  });

  it('enforces maxlength=5000 on description textarea and maxlength=500 on related link input', async () => {
    const { fixture, http } = await mountFeedback(
      { isRateLimited: false, waitSecondsLeft: 0, githubRepo: 'org/repo' },
      'Alice',
    );
    const el = fixture.nativeElement as HTMLElement;
    const desc = el.querySelector<HTMLTextAreaElement>('#fb-desc');
    const link = el.querySelector<HTMLInputElement>('#fb-link');
    const title = el.querySelector<HTMLInputElement>('#fb-title');
    expect(title?.getAttribute('maxlength')).toBe('100');
    expect(desc?.getAttribute('maxlength')).toBe('5000');
    expect(link?.getAttribute('maxlength')).toBe('500');
    http.verify();
  });

  it('keeps the confirmation card with GitHub issue link and hides the new-request button when rate-limited after submit', async () => {
    const { fixture, http } = await mountFeedback(
      { isRateLimited: false, waitSecondsLeft: 0, githubRepo: 'org/repo' },
      'Alice',
    );
    const el = fixture.nativeElement as HTMLElement;

    const titleEl = el.querySelector<HTMLInputElement>('#fb-title')!;
    titleEl.value = 'Deck export bug';
    titleEl.dispatchEvent(new Event('input'));

    const descEl = el.querySelector<HTMLTextAreaElement>('#fb-desc')!;
    descEl.value = 'Exporting a deck with unique cards fails on mobile browsers.';
    descEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = el.querySelector<HTMLFormElement>('form')!;
    form.dispatchEvent(new Event('submit'));

    const postReq = http.expectOne('/api/v1/site/feedback');
    expect(postReq.request.method).toBe('POST');
    postReq.flush({ ok: true, issueUrl: 'https://github.com/org/repo/issues/99', waitSecondsLeft: 600 });
    await fixture.whenStable();
    fixture.detectChanges();

    const successCard = el.querySelector('.feedback-success');
    expect(successCard).not.toBeNull();
    const issueLink = successCard?.querySelector<HTMLAnchorElement>('a[href="https://github.com/org/repo/issues/99"]');
    expect(issueLink).not.toBeNull();
    // Must NOT render the dead-end "submit another" button while rate-limited
    expect(successCard?.querySelector('button')).toBeNull();
    expect(el.querySelector('.ac-notice--warning')).toBeNull();
    http.verify();
  });

  it('allows starting a new request when post-submit response is not rate-limited', async () => {
    const { fixture, http } = await mountFeedback(
      { isRateLimited: false, waitSecondsLeft: 0, githubRepo: 'org/repo' },
      'Alice',
    );
    const el = fixture.nativeElement as HTMLElement;

    const titleEl = el.querySelector<HTMLInputElement>('#fb-title')!;
    titleEl.value = 'Deck export bug';
    titleEl.dispatchEvent(new Event('input'));

    const descEl = el.querySelector<HTMLTextAreaElement>('#fb-desc')!;
    descEl.value = 'Exporting a deck with unique cards fails on mobile browsers.';
    descEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    const postReq = http.expectOne('/api/v1/site/feedback');
    postReq.flush({ ok: true, issueUrl: 'https://github.com/org/repo/issues/100', waitSecondsLeft: 0 });
    await fixture.whenStable();
    fixture.detectChanges();

    const newBtn = el.querySelector<HTMLButtonElement>('.feedback-success button');
    expect(newBtn).not.toBeNull();
    newBtn!.click();
    fixture.detectChanges();

    expect(el.querySelector('.feedback-success')).toBeNull();
    expect(el.querySelector('form')).not.toBeNull();
    http.verify();
  });

  it('shows rate-limit warning, disables submit, and preserves user draft on HTTP 429 (NCP-005)', async () => {
    const { fixture, http } = await mountFeedback(
      { isRateLimited: false, waitSecondsLeft: 0, githubRepo: 'org/repo' },
      'Alice',
    );
    const el = fixture.nativeElement as HTMLElement;
    const titleEl = el.querySelector<HTMLInputElement>('#fb-title')!;
    titleEl.value = 'Rate limited bug';
    titleEl.dispatchEvent(new Event('input'));
    const descEl = el.querySelector<HTMLTextAreaElement>('#fb-desc')!;
    descEl.value = 'This description is comfortably longer than twenty characters.';
    descEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    const postReq = http.expectOne('/api/v1/site/feedback');
    expect(postReq.request.body._hp).toBe('');
    postReq.flush(
      { ok: false, error: 'Too many requests', waitSecondsLeft: 180 },
      { status: 429, statusText: 'Too Many Requests' },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('.ac-notice--warning')?.textContent).toContain('3');
    // User draft stays visible and copyable while submit button is disabled
    expect(el.querySelector<HTMLInputElement>('#fb-title')?.value).toBe('Rate limited bug');
    expect(el.querySelector<HTMLTextAreaElement>('#fb-desc')?.value).toBe(
      'This description is comfortably longer than twenty characters.',
    );
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    http.verify();
  });

  it('hides the form when initially rate-limited with no draft', async () => {
    const { fixture, http } = await mountFeedback(
      { isRateLimited: true, waitSecondsLeft: 120, githubRepo: 'org/repo' },
      'Alice',
    );
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('.ac-notice--warning')?.textContent).toContain('2');
    http.verify();
  });

  it('renders dynamic services from GET status and sends _hp honeypot in POST body (NCP-004, NCP-005)', async () => {
    const { fixture, http } = await mountFeedback(
      {
        isRateLimited: false,
        waitSecondsLeft: 0,
        githubRepo: 'org/repo',
        services: ['general', 'deckbuilder', 'custom-svc'],
      } as SiteFeedbackStatusPayload,
      'Alice',
    );
    const el = fixture.nativeElement as HTMLElement;
    const triggers = Array.from(el.querySelectorAll<HTMLButtonElement>('ac-select .ac-listbox__trigger'));
    expect(triggers.length).toBe(2);
    triggers[1].click();
    fixture.detectChanges();
    const options = Array.from(document.querySelectorAll<HTMLElement>('.ac-listbox__option'));
    expect(options.map((o) => o.textContent?.trim())).toEqual(['Général', 'Deckbuilder', 'custom-svc']);
    options[2].click();
    fixture.detectChanges();

    const hpEl = el.querySelector<HTMLInputElement>('input[name="ac_hp_field"]')!;
    hpEl.value = 'bot-trap';
    hpEl.dispatchEvent(new Event('input'));
    const titleEl = el.querySelector<HTMLInputElement>('#fb-title')!;
    titleEl.value = 'Valid bug title';
    titleEl.dispatchEvent(new Event('input'));
    const descEl = el.querySelector<HTMLTextAreaElement>('#fb-desc')!;
    descEl.value = 'This description is comfortably longer than twenty characters.';
    descEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    const postReq = http.expectOne('/api/v1/site/feedback');
    expect(postReq.request.body.service).toBe('custom-svc');
    expect(postReq.request.body._hp).toBe('bot-trap');
    postReq.flush({ ok: true, issueUrl: '', waitSecondsLeft: 0 });
    await fixture.whenStable();
    http.verify();
  });
});
