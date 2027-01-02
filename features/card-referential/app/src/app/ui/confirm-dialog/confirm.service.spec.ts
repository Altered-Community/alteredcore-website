import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';
import { ConfirmService } from './confirm.service';

describe('ConfirmService & ConfirmDialog', () => {
  it('resolves prior pending confirm as false when a new one starts', async () => {
    TestBed.configureTestingModule({ providers: [ConfirmService] });
    const svc = TestBed.inject(ConfirmService);

    const first = svc.ask({ title: 'One', message: 'First?', confirmLabel: 'Yes' });
    const second = svc.ask({ title: 'Two', message: 'Second?', confirmLabel: 'OK', icon: 'rocket' });
    expect(await first).toBe(false);
    expect(svc.pending()?.icon).toBe('rocket');

    svc.decide(true);
    expect(await second).toBe(true);
    expect(svc.pending()).toBeNull();
  });

  it('uses unique IDs, sets aria-describedby, and resolves false when destroyed', async () => {
    TestBed.configureTestingModule({ imports: [ConfirmDialog], providers: [ConfirmService] });
    const svc = TestBed.inject(ConfirmService);
    const f1 = TestBed.createComponent(ConfirmDialog);
    const f2 = TestBed.createComponent(ConfirmDialog);
    f1.detectChanges();
    f2.detectChanges();

    const dlg1: HTMLDialogElement = f1.nativeElement.querySelector('dialog');
    const dlg2: HTMLDialogElement = f2.nativeElement.querySelector('dialog');
    expect(dlg1.getAttribute('aria-labelledby')).not.toBe(dlg2.getAttribute('aria-labelledby'));
    expect(dlg1.getAttribute('aria-describedby')).toBeTruthy();

    const pending = svc.ask({ title: 'Delete', message: 'Sure?', confirmLabel: 'Delete', danger: true });
    f1.destroy();
    expect(await pending).toBe(false);
    f2.destroy();
  });
});
