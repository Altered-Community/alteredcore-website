import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { afterEach, vi } from 'vitest';
import { DeckCreateFailurePrompt } from './deck-create-failure';

describe('DeckCreateFailurePrompt', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to keeping the deck locally and warns with the failure reason', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const prompt = TestBed.inject(DeckCreateFailurePrompt);
    const choice = await lastValueFrom(prompt.ask('HTTP 503'));
    expect(choice).toBe('local');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('keeping a local deck'), 'HTTP 503');
  });
});
