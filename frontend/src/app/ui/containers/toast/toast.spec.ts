import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, vi } from 'vitest';
import { AcToast } from './toast';

@Component({
  imports: [AcToast],
  template: `
    <ac-toast
      [toastId]="toastId()"
      [tone]="tone()"
      actionLabel="Annuler"
      [dismissLabel]="dismissLabel()"
      [duration]="duration()"
      (dismissed)="dismissed()"
      (pausedChange)="paused.push($event)"
    >
      Carte retirée
    </ac-toast>
  `,
})
class Host {
  readonly toastId = signal<number | string | null>(1);
  readonly tone = signal<'default' | 'danger'>('default');
  readonly dismissLabel = signal('');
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

  it('resets the auto-dismiss timer when toastId changes with the same duration', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();

    vi.advanceTimersByTime(3500);
    fixture.componentInstance.toastId.set(2);
    fixture.detectChanges();

    vi.advanceTimersByTime(4999);
    expect(fixture.componentInstance.dismissed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fixture.componentInstance.dismissed).toHaveBeenCalledTimes(1);
  });

  it('supports persistent danger toasts with role="alert" and an accessible close button', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.tone.set('danger');
    fixture.componentInstance.duration.set(null);
    fixture.componentInstance.dismissLabel.set('Fermer');
    fixture.detectChanges();

    const toast = (fixture.nativeElement as HTMLElement).querySelector('ac-toast')!;
    expect(toast.getAttribute('role')).toBe('alert');
    expect(toast.getAttribute('aria-live')).toBe('assertive');

    vi.advanceTimersByTime(60_000);
    expect(fixture.componentInstance.dismissed).not.toHaveBeenCalled();

    const closeBtn = toast.querySelector<HTMLButtonElement>('.ac-toast__close')!;
    expect(closeBtn.getAttribute('aria-label')).toBe('Fermer');
    closeBtn.click();
    expect(fixture.componentInstance.dismissed).toHaveBeenCalledTimes(1);
  });
});
