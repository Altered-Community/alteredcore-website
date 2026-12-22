import { firstValueFrom, type Observable } from 'rxjs';
import { familyKey, type AltArtFamily } from './ownership-api.service';

export interface AltArtSaveCallbacks {
  onSuccess?: (key: string, savedRefs: string[]) => void;
  onError?: (key: string, err: unknown) => void;
  isActive?: () => boolean;
}

/**
 * Per-family serialized save queue for alt-art preference updates.
 * Coalesces rapid clicks into a single follow-up PUT after the in-flight request completes,
 * tracking both `inFlight` and `pending` families cleanly.
 */
export class AltArtSaveQueue {
  private readonly inFlight = new Set<string>();
  private readonly pending = new Map<string, { family: AltArtFamily; refs: string[] }>();
  private generation = 0;

  constructor(
    private readonly saveFn: (family: AltArtFamily, refs: string[]) => Observable<void>,
    private readonly callbacks: AltArtSaveCallbacks = {},
  ) {}

  isBusy(key: string): boolean {
    return this.inFlight.has(key) || this.pending.has(key);
  }

  pendingRefs(key: string): string[] | null {
    return this.pending.get(key)?.refs ?? null;
  }

  clear(): void {
    this.generation++;
    this.inFlight.clear();
    this.pending.clear();
  }

  enqueue(family: AltArtFamily, refs: readonly string[]): Promise<void> {
    const key = familyKey(family);
    this.pending.set(key, { family, refs: [...refs] });
    if (this.inFlight.has(key)) {
      return Promise.resolve();
    }
    return this.drain(key, this.generation);
  }

  private async drain(key: string, gen: number): Promise<void> {
    const stillActive = () => gen === this.generation && (!this.callbacks.isActive || this.callbacks.isActive());
    this.inFlight.add(key);
    let lastErr: unknown = null;
    try {
      while (this.pending.has(key)) {
        const job = this.pending.get(key)!;
        this.pending.delete(key);
        if (!stillActive()) {
          return;
        }
        try {
          await firstValueFrom(this.saveFn(job.family, job.refs));
          lastErr = null;
          if (stillActive()) {
            this.callbacks.onSuccess?.(key, job.refs);
          }
        } catch (err: unknown) {
          lastErr = err;
        }
      }
    } finally {
      if (gen === this.generation) {
        this.inFlight.delete(key);
      }
    }

    if (lastErr !== null && stillActive()) {
      this.callbacks.onError?.(key, lastErr);
    }
  }
}
