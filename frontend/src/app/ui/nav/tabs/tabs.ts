import { CdkMenu, CdkMenuItemRadio, CdkMenuTrigger } from '@angular/cdk/menu';
import { Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, input, model, signal, viewChildren } from '@angular/core';
import { nextId } from '../../fields/value-accessor';
import { AcIcon, type AcIconName } from '../../icon';

export interface AcTab {
  id: string;
  label: string;
  /** Label in the tab row when `maxTabs` is set (the « Plus » menu shows `label`). */
  short?: string;
  /** A number after the label; `null` while it loads (« … », at the width of a three-digit number). */
  count?: number | null;
  /** Icon before the label (Lucide), left out in the shared row of `maxTabs` (room) and in the « Plus » menu. */
  icon?: AcIconName;
  /** Rendered greyed out and non-interactive (e.g. account-only tabs when signed out). */
  disabled?: boolean;
}

/**
 * Tabs: underline or scrolling pills, `ac-tabs` (design-system/css/components/navigation.css).
 * With `maxTabs`, the tabs share the row (`ac-tabs--fill`) and the ones after it go in a « Plus »
 * menu (CDK menu, `ac-menu`); the « Plus » tab shows the picked one.
 */
@Component({
  selector: 'ac-tabs',
  imports: [AcIcon, CdkMenuTrigger, CdkMenu, CdkMenuItemRadio],
  host: {
    role: 'tablist',
    class: 'ac-tabs',
    '[attr.aria-label]': 'ariaLabel() || null',
    '[class.ac-tabs--underline]': "appearance() === 'underline'",
    '[class.ac-tabs--pill]': "appearance() === 'pill'",
    '[class.ac-tabs--fill]': 'maxTabs() !== null',
    '[class.has-scroll-start]': 'canScrollStart()',
    '[class.has-scroll-end]': 'canScrollEnd()',
    '(scroll)': 'updateScrollHints()',
  },
  templateUrl: './tabs.html',
  styleUrl: './tabs.scss',
})
export class AcTabs {
  private readonly hostEl = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);
  readonly tabs = input<AcTab[]>([]);
  readonly active = model<string>('');
  readonly appearance = input<'underline' | 'pill'>('underline');
  readonly ariaLabel = input('');
  /** Tabs shown in the row; the others go in the « Plus » menu. */
  readonly maxTabs = input<number | null>(null);
  readonly moreLabel = input($localize`:@@ui.tabs.more:Plus`);
  protected readonly idPrefix = nextId('ac-tab');
  protected readonly canScrollStart = signal(false);
  protected readonly canScrollEnd = signal(false);
  /** By reference: in the embed the tabs live in a shadow root, out of `document.getElementById`'s reach. */
  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('tab');

  constructor() {
    afterRenderEffect(() => {
      this.tabs();
      this.appearance();
      this.maxTabs();
      this.updateScrollHints();
    });
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.updateScrollHints());
      ro.observe(this.hostEl.nativeElement);
      this.destroyRef.onDestroy(() => ro.disconnect());
    }
  }

  protected updateScrollHints(): void {
    const el = this.hostEl.nativeElement;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 1) {
      this.canScrollStart.set(false);
      this.canScrollEnd.set(false);
      return;
    }
    this.canScrollStart.set(el.scrollLeft > 1);
    this.canScrollEnd.set(el.scrollLeft < maxScroll - 1);
  }

  protected readonly shown = computed(() => {
    const max = this.maxTabs();
    const all = this.tabs();
    return max === null || all.length <= max ? all : all.slice(0, max);
  });
  protected readonly overflow = computed(() => this.tabs().slice(this.shown().length));
  protected readonly picked = computed(() => this.overflow().find((t) => t.id === this.active()) ?? null);
  protected readonly short = computed(() => this.maxTabs() !== null);
  protected readonly focusableIndex = computed(() => {
    const shown = this.shown();
    const active = this.active();
    const activeIdx = shown.findIndex((t) => t.id === active && !t.disabled);
    if (activeIdx !== -1) return activeIdx;
    const picked = this.picked();
    if (picked && !picked.disabled) return shown.length;
    const firstEnabled = shown.findIndex((t) => !t.disabled);
    if (firstEnabled !== -1) return firstEnabled;
    return this.overflow().some((t) => !t.disabled) ? shown.length : -1;
  });

  /** Arrow keys from the button at `from`: a tab becomes active (skipping disabled tabs), the « Plus » tab only takes the focus. */
  step(from: number, delta: number, event?: Event): void {
    event?.preventDefault();
    const shown = this.shown();
    const hasOverflow = this.overflow().length > 0;
    const count = shown.length + (hasOverflow ? 1 : 0);
    if (!count) return;
    for (let i = 1; i <= count; i++) {
      const n = (from + delta * i + count * count) % count;
      if (n < shown.length) {
        if (shown[n].disabled) continue;
        this.active.set(shown[n].id);
      }
      this.buttons()[n]?.nativeElement.focus();
      return;
    }
  }

  /** Home / End: jump to the first or last enabled tab in the row. */
  jump(edge: 'first' | 'last', event?: Event): void {
    event?.preventDefault();
    const shown = this.shown();
    const hasOverflow = this.overflow().length > 0;
    if (edge === 'first') {
      const first = shown.findIndex((t) => !t.disabled);
      if (first !== -1) {
        this.active.set(shown[first].id);
        this.buttons()[first]?.nativeElement.focus();
      } else if (hasOverflow) {
        this.buttons()[shown.length]?.nativeElement.focus();
      }
      return;
    }
    if (hasOverflow) {
      this.buttons()[shown.length]?.nativeElement.focus();
      return;
    }
    for (let i = shown.length - 1; i >= 0; i--) {
      if (!shown[i].disabled) {
        this.active.set(shown[i].id);
        this.buttons()[i]?.nativeElement.focus();
        return;
      }
    }
  }
}
