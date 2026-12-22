import { TestBed } from '@angular/core/testing';
import { ArchivedDeckBanner } from './archived-deck-banner';

describe('ArchivedDeckBanner', () => {
  it('renders status role, reflects busy aria-busy/disabled state, and emits unarchive', () => {
    const fixture = TestBed.createComponent(ArchivedDeckBanner);
    const emitted: number[] = [];
    fixture.componentInstance.unarchive.subscribe(() => emitted.push(1));
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const btn = host.querySelector<HTMLButtonElement>('button')!;
    expect(host.getAttribute('role')).toBe('status');
    expect(host.getAttribute('aria-busy')).toBeNull();
    expect(host.textContent).toContain('Deck archivé');
    expect(btn.textContent).toContain('Désarchiver');

    btn.click();
    expect(emitted).toHaveLength(1);

    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    expect(host.getAttribute('aria-busy')).toBe('true');
    expect(btn.disabled).toBe(true);
  });
});
