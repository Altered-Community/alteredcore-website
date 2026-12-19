import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AcUniqueSnapshot } from '../../../ui/metier/unique-card/unique-snapshot';

describe('AcUniqueSnapshot', () => {
  afterEach(() => vi.restoreAllMocks());

  it('defers URL.revokeObjectURL() for evicted entries while refCount > 0 and revokes once released', async () => {
    const service = TestBed.inject(AcUniqueSnapshot);
    let seq = 0;
    const drawSpy = vi
      .spyOn(service as unknown as { draw: (node: HTMLElement) => Promise<string | null> }, 'draw')
      .mockImplementation(async () => `blob:card-${++seq}`);
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const node = document.createElement('div');

    // Keep key-1 held by two tiles; key-2 is unacquired.
    service.acquire('key-1');
    service.acquire('key-1');
    const url1 = await service.snapshot('key-1', node);
    const url2 = await service.snapshot('key-2', node);

    // Fill cache past CACHE_SIZE (40) to evict both key-1 and key-2.
    for (let i = 3; i <= 42; i++) {
      await service.snapshot(`key-${i}`, node);
    }
    await Promise.resolve();

    expect(drawSpy).toHaveBeenCalledTimes(42);
    expect(revokeSpy).toHaveBeenCalledWith(url2);
    expect(revokeSpy).not.toHaveBeenCalledWith(url1);

    // First release decrements refCount 2 -> 1: still alive.
    service.release('key-1');
    await Promise.resolve();
    expect(revokeSpy).not.toHaveBeenCalledWith(url1);

    // Final release drops refCount 1 -> 0: deferred blob URL is now revoked.
    service.release('key-1');
    await Promise.resolve();
    expect(revokeSpy).toHaveBeenCalledWith(url1);
  });
});
