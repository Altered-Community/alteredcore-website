import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '@ac/ui/overlay';
import { ConfirmOverlay } from '../../../../shared/confirm/confirm.overlay';
import { ConfirmService } from './confirm.service';

describe('ConfirmService', () => {
  it('delegates ask() to openConfirm via AcOverlayService and resolves booleans', async () => {
    const open = vi.fn().mockReturnValueOnce({ afterClosed: of(true) }).mockReturnValueOnce({ afterClosed: of(undefined) });
    TestBed.configureTestingModule({
      providers: [ConfirmService, { provide: AcOverlayService, useValue: { open } }],
    });
    const svc = TestBed.inject(ConfirmService);

    const accepted = await svc.ask({
      title: 'Delete',
      message: 'Sure?',
      confirmLabel: 'Delete',
      icon: 'rocket',
      danger: true,
    });
    expect(accepted).toBe(true);
    expect(open).toHaveBeenCalledWith(ConfirmOverlay, {
      title: 'Delete',
      data: {
        title: 'Delete',
        message: 'Sure?',
        confirmLabel: 'Delete',
        icon: 'rocket',
        danger: true,
      },
      width: 440,
    });

    const dismissed = await svc.ask({ title: 'Two', message: 'Second?', confirmLabel: 'OK' });
    expect(dismissed).toBe(false);
  });
});
