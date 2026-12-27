import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminUniquesFormatResponse } from '../../core/admin.models';
import { AdminUniquesFormatPage } from './uniques-format.page';

function makeResponse(overrides: Partial<AdminUniquesFormatResponse> = {}): AdminUniquesFormatResponse {
  return {
    current: 'frontier_s05',
    isDefault: false,
    cardApiDrives: false,
    deckApiMaintenanceConfigured: true,
    manifestUrl: null,
    manifest: [{ id: 'frontier_s05', name: 'Frontier S5', version: 5 }],
    inManifest: true,
    featureActive: true,
    ...overrides,
  };
}

function setup(initial: AdminUniquesFormatResponse) {
  const api = {
    getUniquesFormat: vi.fn().mockResolvedValue(initial),
    saveUniquesFormat: vi.fn(),
  };
  const session = {
    canEdit: vi.fn().mockReturnValue(true),
    notify: vi.fn(),
  };
  const overlay = {
    open: vi.fn(),
  };

  TestBed.configureTestingModule({
    imports: [AdminUniquesFormatPage],
    providers: [
      provideRouter([]),
      { provide: AdminApiService, useValue: api },
      { provide: AdminSessionService, useValue: session },
      { provide: AcOverlayService, useValue: overlay },
    ],
  });

  const fixture = TestBed.createComponent(AdminUniquesFormatPage);
  return { fixture };
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminUniquesFormatPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminUniquesFormatPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('omits manifest URL hint when backend redacts internal manifestUrl as null', async () => {
    const { fixture } = setup(makeResponse({ manifestUrl: null }));
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#uf-format-select')).toBeTruthy();
    expect(el.querySelector('.ac-field__hint')).toBeNull();
    expect(el.querySelector('.uniques-format-url')).toBeNull();
  });

  it('omits manifest URL code block in fallback warning when manifest fails and manifestUrl is null', async () => {
    const { fixture } = setup(makeResponse({ manifest: null, manifestUrl: null }));
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#uf-format-input')).toBeTruthy();
    expect(el.querySelector('.uniques-format-url')).toBeNull();
  });

  it('displays public manifestUrl when provided by backend', async () => {
    const url = 'https://altered-reunion-formats-prod.s3.fr-par.scw.cloud/manifest.json';
    const { fixture } = setup(makeResponse({ manifestUrl: url }));
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-field__hint code')?.textContent?.trim()).toBe(url);
  });
});
