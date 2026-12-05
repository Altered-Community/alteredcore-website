import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import { PwaService } from './pwa.service';

describe('PwaService', () => {
  afterEach(() => {
    localStorage.clear();
    resetRuntimeConfigForTests();
  });

  it('registers & removes window listeners on destroy and clears installAvailable even when prompt rejects', async () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: document }] });
    const pwa = TestBed.inject(PwaService);
    pwa.init();

    const ev = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => Promise.reject(new Error('not allowed')),
      userChoice: Promise.resolve({ outcome: 'dismissed' as const }),
    });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(pwa.installAvailable()).toBe(true);

    await expect(pwa.promptInstall()).resolves.toBeUndefined();
    expect(pwa.installAvailable()).toBe(false);

    TestBed.resetTestingModule();
    expect(addSpy).toHaveBeenCalledWith('beforeinstallprompt', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('beforeinstallprompt', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('appinstalled', expect.any(Function));
    addSpy.mockRestore();
    removeSpy.mockRestore();
  });
});
