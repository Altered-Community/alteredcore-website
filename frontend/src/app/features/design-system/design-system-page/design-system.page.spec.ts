import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignSystemPage } from './design-system.page';

describe('DesignSystemPage', () => {
  const origScrollIntoView = Element.prototype.scrollIntoView;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = origScrollIntoView;
    document.querySelectorAll('.cdk-overlay-container').forEach((c) => {
      c.innerHTML = '';
    });
  });

  it('renders interactive Format and Hero ac-listbox demos with search, faction groups, and dots', () => {
    TestBed.configureTestingModule({
      imports: [DesignSystemPage],
    });

    const fixture = TestBed.createComponent(DesignSystemPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);

    try {
      // Format interactive listbox
      const formatTrigger = el.querySelector<HTMLButtonElement>('#ds-format .ac-listbox__trigger')!;
      expect(formatTrigger).toBeTruthy();
      expect(formatTrigger.getAttribute('role')).toBe('combobox');
      expect(formatTrigger.textContent?.trim()).toBe('Standard');
      formatTrigger.click();
      fixture.detectChanges();
      const formatPanel = document.querySelector<HTMLElement>('.cdk-overlay-container .ac-listbox__panel');
      expect(formatPanel).toBeTruthy();
      const frontierOpt = [...formatPanel!.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (o) => o.textContent?.trim() === 'Frontier',
      );
      expect(frontierOpt).toBeTruthy();
      frontierOpt!.click();
      fixture.detectChanges();
      expect(formatTrigger.textContent?.trim()).toBe('Frontier');

      // Hero interactive listbox (9 options -> search, faction groups, colour dots, Teija selected)
      const heroTrigger = el.querySelector<HTMLButtonElement>('#ds-hero .ac-listbox__trigger')!;
      expect(heroTrigger).toBeTruthy();
      expect(heroTrigger.getAttribute('role')).toBe('combobox');
      expect(heroTrigger.textContent?.trim()).toBe('Teija & Nauraa');
      expect(heroTrigger.querySelector<HTMLElement>('.ac-listbox__dot')?.style.getPropertyValue('--ac-listbox-dot')).toBe(
        'var(--ac-faction-muna)',
      );

      heroTrigger.click();
      fixture.detectChanges();
      const heroPanel = document.querySelector<HTMLElement>('.cdk-overlay-container .ac-listbox__panel');
      expect(heroPanel).toBeTruthy();
      const searchInput = heroPanel!.querySelector<HTMLInputElement>('.ac-listbox__search input');
      expect(searchInput).toBeTruthy();
      const groupLabels = [...heroPanel!.querySelectorAll('.ac-listbox__group-label')].map((g) => g.textContent?.trim());
      expect(groupLabels).toEqual(['Axiom4', 'Bravos1', 'Muna1', 'Yzmir2']);
      expect(heroPanel!.querySelectorAll('.ac-listbox__group-label .ac-listbox__dot')).toHaveLength(4);

      searchInput!.value = 'sierra';
      searchInput!.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      const filteredOpts = [...heroPanel!.querySelectorAll<HTMLElement>('[role="option"]')];
      expect(filteredOpts).toHaveLength(1);
      filteredOpts[0].click();
      fixture.detectChanges();
      expect(heroTrigger.textContent?.trim()).toBe('Sierra & Oddball');
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('renders the spinning loader-circle icon with ac-icon--spin on host and SVG', () => {
    TestBed.configureTestingModule({
      imports: [DesignSystemPage],
    });

    const fixture = TestBed.createComponent(DesignSystemPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const spinIcon = el.querySelector<HTMLElement>('.ds-icons-bar ac-icon.ac-icon--spin');
    expect(spinIcon).toBeTruthy();
    expect(spinIcon?.querySelector('svg.ac-icon.ac-icon--spin')).toBeTruthy();

    const chipImgs = [...el.querySelectorAll<HTMLImageElement>('img.ac-chip__img')].map((img) => img.getAttribute('src'));
    expect(chipImgs).toEqual(['assets/faction/64/AX.webp', 'assets/faction/64/BR.webp']);
    fixture.destroy();
  });

  it('renders responsive drawer demo boxes and toggles both start and end drawers cleanly', () => {
    TestBed.configureTestingModule({
      imports: [DesignSystemPage],
    });

    const fixture = TestBed.createComponent(DesignSystemPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const drawerRow = el.querySelector<HTMLElement>('.ds-drawer-row');
    expect(drawerRow).toBeTruthy();
    const startBox = el.querySelector<HTMLElement>('#ds-drawer-live');
    const endBox = el.querySelector<HTMLElement>('#ds-drawer-live-end');
    expect(startBox?.classList.contains('ds-drawer-box')).toBe(true);
    expect(endBox?.classList.contains('ds-drawer-box')).toBe(true);
    expect(endBox?.classList.contains('ds-drawer-box--end')).toBe(true);
    expect(el.querySelector('.ds-note')).toBeTruthy();

    // Collapse both drawers to tabs and re-open them
    startBox!.querySelector<HTMLButtonElement>('.ac-drawer-handle')!.click();
    endBox!.querySelector<HTMLButtonElement>('.ac-drawer-handle')!.click();
    fixture.detectChanges();
    expect(el.querySelector('#ds-drawer-live')).toBeNull();
    expect(el.querySelector('#ds-drawer-live-end')).toBeNull();
    const startTab = el.querySelector<HTMLButtonElement>('.ac-drawer-tab--start');
    const endTab = el.querySelector<HTMLButtonElement>('.ac-drawer-tab--end');
    expect(startTab).toBeTruthy();
    expect(endTab).toBeTruthy();

    startTab!.click();
    endTab!.click();
    fixture.detectChanges();
    expect(el.querySelector('#ds-drawer-live')).toBeTruthy();
    expect(el.querySelector('#ds-drawer-live-end')).toBeTruthy();
    fixture.destroy();
  });
});
