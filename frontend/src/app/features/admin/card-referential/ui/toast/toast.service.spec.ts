import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminSessionService } from '../../../core/admin-session.service';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), ToastService],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('forwards danger toasts as persistent, neutral as info, and success with default 4000ms to AdminSessionService', () => {
    const session = TestBed.inject(AdminSessionService);
    const notifySpy = vi.spyOn(session, 'notify');
    const svc = TestBed.inject(ToastService);

    svc.show('Error occurred', 'danger');
    expect(notifySpy).toHaveBeenLastCalledWith('Error occurred', 'danger', 0);
    expect(svc.current()).toMatchObject({ text: 'Error occurred', tone: 'danger' });

    svc.show('Heads up', 'neutral');
    expect(notifySpy).toHaveBeenLastCalledWith('Heads up', 'info', 4000);
    expect(svc.current()).toMatchObject({ text: 'Heads up', tone: 'neutral' });

    svc.show('Saved', 'success');
    expect(notifySpy).toHaveBeenLastCalledWith('Saved', 'success', 4000);
    expect(svc.current()).toMatchObject({ text: 'Saved', tone: 'success' });
  });

  it('forwards explicit durationMs and dismiss() to AdminSessionService', () => {
    const session = TestBed.inject(AdminSessionService);
    const notifySpy = vi.spyOn(session, 'notify');
    const dismissSpy = vi.spyOn(session, 'dismissToast');
    const svc = TestBed.inject(ToastService);

    svc.show('Saved', 'success', 2500);
    expect(notifySpy).toHaveBeenCalledWith('Saved', 'success', 2500);
    expect(svc.current()?.text).toBe('Saved');

    svc.dismiss();
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(svc.current()).toBeNull();
  });
});
