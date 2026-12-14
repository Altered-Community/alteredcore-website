import { Dialog, DIALOG_DATA } from '@angular/cdk/dialog';
import { Overlay, OverlayContainer } from '@angular/cdk/overlay';
import { _getFocusedElementPierceShadowDom } from '@angular/cdk/platform';
import { Service, InjectionToken, Injector, inject, signal, type Type } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { Subject, filter, type Observable } from 'rxjs';
import { AcBreakpointService } from '../layout.services';
import { AcOverlayContainer } from './overlay-container/overlay-container';
import { KeyboardInsetTracker } from './keyboard-inset';

export interface AcOverlayConfig<D = unknown> {
  title: string;
  subtitle?: string;
  data?: D;
  /** Centered window width at ≥ 768 px. */
  width?: number;
  /** Window height at ≥ 768 px: fit content (default, max 90dvh / 900 px) or fill the viewport minus 40 px margins. */
  height?: 'auto' | 'fill';
  /** Compact presentation: bottom sheet (default) or full screen page. */
  compact?: 'sheet' | 'fullscreen';
  /** Leading control in compact full-screen / nested views. */
  leading?: 'close' | 'back';
  /** Sheet height: fit content (default) or full (top at 48 px). */
  sheetHeight?: 'auto' | 'full';
  ariaLabel?: string;
  /** No window: the content alone over the backdrop, centered at every width (the title is read by screen readers only). */
  bare?: boolean;
}

/** A step shown in place of the current content, in the same window / sheet (no stacked overlay). */
export interface AcStepConfig<D = unknown> {
  title: string;
  subtitle?: string;
  data?: D;
}

/** One view of an overlay window: the root content, then any steps opened on top of it. */
export interface AcOverlayView {
  component: Type<unknown>;
  ref: AcOverlayRef;
  injector: Injector;
}

export interface AcHeaderAction {
  label: string;
  run: () => void;
}

/** Handle given to overlay content (inject `AcOverlayRef`). */
export class AcOverlayRef<R = unknown, D = unknown> {
  readonly title = signal('');
  readonly subtitle = signal('');
  /** Line under the title (e.g. « Le héros détermine votre faction… »). */
  readonly description = signal('');
  readonly headerAction = signal<AcHeaderAction | null>(null);
  readonly leading = signal<'close' | 'back'>('close');
  /** When set, the leading back arrow calls this instead of closing. */
  readonly back = signal<(() => void) | null>(null);
  /**
   * Asked before the user closes the window (cross, Escape, backdrop, browser Back); `false` keeps it
   * open. Programmatic `close()` ignores it.
   */
  readonly closeGuard = signal<(() => boolean) | null>(null);
  private readonly closed$ = new Subject<R | undefined>();
  readonly afterClosed: Observable<R | undefined> = this.closed$.asObservable();
  dialogRef?: { close(result?: unknown): void };
  /** Root window only: its views, the last one being displayed. */
  readonly views = signal<AcOverlayView[]>([]);
  /** Set on steps: the window they are shown in. */
  root: AcOverlayRef | null = null;
  /** Internal: provided by AcOverlayService on the root. */
  stepOpener?: (component: Type<unknown>, config: AcStepConfig<unknown>) => AcOverlayRef;

  constructor(readonly data: D) {}

  /** True for a step opened with `openStep()`. */
  get isStep(): boolean {
    return !!this.root;
  }

  /**
   * Replaces the content with `component` in the same window; the leading back arrow (or `close()` from the
   * step) returns to the previous view, which keeps its state. The step result arrives on its `afterClosed`.
   */
  openStep<C, R = unknown, SD = unknown>(component: Type<C>, config: AcStepConfig<SD>): AcOverlayRef<R, SD> {
    const root = this.root ?? this;
    return root.stepOpener!(component, config as AcStepConfig<unknown>) as AcOverlayRef<R, SD>;
  }

  close(result?: R): void {
    this.dialogRef?.close(result);
  }

  /** Close asked by the user: goes through `closeGuard`. Returns whether the window closes. */
  dismiss(): boolean {
    const guard = this.closeGuard();
    if (guard && !guard()) return false;
    this.close();
    return true;
  }

  /** Internal: called once by the service. */
  notifyClosed(result: R | undefined): void {
    this.closed$.next(result);
    this.closed$.complete();
  }
}

export const AC_OVERLAY_CONTENT = new InjectionToken<{ ref: AcOverlayRef; mode: string; fill?: boolean; bare?: boolean; titleId: string }>(
  'AC_OVERLAY_CONTENT',
);

