import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { CardScanFab } from './card-scan-fab';

describe('CardScanFab', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    TestBed.resetTestingModule();
  });

  async function mount(url: string, qrscanVisible: boolean, cardScanPages: string[]) {
    setRuntimeConfigForTests({ flags: { cardScanPages } });
    TestBed.configureTestingModule({
      imports: [CardScanFab],
      providers: [
        provideRouter([{ path: '**', component: CardScanFab }]),
        { provide: FeatureAccess, useValue: { isPageVisible: (slug: string) => (slug === 'qrscan' ? qrscanVisible : true) } },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(CardScanFab);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('hides the FAB when FeatureAccess reports qrscan page hidden (NPF-004)', async () => {
    const el = await mount('/pages/cards', false, ['cards']);
    expect(el.querySelector('a')).toBeNull();
  });

  it('matches page slugs case-insensitively when qrscan is visible (NPF-004)', async () => {
    const el = await mount('/pages/Cards?q=kelon', true, ['cards']);
    expect(el.querySelector('a')).not.toBeNull();
  });
});
