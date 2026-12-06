import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { CreateDeckFailedOverlay, OverlayDeckCreateFailurePrompt } from './create-deck-failed.overlay';

describe('CreateDeckFailedOverlay', () => {
  it('renders the error message and exposes non-submit action buttons', () => {
    const ref = new AcOverlayRef<'retry' | 'local', string>('Quota dépassé');
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(CreateDeckFailedOverlay);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Quota dépassé');
    const buttons = [...el.querySelectorAll('button')];
    expect(buttons.length).toBe(3);
    expect(buttons.every((b) => b.type === 'button')).toBe(true);
  });

  it('OverlayDeckCreateFailurePrompt maps overlay results and defaults dismissal to cancel', async () => {
    const retryRef = new AcOverlayRef<'retry' | 'local', string>('err');
    const localRef = new AcOverlayRef<'retry' | 'local', string>('err');
    const dismissRef = new AcOverlayRef<'retry' | 'local', string>('err');
    const open = vi.fn().mockReturnValueOnce(retryRef).mockReturnValueOnce(localRef).mockReturnValueOnce(dismissRef);

    TestBed.configureTestingModule({
      providers: [
        OverlayDeckCreateFailurePrompt,
        { provide: AcOverlayService, useValue: { open } },
      ],
    });
    const prompt = TestBed.inject(OverlayDeckCreateFailurePrompt);

    const pRetry = lastValueFrom(prompt.ask('err'));
    retryRef.notifyClosed('retry');
    await expect(pRetry).resolves.toBe('retry');

    const pLocal = lastValueFrom(prompt.ask('err'));
    localRef.notifyClosed('local');
    await expect(pLocal).resolves.toBe('local');

    const pCancel = lastValueFrom(prompt.ask('err'));
    dismissRef.notifyClosed(undefined);
    await expect(pCancel).resolves.toBe('cancel');
  });
});