/**
 * Responsive overlay: CDK Dialog as a centered window (≥ 768 px) or, below that, a bottom sheet,
 * or a full screen page. The same content component is used in every presentation.
 */
@Service()
export class AcOverlayService {
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);
  private readonly breakpoints = inject(AcBreakpointService);
  private readonly overlayContainer = inject(OverlayContainer);
  private readonly stack: AcOverlayRef[] = [];
  /** Keeps the sheets and full-screen pages above the on-screen keyboard while an overlay is open. */
  private readonly keyboard = new KeyboardInsetTracker(() => this.overlayContainer.getContainerElement());
  /** Resolves a programmatic close once the history entry pushed on open has been popped. */
  private pendingBack: (() => void) | null = null;
  /**
   * Set just before a `replaceUrl` navigation. The overlay entry is reused by that navigation,
   * so closing must not `history.back()` — that pop would cancel the route change.
   */
  private yieldHistory = false;

  constructor() {
    const router = inject(Router);
    router.events.pipe(filter((e): e is NavigationStart => e instanceof NavigationStart)).subscribe((e) => {
      const path = (url: string) => url.split(/[?#]/)[0];
      if (path(e.url) !== path(router.url)) this.closeAll();
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('popstate', () => {
        if (this.pendingBack) {
          const done = this.pendingBack;
          this.pendingBack = null;
          // The router handles popstate in a macrotask; resolve after it so follow-up navigations win.
          setTimeout(done, 0);
          return;
        }
        const top = this.stack[this.stack.length - 1];
        if (!top || history.state?.acOverlay === this.stack.length) return;
        // Back with the touch keyboard up: it closes the keyboard, the window stays.
        if (this.closeKeyboard()) {
          history.pushState({ ...(history.state ?? {}), acOverlay: this.stack.length }, '');
          return;
        }
        // Kept open by its guard: put back the history entry the Back button popped.
        if (!top.dismiss()) history.pushState({ ...(history.state ?? {}), acOverlay: this.stack.length }, '');
      });
    }
  }

  get openCount(): number {
    return this.stack.length;
  }

  /**
   * The next close keeps the current history entry. Call it immediately before
   * `navigateByUrl(..., { replaceUrl: true })` so the navigation replaces the overlay
   * entry instead of racing a `history.back()`.
   */
  yieldHistoryToNavigation(): void {
    this.yieldHistory = true;
  }

  isOpen(ref: AcOverlayRef): boolean {
    return this.stack.includes(ref);
  }

  open<C, R = unknown, D = unknown>(component: Type<C>, config: AcOverlayConfig<D>): AcOverlayRef<R, D> {
    const compact = this.breakpoints.compact();
    const bare = !!config.bare;
    const mode = compact && !bare ? (config.compact ?? 'sheet') : 'dialog';
    const fill = mode === 'dialog' && config.height === 'fill';
    const ref = new AcOverlayRef<R, D>(config.data as D);
    ref.title.set(config.title);
    ref.subtitle.set(config.subtitle ?? '');
    ref.leading.set(config.leading ?? 'close');

    const titleId = `ac-ov-${Math.random().toString(36).slice(2, 8)}`;
    const injector = Injector.create({
      providers: [
        { provide: AcOverlayRef, useValue: ref },
        { provide: AC_OVERLAY_CONTENT, useValue: { ref, mode, fill, bare, titleId } },
      ],
    });
    ref.views.set([{ component, ref: ref as AcOverlayRef, injector }]);

    const position =
      mode === 'dialog'
        ? this.overlay.position().global().centerHorizontally().centerVertically()
        : mode === 'sheet'
          ? this.overlay.position().global().bottom('0').centerHorizontally()
          : this.overlay.position().global().top('0').left('0');

    // Before the dialog: opening it fixes <html> (scroll lock), the page's scroll is then 0. The browser saves the scroll of
    // the entry being left on pushState and puts it back when the window closes: it has to be the page's real one.
    this.register(ref as AcOverlayRef);
    const dialogRef = this.dialog.open(AcOverlayContainer, {
      injector,
      width:
        mode === 'dialog'
          ? `min(${config.width ?? 520}px, calc(100vw - 32px))`
          : '100vw',
      maxWidth: '100vw',
      // --ac-visible-height: what the on-screen keyboard leaves (KeyboardInsetTracker).
      height:
        mode === 'fullscreen'
          ? 'var(--ac-visible-height, 100dvh)'
          : mode === 'sheet' && config.sheetHeight === 'full'
            ? 'calc(var(--ac-visible-height, 100dvh) - 48px)'
            : undefined,
      positionStrategy: position,
      panelClass: ['ac-overlay-pane', `ac-overlay-pane--${mode}`, ...(fill ? ['ac-overlay-pane--fill'] : []), ...(bare ? ['ac-overlay-pane--bare'] : [])],
      backdropClass: 'ac-overlay-backdrop',
      hasBackdrop: true,
      // Accessible name follows the visible title, which changes with steps.
      ariaLabel: config.ariaLabel,
      ariaLabelledBy: config.ariaLabel ? null : titleId,
      autoFocus: 'dialog',
      restoreFocus: true,
      closeOnNavigation: false,
      // Escape and the backdrop are handled below so that Escape leaves a step first.
      disableClose: true,
    });
    ref.dialogRef = dialogRef;
    ref.stepOpener = (c, cfg) => this.openStep(ref as AcOverlayRef, c, cfg, () => dialogRef.componentInstance);
    // A tap outside with the touch keyboard up closes the keyboard only (the user leaves the field, not the window).
    dialogRef.backdropClick.subscribe(() => this.closeKeyboard() || ref.dismiss());
    dialogRef.keydownEvents.subscribe((e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      ref.views().at(-1)!.ref.dismiss();
    });

    dialogRef.closed.subscribe((result) => {
      this.release(ref as AcOverlayRef, () => ref.notifyClosed(result as R | undefined));
    });
    return ref;
  }

  private openStep(
    root: AcOverlayRef,
    component: Type<unknown>,
    config: AcStepConfig<unknown>,
    container: () => AcOverlayContainer | null,
  ): AcOverlayRef {
    const step = new AcOverlayRef(config.data);
    step.root = root;
    step.title.set(config.title);
    step.subtitle.set(config.subtitle ?? '');
    step.leading.set('back');
    const injector = Injector.create({ providers: [{ provide: AcOverlayRef, useValue: step }], parent: this.injectorOf(root) });
    step.dialogRef = {
      close: (result?: unknown) => {
        const i = root.views().findIndex((v) => v.ref === step);
        if (i === -1) return;
        root.views.update((views) => views.slice(0, i));
        this.release(step, () => step.notifyClosed(result));
      },
    };
    container()?.rememberOpener();
    root.views.update((views) => [...views, { component, ref: step, injector }]);
    this.register(step);
    return step;
  }

  private injectorOf(root: AcOverlayRef): Injector {
    return root.views()[0].injector;
  }

  /** Each open window and step gets a history entry, so the back button (Android / browser) closes the top one first. */
  private register(ref: AcOverlayRef): void {
    this.stack.push(ref);
    this.keyboard.start();
    if (typeof history !== 'undefined') {
      history.pushState({ ...(history.state ?? {}), acOverlay: this.stack.length }, '');
    }
  }

  /** Drops `ref` and the steps above it, rewinds their history entries, then notifies. */
  private release(ref: AcOverlayRef, notify: () => void): void {
    const i = this.stack.indexOf(ref);
    if (i === -1) {
      notify();
      return;
    }
    const removed = this.stack.splice(i);
    if (!this.stack.length) this.keyboard.end();
    removed.slice(1).forEach((r) => r.notifyClosed(undefined));
    const ownsEntry = typeof history !== 'undefined' && history.state?.acOverlay === i + removed.length;
    if (ownsEntry && this.yieldHistory) {
      this.yieldHistory = false;
      notify();
      return;
    }
    this.yieldHistory = false;
    if (ownsEntry) {
      let fired = false;
      const once = () => {
        if (fired) return;
        fired = true;
        notify();
      };
      this.pendingBack = once;
      history.go(-removed.length);
      setTimeout(() => {
        if (this.pendingBack === once) this.pendingBack = null;
        once();
      }, 400);
    } else {
      notify();
    }
  }

  /** The touch keyboard is up for a text field of an overlay: blurs it (the keyboard goes down) and returns true. */
  private closeKeyboard(): boolean {
    if (!this.keyboard.visible) return false;
    const el = _getFocusedElementPierceShadowDom();
    if (!(el instanceof HTMLElement) || !el.matches('input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable]')) return false;
    if (!this.overlayContainer.getContainerElement().contains(el)) return false;
    el.blur();
    return true;
  }

  closeAll(): void {
    [...this.stack].filter((r) => !r.isStep).reverse().forEach((r) => r.close());
  }
}

export { DIALOG_DATA };
