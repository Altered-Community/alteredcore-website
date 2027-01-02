import { DOCUMENT, NgComponentOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  type Type,
  afterRenderEffect,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { RULES_OBSERVED_IDS, getRulesTocSections, type RulesPhaseIcon } from '../rules-toc';

@Component({
  selector: 'app-rules-page',
  imports: [NgComponentOutlet, AcButton, AcIcon],
  templateUrl: './rules.page.html',
  styleUrl: './rules.page.scss',
})
export class RulesPage implements OnDestroy {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly doc = inject(DOCUMENT);

  private readonly contentEl = viewChild<ElementRef<HTMLElement>>('contentRoot');

  protected readonly tocLabel = $localize`:@@rules.toc.label:Sommaire`;
  protected readonly sections = getRulesTocSections();
  protected readonly tocOpen = signal(false);
  protected readonly activeSection = signal<string>(RULES_OBSERVED_IDS[0]);
  protected readonly contentComponent = signal<Type<unknown> | null>(null);
  protected readonly loading = signal(true);

  protected readonly showFallbackNotice = computed(() => {
    const lang = this.bootstrap.lang();
    return lang !== 'fr' && lang !== 'en';
  });
  protected readonly symbolUrl = computed(() => `${this.bootstrap.cdnUrl()}/marketing/altered/altered-symbol-color.png`);

  private observer: IntersectionObserver | null = null;
  private loadToken = 0;
  private initialHashHandled = false;
  private destroyed = false;

  private readonly onHashChange = (): void => {
    const id = this.hashId();
    if (!id) return;
    this.activeSection.set(id);
    this.doc.getElementById(id)?.scrollIntoView();
  };

  constructor() {
    this.doc.defaultView?.addEventListener('hashchange', this.onHashChange);

    effect(() => {
      const lang = this.bootstrap.lang();
      void this.loadContent(lang === 'fr' ? 'fr' : 'en');
    });

    afterRenderEffect(() => {
      const cmp = this.contentComponent();
      const root = this.contentEl()?.nativeElement;
      if (!cmp || !root) return;
      this.setupIntersectionObserver(root);
      if (!this.initialHashHandled) {
        this.initialHashHandled = true;
        const id = this.hashId();
        if (id) {
          this.activeSection.set(id);
          this.doc.getElementById(id)?.scrollIntoView();
        }
      }
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.loadToken++;
    this.observer?.disconnect();
    this.observer = null;
    this.doc.defaultView?.removeEventListener('hashchange', this.onHashChange);
  }

  protected phaseIconSrc(icon: RulesPhaseIcon): string {
    return `${this.bootstrap.cdnUrl()}/bga/icons/${icon}.png`;
  }

  protected toggleToc(): void {
    this.tocOpen.update((open) => !open);
  }

  protected onTocClick(id: string): void {
    this.tocOpen.set(false);
    this.activeSection.set(id);
  }

  protected scrollToTop(): void {
    const win = this.doc.defaultView;
    if (!win) return;
    const reduced = !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    win.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  }

  private async loadContent(lang: 'fr' | 'en'): Promise<void> {
    const token = ++this.loadToken;
    this.loading.set(true);
    this.observer?.disconnect();
    this.observer = null;
    try {
      const cmp: Type<unknown> =
        lang === 'fr'
          ? (await import('../content/rules-fr.content')).RulesFrContent
          : (await import('../content/rules-en.content')).RulesEnContent;
      if (this.destroyed || token !== this.loadToken) return;
      this.contentComponent.set(cmp);
    } finally {
      if (!this.destroyed && token === this.loadToken) {
        this.loading.set(false);
      }
    }
  }

  private hashId(): string | null {
    const raw = this.doc.defaultView?.location.hash ?? '';
    if (!raw.startsWith('#') || raw.length < 2) return null;
    try {
      return decodeURIComponent(raw.slice(1));
    } catch {
      return raw.slice(1);
    }
  }

  private setupIntersectionObserver(root: HTMLElement): void {
    this.observer?.disconnect();
    this.observer = null;
    const win = this.doc.defaultView;
    const IO = win?.IntersectionObserver ?? (typeof IntersectionObserver === 'function' ? IntersectionObserver : undefined);
    if (!IO) return;

    const idSet = new Set<string>(RULES_OBSERVED_IDS);
    const headings = Array.from(root.querySelectorAll<HTMLElement>('section[id], h3[id]')).filter((el) => idSet.has(el.id));
    if (!headings.length) return;

    // Observe each Day phase's enclosing `.rule-block` (falling back to the heading itself) so
    // the sub-item remains active while scrolling through the entire phase, not just the <h3>.
    const observed: { id: string; el: HTMLElement }[] = [];
    const idByElement = new Map<Element, string>();
    for (const heading of headings) {
      const target = heading.tagName === 'H3' ? (heading.closest<HTMLElement>('.rule-block') ?? heading) : heading;
      if (!idByElement.has(target)) {
        idByElement.set(target, heading.id);
        observed.push({ id: heading.id, el: target });
      }
    }

    const visible = new Set<string>();
    this.observer = new IO(
      (entries) => {
        for (const e of entries) {
          const id = idByElement.get(e.target);
          if (!id) continue;
          if (e.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        const active = observed.filter((o) => visible.has(o.id));
        if (!active.length) return;
        // Prefer the most specific intersecting target so child `#phase-*` blocks take precedence
        // over their wrapping `<section id="jour">`.
        const leaf = active.find(
          (candidate) => !active.some((other) => other !== candidate && candidate.el.contains(other.el)),
        );
        if (leaf) {
          this.activeSection.set(leaf.id);
        }
      },
      { rootMargin: '-76px 0px -65% 0px' },
    );
    for (const { el } of observed) {
      this.observer.observe(el);
    }
  }
}
