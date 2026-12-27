import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import { AdminCommunityBuilderEditPage } from './community-builder-edit.page';

function render() {
  TestBed.configureTestingModule({
    imports: [AdminCommunityBuilderEditPage],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({})) } },
      { provide: AdminApiService, useValue: {} },
      { provide: AcOverlayService, useValue: { open: vi.fn() } },
      {
        provide: AdminSessionService,
        useValue: {
          bootstrap: signal(null),
          isFeatureActive: () => true,
          canCreate: () => true,
          canEdit: () => true,
          canPublish: () => true,
          canDelete: () => true,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(AdminCommunityBuilderEditPage);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('AdminCommunityBuilderEditPage', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('renders the whole form, with the {deck_id} placeholder in the deck URL hint', () => {
    const el = render();
    expect(el.querySelector('#cb-title')).not.toBeNull();
    const field = el.querySelector('#cb-deck-url')?.closest('.ac-field');
    expect(field?.querySelector('.ac-field__hint')?.textContent).toContain('{deck_id}');
    expect(el.querySelector('button[type="submit"]')).not.toBeNull();
  });
});
