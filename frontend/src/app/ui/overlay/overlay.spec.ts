import { Dialog } from '@angular/cdk/dialog';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterLink, provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcBreakpointService } from '../layout.services';
import { AcOverlayRef, AcOverlayService } from './overlay';

@Component({ selector: 'ac-test-content', template: '<p>content</p>' })
class TestContent {}

@Component({ selector: 'ac-test-input-content', template: '<input class="ov-input" type="text" />' })
class TestInputContent {}

@Component({
  selector: 'ac-test-link-content',
  imports: [RouterLink],
  template: '<a class="nav-link" routerLink="/pages/card" [queryParams]="{ ref: \'ALT_1\' }" [replaceUrl]="true">Detail</a>',
})
class TestLinkContent {}

@Component({ selector: 'ac-dummy-card-page', template: '<p>card</p>' })
class DummyCardPage {}

describe('AcOverlayRef close guard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });
  function open(): { ref: AcOverlayRef; closed: () => boolean } {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const ref = TestBed.inject(AcOverlayService).open(TestContent, { title: 'Test' });
    TestBed.tick();
    let closed = false;
    ref.dialogRef = { close: () => (closed = true) };
    return { ref, closed: () => closed };
  }

  it('keeps the window open on a close by the user while the guard says no', () => {
    const { ref, closed } = open();
    let allow = false;
    ref.closeGuard.set(() => allow);
    expect(ref.dismiss()).toBe(false);
    expect(closed()).toBe(false);
    allow = true;
    expect(ref.dismiss()).toBe(true);
    expect(closed()).toBe(true);
  });

  it('close() ignores the guard', () => {
    const { ref, closed } = open();
    ref.closeGuard.set(() => false);
    ref.close();
    expect(closed()).toBe(true);
  });

  it('closes on RouterLink navigation without rewinding history via history.go', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'pages/card', component: DummyCardPage }])],
    });
    const overlay = TestBed.inject(AcOverlayService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');

    const goSpy = vi.spyOn(history, 'go').mockImplementation(() => undefined);
    overlay.open(TestLinkContent, { title: 'Test' });
    TestBed.tick();

    expect(overlay.openCount).toBe(1);
    const link = document.querySelector('a.nav-link') as HTMLAnchorElement;
    expect(link).toBeTruthy();

    link.click();
    await new Promise((r) => setTimeout(r, 0));
    TestBed.tick();

    expect(goSpy).not.toHaveBeenCalled();
    expect(overlay.openCount).toBe(0);
    expect(router.url).toBe('/pages/card?ref=ALT_1');
  });

  it('sets aria-modal="true" on the dialog container', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const overlay = TestBed.inject(AcOverlayService);
    overlay.open(TestContent, { title: 'Modal test' });
    TestBed.tick();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
  });

  it('evaluates closeGuard from top step down to root on root.dismiss() / backdrop / header close', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const overlay = TestBed.inject(AcOverlayService);
    const root = overlay.open(TestContent, { title: 'Root' });
    const step = root.openStep(TestContent, { title: 'Step' });
    TestBed.tick();

    const order: string[] = [];
    let allowStep = false;
    let allowRoot = false;
    step.closeGuard.set(() => {
      order.push('step');
      return allowStep;
    });
    root.closeGuard.set(() => {
      order.push('root');
      return allowRoot;
    });

    expect(root.dismiss()).toBe(false);
    expect(order).toEqual(['step']);
    expect(overlay.openCount).toBe(2);

    order.length = 0;
    allowStep = true;
    expect(root.dismiss()).toBe(false);
    expect(order).toEqual(['step', 'root']);
    expect(overlay.openCount).toBe(2);

    order.length = 0;
    allowRoot = true;
    vi.spyOn(history, 'go').mockImplementation(() => undefined);
    expect(root.dismiss()).toBe(true);
    expect(order).toEqual(['step', 'root']);
    expect(overlay.openCount).toBe(0);
  });

  it('rewinds stacked history entries once in closeAll() and notifies in stack order', () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      const overlay = TestBed.inject(AcOverlayService);
      const a = overlay.open(TestContent, { title: 'A' });
      const b = overlay.open(TestContent, { title: 'B' });
      TestBed.tick();

      const closedOrder: string[] = [];
      a.afterClosed.subscribe(() => closedOrder.push('A'));
      b.afterClosed.subscribe(() => closedOrder.push('B'));

      const goSpy = vi.spyOn(history, 'go').mockImplementation(() => undefined);
      overlay.closeAll();

      expect(goSpy).toHaveBeenCalledTimes(1);
      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(closedOrder).toEqual([]);

      window.dispatchEvent(new PopStateEvent('popstate'));
      vi.advanceTimersByTime(0);
      expect(closedOrder).toEqual(['B', 'A']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes open overlays when deck query identity changes under SiteUrlSerializer URLs', async () => {
    const { SiteUrlSerializer } = await import('../../core/router/site-url.serializer');
    const { UrlSerializer } = await import('@angular/router');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'pages/decks/:id/edit', component: DummyCardPage }]),
        { provide: UrlSerializer, useClass: SiteUrlSerializer },
      ],
    });
    const overlay = TestBed.inject(AcOverlayService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/pages/deckbuilder?id=deck-a');

    vi.spyOn(history, 'go').mockImplementation(() => undefined);
    overlay.open(TestContent, { title: 'Deck overlay' });
    TestBed.tick();
    expect(overlay.openCount).toBe(1);

    await router.navigateByUrl('/pages/deckbuilder?id=deck-b');
    expect(overlay.openCount).toBe(0);
  });

  it('removes window popstate listener on injector destroy', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    TestBed.inject(AcOverlayService);
    TestBed.resetTestingModule();
    expect(removeSpy).toHaveBeenCalledWith('popstate', expect.any(Function));
  });

  it('renders ref.description() and links aria-describedby on compact sheet and fullscreen modes (WNC-082)', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AcBreakpointService, useValue: { narrow: signal(true), landscape: signal(false) } }],
    });
    const overlay = TestBed.inject(AcOverlayService);
    const ref = overlay.open(TestContent, { title: 'Héros', compact: 'sheet' });
    ref.description.set('Le héros détermine votre faction.');
    TestBed.tick();

    const desc = document.querySelector('ac-overlay-container.ac-overlay--sheet .desc') as HTMLElement | null;
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement | null;
    expect(desc?.textContent?.trim()).toBe('Le héros détermine votre faction.');
    expect(desc?.id).toBeTruthy();
    expect(dialog?.getAttribute('aria-describedby')).toBe(desc?.id);

    ref.description.set('');
    TestBed.tick();
    expect(document.querySelector('ac-overlay-container.ac-overlay--sheet .desc')).toBeNull();
    expect(dialog?.getAttribute('aria-describedby')).toBeNull();

    vi.spyOn(history, 'go').mockImplementation(() => undefined);
    ref.close();
  });

  it.each([
    ['a centered window by default', undefined, 'dialog', '100dvh', false],
    ['a panel on the right edge', 'side', 'drawer', '100dvh', true],
    ['the whole window', 'fullscreen', 'fullscreen', '100dvh', true],
  ] as const)('opens, on a phone in landscape, %s', (_name, landscape, mode, height, full) => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const bp = TestBed.inject(AcBreakpointService);
    bp.setWidth(844);
    bp.setHeight(390);
    TestBed.inject(AcOverlayService).open(TestContent, { title: 'Test', landscape });
    TestBed.tick();

    const pane = document.querySelector<HTMLElement>('.cdk-overlay-pane.ac-overlay-pane');
    expect(pane?.classList).toContain(`ac-overlay-pane--${mode}`);
    expect((pane?.style.height ?? '').includes(height)).toBe(full);
    expect(document.querySelectorAll('ac-overlay-container .head .icon-btn')).toHaveLength(1);
  });

  it('keeps the centered window of a tablet when `landscape` is set', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const bp = TestBed.inject(AcBreakpointService);
    bp.setWidth(1024);
    bp.setHeight(768);
    TestBed.inject(AcOverlayService).open(TestContent, { title: 'Test', landscape: 'side' });
    TestBed.tick();
    expect(document.querySelector('.ac-overlay-pane--dialog')).not.toBeNull();
  });

  it('closes stacked upper root dialogs when a lower root overlay is closed (NUB-006)', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const overlay = TestBed.inject(AcOverlayService);
    vi.spyOn(history, 'go').mockImplementation(() => undefined);

    const lower = overlay.open(TestContent, { title: 'Lower' });
    const upper = overlay.open(TestContent, { title: 'Upper' });
    TestBed.tick();
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(2);

    const upperClosed = vi.fn();
    upper.afterClosed.subscribe(upperClosed);

    lower.close();
    TestBed.tick();

    expect(overlay.openCount).toBe(0);
    expect(upperClosed).toHaveBeenCalledTimes(1);
    expect(upperClosed).toHaveBeenCalledWith(undefined);
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(0);
  });

  it('closes open overlays on same-path query-param navigation (/pages/card?ref=A -> ?ref=B) but keeps open on fragment change (V-L7)', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'pages/card', component: DummyCardPage }])],
    });
    const overlay = TestBed.inject(AcOverlayService);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/pages/card?ref=ALT_1');

    vi.spyOn(history, 'go').mockImplementation(() => undefined);
    overlay.open(TestContent, { title: 'Card overlay' });
    TestBed.tick();
    expect(overlay.openCount).toBe(1);

    await router.navigateByUrl('/pages/card?ref=ALT_1#rules');
    expect(overlay.openCount).toBe(1);

    await router.navigateByUrl('/pages/card?ref=ALT_2');
    expect(overlay.openCount).toBe(0);
  });

  it('blurs a focused text field instead of closing on backdrop tap or Back while the touch keyboard is visible', () => {
    const vv = new EventTarget() as EventTarget & { height: number; offsetTop: number; scale: number };
    Object.assign(vv, { height: 500, offsetTop: 0, scale: 1 });
    const prevVv = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);

    try {
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      const overlay = TestBed.inject(AcOverlayService);
      vi.spyOn(history, 'go').mockImplementation(() => undefined);

      const ref = overlay.open(TestInputContent, { title: 'Input test' });
      TestBed.tick();

      const input = document.querySelector<HTMLInputElement>('input.ov-input')!;
      expect(input).toBeTruthy();

      // Backdrop tap while keyboard is visible blurs the field and keeps the overlay open.
      input.focus();
      expect(document.activeElement).toBe(input);
      const backdrop = document.querySelector<HTMLElement>('.ac-overlay-backdrop')!;
      backdrop.click();
      TestBed.tick();
      expect(document.activeElement).not.toBe(input);
      expect(overlay.openCount).toBe(1);

      // Popstate (Android Back) while keyboard is visible also blurs only and re-pushes history state.
      input.focus();
      expect(document.activeElement).toBe(input);
      const pushSpy = vi.spyOn(history, 'pushState');
      history.replaceState({}, '');
      window.dispatchEvent(new PopStateEvent('popstate'));
      TestBed.tick();
      expect(document.activeElement).not.toBe(input);
      expect(overlay.openCount).toBe(1);
      expect(pushSpy).toHaveBeenCalledWith(expect.objectContaining({ acOverlay: 1 }), '');

      // Once the keyboard is no longer visible, backdrop tap dismisses the overlay.
      vv.height = 800;
      vv.dispatchEvent(new Event('resize'));
      backdrop.click();
      TestBed.tick();
      expect(overlay.openCount).toBe(0);
      ref.close();
    } finally {
      if (prevVv) Object.defineProperty(window, 'visualViewport', prevVv);
      else delete (window as { visualViewport?: unknown }).visualViewport;
    }
  });
});

describe('AcOverlayService history entry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('is pushed before the dialog locks the page scroll, so that closing finds the scroll back', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const push = vi.spyOn(history, 'pushState');
    const open = vi.spyOn(TestBed.inject(Dialog), 'open');
    const ref = TestBed.inject(AcOverlayService).open(TestContent, { title: 'Test' });
    expect(push).toHaveBeenCalledOnce();
    expect(push.mock.invocationCallOrder[0]).toBeLessThan(open.mock.invocationCallOrder[0]);
    ref.close();
  });
});
