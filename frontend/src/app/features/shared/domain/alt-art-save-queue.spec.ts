import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AltArtSaveQueue } from './alt-art-save-queue';
import type { AltArtFamily } from './ownership-api.service';

const FAM: AltArtFamily = { familyId: 10, faction: 'AX', rarity: 'C' };

describe('AltArtSaveQueue', () => {
  it('serializes and coalesces rapid updates per family while exposing isBusy and pendingRefs', async () => {
    const calls: string[][] = [];
    const inflight: Subject<void>[] = [];
    const onSuccess = vi.fn();
    const queue = new AltArtSaveQueue(
      (_fam, refs) => {
        calls.push(refs);
        const s = new Subject<void>();
        inflight.push(s);
        return s.asObservable();
      },
      { onSuccess },
    );

    const p1 = queue.enqueue(FAM, ['A']);
    expect(queue.isBusy('10:AX:C')).toBe(true);
    await queue.enqueue(FAM, ['B']);
    await queue.enqueue(FAM, ['C']);
    expect(queue.pendingRefs('10:AX:C')).toEqual(['C']);
    expect(calls).toEqual([['A']]);

    inflight[0].next();
    inflight[0].complete();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([['A'], ['C']]);
    expect(queue.isBusy('10:AX:C')).toBe(true);

    inflight[1].next();
    inflight[1].complete();
    await p1;
    expect(queue.isBusy('10:AX:C')).toBe(false);
    expect(onSuccess).toHaveBeenLastCalledWith('10:AX:C', ['C']);
  });
});
