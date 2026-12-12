import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, vi } from 'vitest';
import { AcToast } from './toast';

@Component({
  imports: [AcToast],
  template: `
    <ac-toast
      actionLabel="Annuler"
      [duration]="duration()"
      (dismissed)="dismissed()"
      (pausedChange)="paused.push($event)"
    >
      Carte retirée
    </ac-toast>
  `,
})
class Host {
  readonly duration = signal<number | null>(5000);
  readonly dismissed = vi.fn();
  readonly paused: boolean[] = [];
}

describe('AcToast (NED-012)', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('pauses auto-dismiss on mouseenter and resumes with remaining time on mouseleave', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const toast = (fixture.nativeElement as HTMLElement).querySelector('ac-toast')!;

    vi.advanceTimersByTime(2000);
    toast.dispatchEvent(new MouseEvent('mouseenter'));
    expect(fixture.componentInstance.paused).toEqual([true]);

    vi.advanceTimersByTime(10_000);
    expect(fixture.componentInstance.dismissed).not.toHaveBeenCalled();

    toast.dispatchEvent(new MouseEvent('mouseleave'));
    expect(fixture.componentInstance.paused).toEqual([true, false]);

    vi.advanceTimersByTime(2999);
    expect(fixture.componentInstance.dismissed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fixture.componentInstance.dismissed).toHaveBeenCalledTimes(1);
  });

  it('stays paused while focus moves inside the toast and resumes on focusout outside', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const toast = (fixture.nativeElement as HTMLElement).querySelector('ac-toast')!;
    const btn = toast.querySelector<HTMLButtonElement>('.ac-toast__action')!;

    vi.advanceTimersByTime(1000);
    toast.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    vi.advanceTimersByTime(8000);
    expect(fixture.componentInstance.dismissed).not.toHaveBeenCalled();

    // Moving focus to the action button inside the toast keeps it paused
    toast.dispatchEvent(new FocusEvent('focusout', { relatedTarget: btn, bubbles: true }));
    vi.advanceTimersByTime(8000);
    expect(fixture.componentInstance.dismissed).not.toHaveBeenCalled();

    // Leaving the toast resumes the remaining 4000 ms
    toast.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body, bubbles: true }));
    vi.advanceTimersByTime(4000);
    expect(fixture.componentInstance.dismissed).toHaveBeenCalledTimes(1);
  });
});
