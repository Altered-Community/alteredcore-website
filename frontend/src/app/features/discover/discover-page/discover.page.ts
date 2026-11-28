import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, OnDestroy, OnInit, inject, signal, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { SiteApiService, type SiteDiscoverPayload } from '../../../core/site-api/site-api.service';
import { AcIcon } from '../../../ui/icon';
import { AcRichContent } from '../../../ui/rich-content/rich-content';

@Component({
  selector: 'app-discover-page',
  imports: [RouterLink, AcIcon, AcRichContent],
  templateUrl: './discover.page.html',
  styleUrl: './discover.page.scss',
})
export class DiscoverPage implements OnInit, OnDestroy {
  private readonly api = inject(SiteApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly title = inject(Title);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly rootEl = viewChild<ElementRef<HTMLElement>>('root');

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly tocOpen = signal(false);
  protected readonly activeSection = signal('world');
  protected readonly data = signal<SiteDiscoverPayload | null>(null);

  private styleLink: HTMLLinkElement | null = null;
  private observer: IntersectionObserver | null = null;

  ngOnInit(): void {
    this.ensureStylesheet();
    void this.load();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.styleLink?.remove();
  }

  private ensureStylesheet(): void {
    const id = 'ac-discover-css';
    if (this.doc.getElementById(id)) return;
    const link = this.doc.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = this.bootstrap.siteUrl('/css/discover.css');
    this.doc.head.appendChild(link);
    this.styleLink = link;
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(false);
    try {
      const res = await this.api.getDiscover();
      this.data.set(res);
      if (res.metaTitle) {
        this.title.setTitle(`${res.metaTitle} — ${this.bootstrap.siteName()}`);
      }
      queueMicrotask(() => {
        if (!this.destroyRef.destroyed) {
          this.bindInteractions();
        }
      });
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected toggleToc(): void {
    this.tocOpen.update((v) => !v);
  }

  protected scrollToSection(id: string, event: Event): void {
    event.preventDefault();
    this.tocOpen.set(false);
    this.activeSection.set(id);
    this.doc.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private bindInteractions(): void {
    const root = this.rootEl()?.nativeElement;
    if (!root) return;

    this.observer?.disconnect();
    const sections = Array.from(root.querySelectorAll<HTMLElement>('.discover-section[id]'));
    if (sections.length && 'IntersectionObserver' in (this.doc.defaultView ?? {})) {
      const visible: Record<string, boolean> = {};
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) visible[e.target.id] = e.isIntersecting;
          for (const s of sections) {
            if (visible[s.id]) {
              this.activeSection.set(s.id);
              break;
            }
          }
        },
        { rootMargin: '-25% 0px -60% 0px' },
      );
      for (const s of sections) this.observer.observe(s);
    }

    // Wire faction chip tabs inside `#discover-world` rendered from CMS section HTML.
    const world = root.querySelector<HTMLElement>('#discover-world');
    if (world) {
      const tabs = Array.from(world.querySelectorAll<HTMLButtonElement>('.discover-chip[role=tab]'));
      const panels = Array.from(world.querySelectorAll<HTMLElement>('.discover-faction[role=tabpanel]'));
      const activate = (faction: string) => {
        for (const t of tabs) {
          const active = t.dataset['faction'] === faction;
          t.setAttribute('aria-selected', active ? 'true' : 'false');
          t.tabIndex = active ? 0 : -1;
        }
        for (const p of panels) {
          const active = p.dataset['faction'] === faction;
          p.hidden = !active;
        }
      };
      for (const t of tabs) {
        t.addEventListener('click', () => {
          const f = t.dataset['faction'];
          if (f) activate(f);
        });
      }
      const m = /^#world-([a-z]+)$/.exec(this.doc.defaultView?.location.hash ?? '');
      if (m && panels.some((p) => p.dataset['faction'] === m[1])) {
        activate(m[1]);
      }
    }
  }
}
