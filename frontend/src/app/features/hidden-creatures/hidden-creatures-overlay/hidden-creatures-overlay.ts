import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { toSiteUrl } from '../../../core/router/site-url.serializer';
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

const STORAGE_KEY = 'acHiddenCreatures';
let cottonFallLoadPromise: Promise<boolean> | null = null;

@Component({
  selector: 'app-hidden-creatures-overlay',
  imports: [AcToast],
  templateUrl: './hidden-creatures-overlay.html',
  styleUrl: './hidden-creatures-overlay.scss',
})
export class HiddenCreaturesOverlay implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly toastMessage = signal('');
  protected readonly toastAction = signal('');

  private pendingScrollSpots: HiddenCreatureSpot[] = [];
  private scrollListenerCleanup: (() => void) | null = null;
  private activeElements: HTMLElement[] = [];
  private cleanups: (() => void)[] = [];
  private allSpotCount = 0;
  private lastCode = '';
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private pageLoadToken = 0;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((ev) => {
      if (ev instanceof NavigationEnd) {
        void this.loadPage(ev.urlAfterRedirects);
      }
    });
    if (this.router.navigated) {
      void this.loadPage(this.router.url);
    }
  }

  private armScrollListener(): void {
    if (this.scrollListenerCleanup) return;
    const handler = (): void => this.onScroll();
    window.addEventListener('scroll', handler, { passive: true });
    this.scrollListenerCleanup = () => {
      window.removeEventListener('scroll', handler);
      this.scrollListenerCleanup = null;
    };
  }

  protected onScroll(): void {
    if (this.pendingScrollSpots.length === 0) return;
    const de = document.documentElement;
    if (window.scrollY + window.innerHeight < de.scrollHeight - 100) return;
    const ready = this.pendingScrollSpots;
    this.pendingScrollSpots = [];
    this.scrollListenerCleanup?.();
    for (const spot of ready) {
      void this.release(spot, true);
    }
  }

  ngOnDestroy(): void {
    this.pageLoadToken++;
    this.clearPageState();
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
  }

  protected copyCode(): void {
    const code = this.lastCode;
    this.hideToast();
    if (code && navigator.clipboard) {
      void navigator.clipboard.writeText(code).catch(() => undefined);
    }
  }

  private async loadPage(url: string): Promise<void> {
    const token = ++this.pageLoadToken;
    this.clearPageState();
    const slug = this.extractSlug(url);
    try {
      const data = await firstValueFrom(
        this.http.get<HiddenCreaturesStatePayload>(this.bootstrap.siteUrl('/api/hidden-creatures/state'), {
          params: { page: slug },
        }),
      );
      if (token !== this.pageLoadToken) return;
      this.allSpotCount = data.totalSpots || data.spots.length;
      for (const spot of data.spots ?? []) {
        this.armSpot(spot);
      }
      if (this.pendingScrollSpots.length > 0) {
        this.onScroll();
      }
    } catch {
      // Disabled or unavailable: stay silent.
    }
  }

  private armSpot(spot: HiddenCreatureSpot): void {
    const when = spot.when || 'load';
    if (when === 'load') {
      void this.release(spot, false);
    } else if (when === 'scroll-end') {
      this.pendingScrollSpots.push(spot);
      this.armScrollListener();
    } else if (when.startsWith('event:')) {
      const eventName = when.slice(6);
      const onSpot = (ev: Event): void => {
        if ((ev as CustomEvent).detail !== eventName) return;
        window.removeEventListener('ac-hidden-spot', onSpot);
        void this.release(spot, true);
      };
      window.addEventListener('ac-hidden-spot', onSpot);
      this.cleanups.push(() => window.removeEventListener('ac-hidden-spot', onSpot));
    } else if (when.startsWith('link:')) {
      this.followLink(spot, when.slice(5));
    }
  }

  /**
   * `link:<url>`: a click on an external link stores a marker so the creature appears
   * once when the visitor returns (or immediately if opened in a new tab).
   */
  private followLink(spot: HiddenCreatureSpot, url: string): void {
    if (!url) return;
    const key = `${STORAGE_KEY}:waiting:${spot.id}`;
    const waiting = (): boolean => {
      try {
        return !!localStorage.getItem(key);
      } catch {
        return false;
      }
    };
    const setWaiting = (on: boolean): void => {
      try {
        if (on) localStorage.setItem(key, '1');
        else localStorage.removeItem(key);
      } catch {
        // Private mode: not kept.
      }
    };
    let released = false;
    const releaseOnce = (): void => {
      if (released) return;
      released = true;
      setWaiting(false);
      void this.release(spot, true);
    };
    if (waiting()) {
      releaseOnce();
      return;
    }

    const onPageShow = (ev: PageTransitionEvent): void => {
      if (ev.persisted && waiting()) releaseOnce();
    };
    const onDocClick = (ev: MouseEvent): void => {
      const target = ev.target;
      if (!(target instanceof Element)) return;
      const link = target.closest<HTMLAnchorElement>('a[href]');
      if (!link || !link.href.startsWith(url)) return;
      if (link.target === '_blank') releaseOnce();
      else if (!released) setWaiting(true);
    };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('click', onDocClick, true);
    this.cleanups.push(() => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('click', onDocClick, true);
    });
  }

  private async release(spot: HiddenCreatureSpot, once: boolean): Promise<void> {
    const token = this.pageLoadToken;
    const loaded = await this.ensureCottonFallLoaded();
    if (token !== this.pageLoadToken || !loaded || !customElements.get('cotton-fall')) return;

    const el = document.createElement('cotton-fall');
    if (spot.creature.normalUrl) el.setAttribute('img-normal', spot.creature.normalUrl);
    if (spot.creature.clickUrl) el.setAttribute('img-click', spot.creature.clickUrl);
    el.setAttribute('density', '1000');
    el.setAttribute('size', String(Math.round(Math.min(200, window.innerWidth * 0.3))));
    el.setAttribute('min-count', '1');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', spot.creature.name || spot.creature.id);
    if (once) {
      el.setAttribute('once', '');
      el.setAttribute('spawn', 'viewport');
    }

    let announced = false;
    const triggerCapture = (): void => {
      if (announced) return;
      announced = true;
      void this.capture(spot).then((recorded) => {
        if (!recorded) announced = false;
      });
    };
    el.addEventListener('click', triggerCapture);
    el.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        triggerCapture();
      }
    });
    el.addEventListener('cotton-fall-end', () => {
      this.activeElements = this.activeElements.filter((x) => x !== el);
    });

    document.body.appendChild(el);
    this.activeElements.push(el);
  }

  private async capture(spot: HiddenCreatureSpot): Promise<boolean> {
    const token = this.pageLoadToken;
    let reply: FindReply;
    try {
      reply = await firstValueFrom(
        this.http.post<FindReply>(this.bootstrap.siteUrl('/api/hidden-creatures/find'), { spot: spot.id }),
      );
    } catch {
      if (token === this.pageLoadToken) {
        this.showToast($localize`:@@common.error:Une erreur est survenue.`, '', '');
      }
      return false;
    }
    if (token !== this.pageLoadToken) return false;

    const accountFound = Array.isArray(reply.found) ? reply.found : null;
    const isNew = accountFound ? !!reply.new : this.markLocalFound(spot.id);
    if (accountFound) this.markLocalFound(spot.id, accountFound);

    const count = accountFound ? accountFound.length : this.localFoundIds().length;
    const name = spot.creature.name || spot.creature.id;
    let message = isNew
      ? $localize`:@@creatures.found:Trouvé : ${name}:name: ! ${count}:count:/${this.allSpotCount}:total:`
      : $localize`:@@creatures.foundAgain:${name}:name:, déjà trouvé (${count}:count:/${this.allSpotCount}:total:)`;

    if (reply.code) {
      message += ` ${$localize`:@@creatures.code:· Code : ${reply.code}:code:`}`;
      if (!this.bootstrap.user()) {
        message += ` ${$localize`:@@creatures.loginHint:Connecte-toi pour qu’il compte.`}`;
      }
      this.showToast(message, $localize`:@@creatures.copy:Copier`, reply.code);
    } else {
      this.showToast(message, '', '');
    }
    return true;
  }

  private clearPageState(): void {
    this.pendingScrollSpots = [];
    this.scrollListenerCleanup?.();
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups = [];
    for (const el of this.activeElements) el.remove();
    this.activeElements = [];
  }

  private ensureCottonFallLoaded(): Promise<boolean> {
    if (typeof customElements !== 'undefined' && customElements.get('cotton-fall')) {
      return Promise.resolve(true);
    }
    if (cottonFallLoadPromise) return cottonFallLoadPromise;
    cottonFallLoadPromise = new Promise<boolean>((resolve) => {
      const script = document.createElement('script');
      script.src = this.bootstrap.siteUrl('/features/hidden-creatures/assets/cotton-fall.js');
      script.async = true;
      script.onload = () => {
        const ok = typeof customElements !== 'undefined' && !!customElements.get('cotton-fall');
        if (!ok) {
          cottonFallLoadPromise = null;
          script.remove();
        }
        resolve(ok);
      };
      script.onerror = () => {
        cottonFallLoadPromise = null;
        script.remove();
        resolve(false);
      };
      document.head.appendChild(script);
    });
    return cottonFallLoadPromise;
  }

  private extractSlug(url: string): string {
    const publicUrl = toSiteUrl(url);
    const clean = publicUrl.split('?')[0]?.split('#')[0] ?? '/';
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
      this.hideToast();
    }, code ? 12000 : 4000);
  }

  private hideToast(): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.toastMessage.set('');
    this.toastAction.set('');
    this.lastCode = '';
  }
}
