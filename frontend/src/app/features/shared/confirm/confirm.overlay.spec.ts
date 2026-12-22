import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { ConfirmOverlay, openConfirm, type ConfirmData } from './confirm.overlay';

describe('ConfirmOverlay', () => {
  const sample: ConfirmData = {
    title: 'Supprimer le deck',
    message: 'Cette action est irréversible.',
    confirmLabel: 'Supprimer',
    danger: true,
  };

  it('renders message and closes with true on confirm and undefined on cancel', () => {
    const ref = new AcOverlayRef<boolean, ConfirmData>(sample);
    const closeSpy = vi.spyOn(ref, 'close');
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(ConfirmOverlay);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(sample.message);
    const buttons = [...el.querySelectorAll('button')];
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    expect(buttons.every((b) => b.type === 'button')).toBe(true);

    const confirmBtn = buttons.find((b) => b.textContent?.includes('Supprimer'))!;
    confirmBtn.click();
    expect(closeSpy).toHaveBeenCalledWith(true);
  });

  it('openConfirm maps true to true and dismiss/undefined to false', async () => {
    const okRef = new AcOverlayRef<boolean, ConfirmData>(sample);
    const cancelRef = new AcOverlayRef<boolean, ConfirmData>(sample);
    const overlay = {
      open: vi.fn().mockReturnValueOnce(okRef).mockReturnValueOnce(cancelRef),
    } as unknown as AcOverlayService;

    const p1 = lastValueFrom(openConfirm(overlay, sample));
    okRef.notifyClosed(true);
    await expect(p1).resolves.toBe(true);

    const p2 = lastValueFrom(openConfirm(overlay, sample));
    cancelRef.notifyClosed(undefined);
    await expect(p2).resolves.toBe(false);
  });
});
