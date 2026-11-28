import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, OnDestroy, OnInit, effect, inject, signal, untracked, viewChild } from '@angular/core';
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
  private videoTimers: ReturnType<typeof setTimeout>[] = [];
  private boundRoot: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const el = this.rootEl()?.nativeElement;
      const d = this.data();
      if (!el || !d || el === this.boundRoot) return;
      this.boundRoot = el;
      untracked(() => this.bindInteractions(el));
    });
  }

  ngOnInit(): void {
    this.ensureStylesheet();
    void this.load();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.styleLink?.remove();
    for (const t of this.videoTimers) clearTimeout(t);
    this.videoTimers = [];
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

  private bindInteractions(root: HTMLElement): void {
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

    // Wire format chip tabs inside `#discover-formats`.
    const formats = root.querySelector<HTMLElement>('#discover-formats');
    if (formats) {
      const fTabs = Array.from(formats.querySelectorAll<HTMLButtonElement>('[role=tab]'));
      const fPanels = Array.from(formats.querySelectorAll<HTMLElement>('[role=tabpanel]'));
      const activateFormat = (slug: string) => {
        for (const t of fTabs) {
          const on = t.dataset['format'] === slug;
          t.setAttribute('aria-selected', on ? 'true' : 'false');
          t.tabIndex = on ? 0 : -1;
        }
        for (const p of fPanels) {
          p.hidden = p.dataset['format'] !== slug;
        }
      };
      for (const t of fTabs) {
        t.addEventListener('click', () => {
          const slug = t.dataset['format'];
          if (slug) activateFormat(slug);
        });
      }
      const fm = /^#decks-([a-z_]+)$/.exec(this.doc.defaultView?.location.hash ?? '');
      if (fm && fPanels.some((p) => p.dataset['format'] === fm[1])) {
        activateFormat(fm[1]);
      }
    }

    // Wire gameplay day-phase loop & cues.
    const video = root.querySelector<HTMLVideoElement>('.discover-visual__video');
    if (video) {
      const win = this.doc.defaultView;
      if (win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        video.removeAttribute('autoplay');
        video.pause();
        video.controls = false;
      } else {
        const marks = (video.getAttribute('data-phases') ?? '')
          .split(',')
          .map((m) => {
            const [k, a] = m.split(':');
            return { key: k, at: Number.parseFloat(a) };
          })
          .filter((m) => m.key && !Number.isNaN(m.at));
        const items = new Map<string, Element>();
        root.querySelectorAll('.discover-day__item[data-phase]').forEach((li) => {
          const ph = li.getAttribute('data-phase');
          if (ph) items.set(ph, li);
        });
        const cuesEl = root.querySelector('.discover-visual__cues');
        const starts = (video.getAttribute('data-cues') ?? '').split(',').map(Number.parseFloat);
        const lines = cuesEl ? Array.from(cuesEl.children) : [];
        if (lines.length && cuesEl) cuesEl.classList.add('is-live');
        let line = -1;
        let current: string | null = null;
        let holding = false;
        const rate = Number.parseFloat(video.getAttribute('data-rate') ?? '1') || 1;
        const holdStart = (Number.parseFloat(video.getAttribute('data-hold-start') ?? '0') || 0) * 1000;
        const holdEnd = (Number.parseFloat(video.getAttribute('data-hold-end') ?? '0') || 0) * 1000;

        const update = () => {
          if (holding) return;
          let n = -1;
          for (let j = 0; j < starts.length; j++) if (video.currentTime >= starts[j]) n = j;
          if (n !== line) {
            if (lines[line]) lines[line].removeAttribute('data-active');
            if (lines[n]) lines[n].setAttribute('data-active', '');
            root.querySelectorAll('.discover-day__cue').forEach((c) => {
              if (Number.parseInt(c.getAttribute('data-cue') ?? '0', 10) === n + 1) c.setAttribute('data-active', '');
              else c.removeAttribute('data-active');
            });
            line = n;
          }
          let key: string | null = null;
          for (const mk of marks) if (video.currentTime >= mk.at) key = mk.key;
          if (key === current) return;
          if (current) items.get(current)?.removeAttribute('aria-current');
          if (key) items.get(key)?.setAttribute('aria-current', 'step');
          current = key;
        };

        const clearState = () => {
          if (current) items.get(current)?.removeAttribute('aria-current');
          if (lines[line]) lines[line].removeAttribute('data-active');
          root.querySelectorAll('.discover-day__cue').forEach((c) => c.removeAttribute('data-active'));
          current = null;
          line = -1;
        };

        const restart = () => {
          holding = true;
          video.currentTime = 0;
          clearState();
          this.videoTimers.push(
            setTimeout(() => {
              if (this.destroyRef.destroyed) return;
              holding = false;
              update();
              video.playbackRate = rate;
              void video.play().catch(() => undefined);
            }, holdStart),
          );
        };

        video.muted = true;
        video.playsInline = true;
        video.loop = false;
        video.playbackRate = rate;
        video.addEventListener('timeupdate', update);
        video.addEventListener('ended', () => {
          this.videoTimers.push(setTimeout(restart, holdEnd));
        });
        video.pause();
        restart();
      }
    }
  }
}
