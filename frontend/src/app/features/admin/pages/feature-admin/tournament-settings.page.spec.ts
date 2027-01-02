import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminTournamentSettingsResponse } from '../../core/admin.models';
import { AdminTournamentSettingsPage } from './tournament-settings.page';

function makeResponse(overrides: Partial<AdminTournamentSettingsResponse> = {}): AdminTournamentSettingsResponse {
  return {
    apiUrl: '',
    apiUrlManagedByConfig: true,
    apiKeyConfigured: true,
    apiKeyManagedByConfig: true,
    featureActive: true,
    ...overrides,
  };
}

function setup(initial: AdminTournamentSettingsResponse, canEdit = true) {
  const api = {
    getTournamentSettings: vi.fn().mockResolvedValue(initial),
    saveTournamentSettings: vi.fn().mockImplementation(async (payload: { apiUrl?: string }) => ({
      ...initial,
      apiUrl: payload.apiUrl ?? initial.apiUrl,
    })),
  };
  const session = {
    canEdit: vi.fn().mockReturnValue(canEdit),
    notify: vi.fn(),
  };
  const overlay = {
    open: vi.fn(),
  };

  TestBed.configureTestingModule({
    imports: [AdminTournamentSettingsPage],
    providers: [
      provideRouter([]),
      { provide: AdminApiService, useValue: api },
      { provide: AdminSessionService, useValue: session },
      { provide: AcOverlayService, useValue: overlay },
    ],
  });

  const fixture = TestBed.createComponent(AdminTournamentSettingsPage);
  return { fixture, api, session };
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminTournamentSettingsPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminTournamentSettingsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('shows server-managed placeholder and keeps URL input disabled without exposing internal URL', async () => {
    const { fixture } = setup(makeResponse());
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const urlInput = el.querySelector<HTMLInputElement>('#tr-settings-api-url')!;
    expect(urlInput).toBeTruthy();
    expect(urlInput.disabled).toBe(true);
    expect(urlInput.value).toBe('');
    expect(urlInput.placeholder).toContain('TOURNAMENTS_API_URL');
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });

  it('allows editing and saving a public https:// URL when not managed by server config', async () => {
    const { fixture, api, session } = setup(
      makeResponse({
        apiUrl: 'https://gameapi.example.org',
        apiUrlManagedByConfig: false,
        apiKeyManagedByConfig: false,
        apiKeyConfigured: false,
      }),
    );
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const urlInput = el.querySelector<HTMLInputElement>('#tr-settings-api-url')!;
    expect(urlInput.disabled).toBe(false);
    expect(urlInput.value).toBe('https://gameapi.example.org');
    expect(urlInput.placeholder).toBe('https://gameapi.example.com');

    urlInput.value = 'https://tournaments.altered.re';
    urlInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.saveTournamentSettings).toHaveBeenCalledWith({ apiUrl: 'https://tournaments.altered.re' });
    expect(session.notify).toHaveBeenCalledTimes(1);
  });
});
