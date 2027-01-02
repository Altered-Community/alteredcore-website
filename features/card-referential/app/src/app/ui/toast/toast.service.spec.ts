import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ providers: [ToastService] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps danger toasts persistent by default and auto-dismisses success toasts', () => {
    const svc = TestBed.inject(ToastService);
    svc.show('Error occurred', 'danger');
    vi.advanceTimersByTime(60_000);
    expect(svc.current()?.text).toBe('Error occurred');

    svc.show('Saved', 'success', 4000);
    vi.advanceTimersByTime(4000);
    expect(svc.current()).toBeNull();
  });

  it('tracks hover and focus pause reasons independently', () => {
    const svc = TestBed.inject(ToastService);
    svc.show('Saved', 'success', 4000);
    vi.advanceTimersByTime(1000);

    svc.pause('hover');
    svc.pause('focus');
    svc.resume('hover');
    // Still focused — must remain paused!
    vi.advanceTimersByTime(10_000);
    expect(svc.current()?.text).toBe('Saved');

    svc.resume('focus');
    vi.advanceTimersByTime(2999);
    expect(svc.current()?.text).toBe('Saved');
    vi.advanceTimersByTime(1);
    expect(svc.current()).toBeNull();
  });

  it('clears active timer when destroyed', () => {
    const svc = TestBed.inject(ToastService);
    svc.show('Saved', 'success', 4000);
    TestBed.resetTestingModule();
    vi.advanceTimersByTime(5000);
    expect(svc.current()?.text).toBe('Saved');
  });
});
