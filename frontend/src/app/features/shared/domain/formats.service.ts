import { Service, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { catchError, of, tap } from 'rxjs';
import { hostConfig, resolvedUniquesFrontierFormat, setHostConfig } from '../../../core/host/host-config';
import { DecksApiService } from './decks-api.service';
import { frontierFormatFromSeason, type FormatRules } from './format-rules';

/**
 * The formats' rules from the decks API (`GET /api/formats?hiddenFormats=true`, through the site's decks relay),
 * backed by `rxResource` so transient failures can be recovered via `retry()`.
 */
@Service()
export class FormatsService {
  private readonly decksApi = inject(DecksApiService);
  private readonly retryTick = signal(0);
  private readonly resource = rxResource<FormatRules[], number | undefined>({
    params: () => (this.decksApi.baseUrl === '' ? undefined : this.retryTick()),
    stream: () =>
      this.decksApi.formats().pipe(
        tap((list) => {
          const cfg = hostConfig();
          if (resolvedUniquesFrontierFormat(cfg.uniquesFrontierFormat)) return;
          const frontier = list.find((f) => f.code === 'frontier');
          const derived = frontierFormatFromSeason(frontier?.season);
          if (derived) {
            setHostConfig({ ...cfg, uniquesFrontierFormat: derived });
          }
        }),
        catchError(() => {
          this.failed.set(true);
          return of([] as FormatRules[]);
        }),
      ),
  });
  private readonly failed = signal(false);
  readonly loaded = computed(() => this.resource.hasValue());
  readonly error = this.failed.asReadonly();
  private readonly byCode = computed(() => new Map((this.resource.hasValue() ? this.resource.value() : []).map((f) => [f.code, f])));

  /** Rules of `format` (aliases are the decks API's: the SPA uses the codes), `null` when unknown or not loaded. */
  rulesFor(format: string | null | undefined): FormatRules | null {
    return (format && this.byCode().get(format)) || null;
  }

  retry(): void {
    this.failed.set(false);
    this.retryTick.update((n) => n + 1);
  }
}
