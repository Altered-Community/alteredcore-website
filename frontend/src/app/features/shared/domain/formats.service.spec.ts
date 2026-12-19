import { TestBed } from '@angular/core/testing';
import { Subject, throwError } from 'rxjs';
import { DecksApiService } from './decks-api.service';
import type { FormatRules } from './format-rules';
import { FormatsService } from './formats.service';

const STANDARD: FormatRules = {
  code: 'standard',
  label: 'Standard',
  minCards: 39,
  maxCards: null,
  allowBanned: false,
  allowSuspended: false,
  limits: { unique: 3, rare: 15, exalted: 3, maxCopiesPerName: 3, maxCopiesPerRarity: null },
};

describe('FormatsService', () => {
  it('tracks loaded state and indexes format rules by code', async () => {
    const formats$ = new Subject<FormatRules[]>();
    TestBed.configureTestingModule({
      providers: [{ provide: DecksApiService, useValue: { formats: () => formats$ } }],
    });
    const service = TestBed.inject(FormatsService);
    TestBed.tick();

    expect(service.loaded()).toBe(false);
    expect(service.rulesFor('standard')).toBeNull();

    formats$.next([STANDARD]);
    await Promise.resolve();
    TestBed.tick();
    expect(service.loaded()).toBe(true);
    expect(service.rulesFor('standard')).toEqual(STANDARD);
    expect(service.rulesFor('unknown')).toBeNull();
    expect(service.rulesFor(null)).toBeNull();
    expect(service.rulesFor(undefined)).toBeNull();
  });

  it('marks loaded with empty rules when the formats request fails', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: DecksApiService, useValue: { formats: () => throwError(() => new Error('offline')) } }],
    });
    const service = TestBed.inject(FormatsService);
    TestBed.tick();

    expect(service.loaded()).toBe(true);
    expect(service.error()).toBe(true);
    expect(service.rulesFor('standard')).toBeNull();
  });
});
