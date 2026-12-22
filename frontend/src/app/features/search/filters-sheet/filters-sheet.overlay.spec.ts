import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { defaultFilters, type SearchFilters } from '../../shared/domain/card-filters';
import { AcOverlayRef } from '../../../ui/overlay';
import { FiltersSheetOverlay, type FiltersSheetData } from './filters-sheet.overlay';

describe('FiltersSheetOverlay', () => {
  it('blocks apply while numeric filters are invalid and resets to source/format defaults via headerAction', () => {
    const initial = { ...defaultFilters('all', 'frontier'), q: 'Kelon', mainCost: 'bad!' };
    const ref = new AcOverlayRef<SearchFilters, FiltersSheetData>({
      source: 'all',
      faction: 'AX',
      format: 'frontier',
      filters: initial,
    });
    let closedWith: SearchFilters | undefined;
    ref.dialogRef = { close: (v) => (closedWith = v as SearchFilters) };

    TestBed.configureTestingModule({
      imports: [FiltersSheetOverlay],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AcOverlayRef, useValue: ref },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(FiltersSheetOverlay);
    fixture.detectChanges();
    http.match(() => true).forEach((r) => r.flush({ artists: [] }));

    // Invalid numeric filter prevents closing
    fixture.componentInstance.apply();
    expect(closedWith).toBeUndefined();

    // Header reset restores defaults and enables apply
    ref.headerAction()?.run();
    fixture.detectChanges();
    fixture.componentInstance.apply();
    expect(closedWith).toMatchObject({ q: '', mainCost: '', environment: 'frontier' });

    fixture.destroy();
  });
});
