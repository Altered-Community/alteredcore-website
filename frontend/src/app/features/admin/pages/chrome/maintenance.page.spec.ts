import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminMaintenanceSettings } from '../../core/admin.models';
import { AdminMaintenancePage } from './maintenance.page';

describe('AdminMaintenancePage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(initial: AdminMaintenanceSettings, canEdit = true) {
    const api = {
      getMaintenance: vi.fn().mockResolvedValue(initial),
      saveMaintenance: vi.fn().mockImplementation(async (payload: AdminMaintenanceSettings) => payload),
    };
    const session = {
      canEdit: vi.fn().mockReturnValue(canEdit),
      ensureLoaded: vi.fn().mockResolvedValue(null),
      notify: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [AdminMaintenancePage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
      ],
    });

    const fixture = TestBed.createComponent(AdminMaintenancePage);
    return { fixture, api, session };
  }

  async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminMaintenancePage>>): Promise<void> {
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
  }

  it('loads current state and displays live badge when disabled', async () => {
    const { fixture, api } = setup({
      enabled: false,
      titleEn: 'Planned maintenance',
      titleFr: 'Maintenance planifiée',
      textEn: 'Back soon',
      textFr: 'De retour bientôt',
    });
    await flush(fixture);

    expect(api.getMaintenance).toHaveBeenCalledOnce();
    const el: HTMLElement = fixture.nativeElement;
    const badge = el.querySelector('.ac-badge--green');
    expect(badge).toBeTruthy();
    const toggle = el.querySelector<HTMLInputElement>('#maintenance-enabled');
    expect(toggle?.checked).toBe(false);
    const titleEnInput = el.querySelector<HTMLInputElement>('#maint-title-en');
    expect(titleEnInput?.value).toBe('Planned maintenance');
  });

  it('toggles maintenance, saves updated fields, and refreshes admin session', async () => {
    const { fixture, api, session } = setup({
      enabled: false,
      titleEn: '',
      titleFr: '',
      textEn: '',
      textFr: '',
    });
    await flush(fixture);

    const el: HTMLElement = fixture.nativeElement;
    const toggle = el.querySelector<HTMLInputElement>('#maintenance-enabled')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));

    const titleFr = el.querySelector<HTMLInputElement>('#maint-title-fr')!;
    titleFr.value = 'Mise à jour en cours';
    titleFr.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el.querySelector('.ac-badge--red')).toBeTruthy();

    const form = el.querySelector<HTMLFormElement>('form')!;
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.saveMaintenance).toHaveBeenCalledWith({
      enabled: true,
      titleEn: '',
      titleFr: 'Mise à jour en cours',
      textEn: '',
      textFr: '',
    });
    expect(session.ensureLoaded).toHaveBeenCalledWith(true);
    expect(session.notify).toHaveBeenCalledOnce();
  });

  it('disables controls and hides save button when user lacks edit capability', async () => {
    const { fixture, api } = setup(
      {
        enabled: true,
        titleEn: 'Down',
        titleFr: 'Indisponible',
        textEn: '',
        textFr: '',
      },
      false,
    );
    await flush(fixture);

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.ac-badge--red')).toBeTruthy();
    expect(el.querySelector<HTMLInputElement>('#maintenance-enabled')?.disabled).toBe(true);
    expect(el.querySelector('button[type="submit"]')).toBeNull();
    expect(api.saveMaintenance).not.toHaveBeenCalled();
  });
});
