import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmService } from '../ui/confirm-dialog/confirm.service';
import { ApiError, CardApiService } from './card-api.service';
import { EntityDeletionService } from './entity-deletion.service';
import type { DeletionResult } from './models';

const plan = (over: Partial<DeletionResult> = {}): DeletionResult => ({
  entityType: 'print',
  entityKey: 'ALT_CORE_B_OR_40_C',
  dryRun: true,
  prints: ['ALT_CORE_B_OR_40_C'],
  hasPublicPrints: false,
  batchId: null,
  ...over,
});

describe('EntityDeletionService', () => {
  const deleteEntity = vi.fn<CardApiService['deleteEntity']>();
  const ask = vi.fn<ConfirmService['ask']>();
  let service: EntityDeletionService;

  beforeEach(() => {
    deleteEntity.mockReset();
    ask.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: CardApiService, useValue: { deleteEntity } },
        { provide: ConfirmService, useValue: { ask } },
      ],
    });
    service = TestBed.inject(EntityDeletionService);
  });

  it('checks first, names what goes, then deletes with the reason', async () => {
    deleteEntity.mockResolvedValueOnce(plan({ hasPublicPrints: true })).mockResolvedValueOnce(plan({ dryRun: false, batchId: 'b1' }));
    ask.mockResolvedValue(true);

    const outcome = await service.run({ resource: 'prints', key: 'ALT_CORE_B_OR_40_C', label: 'Test', reason: 'typo' });

    expect(deleteEntity.mock.calls).toEqual([
      ['prints', 'ALT_CORE_B_OR_40_C', { dryRun: true }],
      ['prints', 'ALT_CORE_B_OR_40_C', { reason: 'typo' }],
    ]);
    const options = ask.mock.calls[0][0];
    expect(options.danger).toBe(true);
    expect(options.message).toContain('ALT_CORE_B_OR_40_C');
    expect(options.message).toContain('publiée');
    expect(options.message).toContain('historique');
    expect(outcome).toMatchObject({ status: 'deleted', result: { batchId: 'b1' } });
  });

  it('deletes nothing when the admin gives up', async () => {
    deleteEntity.mockResolvedValue(plan());
    ask.mockResolvedValue(false);
    expect(await service.run({ resource: 'families', key: 310, label: 'Test' })).toEqual({ status: 'cancelled' });
    expect(deleteEntity).toHaveBeenCalledTimes(1);
  });

  it('says a catalog deletion cannot be undone', async () => {
    deleteEntity.mockResolvedValue(plan({ entityType: 'set', prints: [] }));
    ask.mockResolvedValue(false);
    await service.run({ resource: 'sets', key: 'FANA1', label: 'FANA1' });
    expect(ask.mock.calls[0][0].message).toContain('définitive');
  });

  it('explains a refusal without asking to confirm', async () => {
    deleteEntity.mockRejectedValueOnce(new ApiError(409, 'detail', 'released'));
    expect(await service.run({ resource: 'families', key: 302, label: 'x' })).toMatchObject({
      status: 'refused',
      message: expect.stringContaining('Dépubliez-la'),
    });

    deleteEntity.mockRejectedValueOnce(
      new ApiError(409, 'detail', 'has_dependencies', { dependencies: [{ entityType: 'print', entityKey: 'FAN_A_1', detail: '' }] }),
    );
    expect(await service.run({ resource: 'sets', key: 'FANA1', label: 'x' })).toMatchObject({
      status: 'refused',
      message: expect.stringContaining('Édition FAN_A_1'),
    });

    deleteEntity.mockRejectedValueOnce(new ApiError(403, 'No right.', 'forbidden'));
    expect(await service.run({ resource: 'sets', key: 'FANA1', label: 'x' })).toEqual({ status: 'refused', message: 'No right.' });
    expect(ask).not.toHaveBeenCalled();
  });
});
