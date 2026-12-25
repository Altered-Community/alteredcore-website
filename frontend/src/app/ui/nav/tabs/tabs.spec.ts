import { TestBed } from '@angular/core/testing';
import { AcTabs, type AcTab } from './tabs';

describe('AcTabs', () => {
  function setup(tabs: AcTab[], active = 'all') {
    const fixture = TestBed.createComponent(AcTabs);
    fixture.componentRef.setInput('tabs', tabs);
    fixture.componentRef.setInput('active', active);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('button[role=tab]')];
    return { fixture, el, buttons };
  }

  it('marks disabled tabs with disabled & aria-disabled and ignores clicks on them', () => {
    const { fixture, buttons } = setup([
      { id: 'all', label: 'Toutes les cartes' },
      { id: 'collection', label: 'Collection physique', disabled: true },
      { id: 'owned', label: 'Propriété numérique', disabled: true },
    ]);
    const btns = buttons();
    expect(btns.map((b) => b.disabled)).toEqual([false, true, true]);
    expect(btns.map((b) => b.getAttribute('aria-disabled'))).toEqual([null, 'true', 'true']);

    btns[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.active()).toBe('all');
  });

  it('skips disabled tabs during ArrowRight / ArrowLeft keyboard navigation', () => {
    const { fixture, buttons } = setup([
      { id: 'all', label: 'Toutes les cartes' },
      { id: 'collection', label: 'Collection physique', disabled: true },
      { id: 'favorites', label: 'Favoris' },
    ]);
    buttons()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.active()).toBe('favorites');

    buttons()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.active()).toBe('all');
  });

  it('keeps one enabled tab focusable when active has no match, supports Home/End with preventDefault, and omits empty aria-label', () => {
    const { fixture, el, buttons } = setup(
      [
        { id: 'disabled-first', label: 'Disabled', disabled: true },
        { id: 'one', label: 'One' },
        { id: 'two', label: 'Two' },
      ],
      '',
    );
    expect(el.getAttribute('aria-label')).toBeNull();
    expect(buttons().map((b) => b.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);

    const endEv = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true });
    buttons()[1].dispatchEvent(endEv);
    fixture.detectChanges();
    expect(endEv.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.active()).toBe('two');

    const homeEv = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true });
    buttons()[2].dispatchEvent(homeEv);
    fixture.detectChanges();
    expect(homeEv.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.active()).toBe('one');
  });

  it('toggles has-scroll-start and has-scroll-end classes when tabs overflow horizontally', () => {
    const { fixture, el } = setup([
      { id: 'general', label: 'General' },
      { id: 'rules', label: 'Rules' },
      { id: 'prints', label: 'Prints' },
      { id: 'lore', label: 'Lore' },
      { id: 'deck', label: '+ Deck' },
    ], 'general');

    let scrollWidth = 578;
    const clientWidth = 488;
    let scrollLeft = 0;
    Object.defineProperties(el, {
      scrollWidth: { configurable: true, get: () => scrollWidth },
      clientWidth: { configurable: true, get: () => clientWidth },
      scrollLeft: { configurable: true, get: () => scrollLeft, set: (v: number) => { scrollLeft = v; } },
    });

    el.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(el.classList.contains('has-scroll-start')).toBe(false);
    expect(el.classList.contains('has-scroll-end')).toBe(true);

    scrollLeft = 40;
    el.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(el.classList.contains('has-scroll-start')).toBe(true);
    expect(el.classList.contains('has-scroll-end')).toBe(true);

    scrollLeft = 90;
    el.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(el.classList.contains('has-scroll-start')).toBe(true);
    expect(el.classList.contains('has-scroll-end')).toBe(false);

    scrollWidth = 488;
    scrollLeft = 0;
    el.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(el.classList.contains('has-scroll-start')).toBe(false);
    expect(el.classList.contains('has-scroll-end')).toBe(false);
  });
});
