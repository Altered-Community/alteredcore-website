import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcToast } from '../../../ui/containers';

interface HiddenCreatureSpot {
  id: string;
  when: string;
  found: boolean;
  creature: {
    id: string;
    name: string;
    normalUrl: string;
    clickUrl: string;
  };
}

interface HiddenCreaturesStatePayload {
  loggedIn: boolean;
  totalSpots: number;
  found: string[];
  spots: HiddenCreatureSpot[];
}

interface FindReply {
  code: string | null;
  new?: boolean;
  found?: string[];
}

interface ActiveCreature {
  spot: HiddenCreatureSpot;
  clicked: boolean;
  once: boolean;
}

const STORAGE_KEY = 'acHiddenCreatures';

@Component({
  selector: 'app-hidden-creatures-overlay',
  imports: [AcToast],
  host: { '(window:scroll)': 'onScroll()' },
  templateUrl: './hidden-creatures-overlay.html',
  styleUrl: './hidden-creatures-overlay.scss',
})
export class HiddenCreaturesOverlay implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly released = signal<ActiveCreature[]>([]);
  protected readonly toastMessage = signal('');
  protected readonly toastAction = signal('');

  private pendingScrollSpots: HiddenCreatureSpot[] = [];
  private allSpotCount = 0;
  private lastCode = '';
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((ev) => {
      if (ev instanceof NavigationEnd) {
        void this.loadPage(ev.urlAfterRedirects);
      }
    });
    void this.loadPage(this.router.url);
  }

  protected onScroll(): void {
    if (this.pendingScrollSpots.length === 0) return;
    const de = document.documentElement;
    if (window.scrollY + window.innerHeight < de.scrollHeight - 100) return;
    const ready = this.pendingScrollSpots;
    this.pendingScrollSpots = [];
    this.released.update((list) => [...list, ...ready.map((spot) => ({ spot, clicked: false, once: true }))]);
  }

  ngOnDestroy(): void {
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
  }

  protected async capture(item: ActiveCreature): Promise<void> {
    if (item.clicked) return;
    this.released.update((list) => list.map((x) => (x.spot.id === item.spot.id ? { ...x, clicked: true } : x)));

    let reply: FindReply | null;
    try {
      reply = await firstValueFrom(
        this.http.post<FindReply>(this.bootstrap.siteUrl('/api/hidden-creatures/find'), { spot: item.spot.id }),
      );
    } catch {
      reply = null;
    }

    const accountFound = reply && Array.isArray(reply.found) ? reply.found : null;
    const isNew = accountFound ? !!reply?.new : this.markLocalFound(item.spot.id);
    if (accountFound) this.markLocalFound(item.spot.id, accountFound);

    const count = accountFound ? accountFound.length : this.localFoundIds().length;
    const name = item.spot.creature.name || item.spot.creature.id;
    let message = isNew
      ? $localize`:@@creatures.found:Vous avez trouvé ${name}:name: (${count}:count:/${this.allSpotCount}:total:) !`
      : $localize`:@@creatures.foundAgain:Vous avez déjà trouvé ${name}:name: (${count}:count:/${this.allSpotCount}:total:).`;

    if (reply?.code) {
      message += ` ${$localize`:@@creatures.code:Code : ${reply.code}:code:`}`;
      if (!this.bootstrap.user()) {
        message += ` ${$localize`:@@creatures.loginHint:(Connectez-vous pour enregistrer votre progression.)`}`;
      }
      this.showToast(message, $localize`:@@creatures.copy:Copier`, reply.code);
    } else {
      this.showToast(message, '', '');
    }
  }

  protected copyCode(): void {
    if (this.lastCode && navigator.clipboard) {
      void navigator.clipboard.writeText(this.lastCode).catch(() => undefined);
    }
  }

  private async loadPage(url: string): Promise<void> {
    this.released.set([]);
    this.pendingScrollSpots = [];
    const slug = this.extractSlug(url);
    try {
      const data = await firstValueFrom(
        this.http.get<HiddenCreaturesStatePayload>(this.bootstrap.siteUrl('/api/hidden-creatures/state'), {
          params: { page: slug },
        }),
      );
      this.allSpotCount = data.totalSpots || data.spots.length;
      const immediate: ActiveCreature[] = [];
      for (const spot of data.spots ?? []) {
        if (spot.when === 'scroll-end') {
          this.pendingScrollSpots.push(spot);
        } else {
          immediate.push({ spot, clicked: false, once: false });
        }
      }
      this.released.set(immediate);
    } catch {
      // Disabled or unavailable: stay silent.
    }
  }

  private extractSlug(url: string): string {
    const clean = url.split('?')[0]?.split('#')[0] ?? '/';
    const match = /^\/pages\/([a-z0-9_-]+)/i.exec(clean);
    if (!match) return 'index';
    return match[1] === 'home' ? 'index' : match[1];
  }

  private localFoundIds(): string[] {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  private markLocalFound(id: string, extras: string[] = []): boolean {
    const ids = this.localFoundIds();
    const isNew = !ids.includes(id);
    for (const candidate of [id, ...extras]) {
      if (!ids.includes(candidate)) ids.push(candidate);
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // Private mode
    }
    return isNew;
  }

  private showToast(msg: string, actionLabel: string, code: string): void {
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastMessage.set(msg);
    this.toastAction.set(actionLabel);
    this.lastCode = code;
    this.toastTimer = setTimeout(() => {
      this.toastMessage.set('');
      this.toastAction.set('');
    }, code ? 12000 : 4000);
  }
}
