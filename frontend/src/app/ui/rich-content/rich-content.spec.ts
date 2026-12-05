import { DOCUMENT } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, vi } from 'vitest';
import { CardCatalogService } from '../../features/shared/domain/card-catalog.service';
import { AcOverlayService } from '../overlay';
import { RichCardLightboxOverlay } from './rich-card-lightbox';
import { AcRichContent } from './rich-content';
import { needsBlockScope } from './rich-scripts';

@Component({ selector: 'ac-dummy-card-page', template: '<p>card</p>' })
class DummyCardPage {}

describe('AcRichContent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });
  it('replaces inert CMS inline scripts, wraps const/let/class scripts only, and strips legacy shell scripts when executeScripts is true', async () => {
    const docHadOwnBefore = Object.prototype.hasOwnProperty.call(document, 'addEventListener');
    const winHadOwnBefore = Object.prototype.hasOwnProperty.call(window, 'addEventListener');
    const origDocAdd = document.addEventListener;
    const origWinAdd = window.addEventListener;

    TestBed.configureTestingModule({
      imports: [AcRichContent],
      providers: [provideRouter([]), { provide: DOCUMENT, useValue: document }],
    });

    const fixture = TestBed.createComponent(AcRichContent);
    fixture.componentRef.setInput('trusted', true);
    fixture.componentRef.setInput('executeScripts', true);
    fixture.componentRef.setInput(
      'html',
      '<div id="cms-box"></div>' +
        '<script data-cms="const">const localVal = 1; document.getElementById("cms-box").dataset.constRan = String(localVal);</script>' +
        '<script data-cms="fn">function cmsHelper() { return 42; }</script>' +
        '<script src="/js/bootstrap.bundle.min.js"></script>' +
        '<script>window.acPwaConfig = {};</script>' +
        '<script>document.cookie = "alteredcore_consent=1";</script>' +
        '<script>/* Altered-Card-Renderer patch */</script>',
    );
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    const host = fixture.nativeElement as HTMLElement;
    const scripts = Array.from(host.querySelectorAll('script'));
    expect(scripts.length).toBe(2);
    expect(scripts[0].getAttribute('data-cms')).toBe('const');
    expect(scripts[0].textContent).toBe('{\nconst localVal = 1; document.getElementById("cms-box").dataset.constRan = String(localVal);\n}');
    expect(scripts[1].getAttribute('data-cms')).toBe('fn');
    expect(scripts[1].textContent).toBe('function cmsHelper() { return 42; }');

    // addEventListener descriptor/reference must be restored cleanly on both document and window
    expect(Object.prototype.hasOwnProperty.call(document, 'addEventListener')).toBe(docHadOwnBefore);
    expect(Object.prototype.hasOwnProperty.call(window, 'addEventListener')).toBe(winHadOwnBefore);
    expect(document.addEventListener).toBe(origDocAdd);
    expect(window.addEventListener).toBe(origWinAdd);

    fixture.destroy();
    expect(host.querySelectorAll('script').length).toBe(0);
  });

  it('fires elapsed DOMContentLoaded/load callbacks and removes tracked document/window listeners on destroy', async () => {
    TestBed.configureTestingModule({
      imports: [AcRichContent],
      providers: [provideRouter([]), { provide: DOCUMENT, useValue: document }],
    });

    // Note: in real browsers `window === document.defaultView`. Vitest's jsdom environment
    // rewrites `document.defaultView` to `globalThis` while executing `<script>` inside
    // jsdom's vm context, so the script calls `document.defaultView.addEventListener(...)`
    // to exercise the exact Window target that RichScriptRunner patches.
    const fixture = TestBed.createComponent(AcRichContent);
    fixture.componentRef.setInput('trusted', true);
    fixture.componentRef.setInput('executeScripts', true);
    fixture.componentRef.setInput(
      'html',
      '<div id="cms-events-log"></div>' +
        '<script>' +
        '(function() {' +
        '  var log = document.getElementById("cms-events-log");' +
        '  var win = document.defaultView || window;' +
        '  document.addEventListener("DOMContentLoaded", function() { log.textContent += "doc-dcl,"; });' +
        '  win.addEventListener("DOMContentLoaded", function() { log.textContent += "win-dcl,"; });' +
        '  win.addEventListener("load", function() { log.textContent += "win-load,"; });' +
        '  document.addEventListener("ac-test-ping", function() { log.textContent += "doc-ping,"; });' +
        '  win.addEventListener("ac-win-ping", function() { log.textContent += "win-ping,"; });' +
        '})();' +
        '</script>',
    );
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    const logEl = (fixture.nativeElement as HTMLElement).querySelector('#cms-events-log') as HTMLElement;
    const win = document.defaultView ?? window;
    document.dispatchEvent(new Event('ac-test-ping'));
    win.dispatchEvent(new Event('ac-win-ping'));
    expect(logEl.textContent).toContain('doc-dcl,');
    expect(logEl.textContent).toContain('win-dcl,');
    expect(logEl.textContent).toContain('win-load,');
    expect(logEl.textContent).toContain('doc-ping,');
    expect(logEl.textContent).toContain('win-ping,');

    const snapshotBeforeDestroy = logEl.textContent;
    fixture.destroy();
    document.dispatchEvent(new Event('ac-test-ping'));
    win.dispatchEvent(new Event('ac-win-ping'));
    expect(logEl.textContent).toBe(snapshotBeforeDestroy);
  });

  it('needsBlockScope only wraps non-module scripts with top-level const, let, or class', () => {
    expect(needsBlockScope('const x = 1;', '')).toBe(true);
    expect(needsBlockScope('let y = 2;', 'text/javascript')).toBe(true);
    expect(needsBlockScope('class Foo {}', '')).toBe(true);
    expect(needsBlockScope('const x = 1;', 'module')).toBe(false);
    expect(needsBlockScope('function greet() { return 1; }', '')).toBe(false);
    expect(needsBlockScope('var x = 1;', '')).toBe(false);
  });

  it('leaves scripts inert without stripping or replacing them when executeScripts is false', async () => {
    TestBed.configureTestingModule({
      imports: [AcRichContent],
      providers: [provideRouter([]), { provide: DOCUMENT, useValue: document }],
    });

    const fixture = TestBed.createComponent(AcRichContent);
    fixture.componentRef.setInput('trusted', true);
    fixture.componentRef.setInput('executeScripts', false);
    fixture.componentRef.setInput(
      'html',
      '<script data-cms="noop">window.__never = 1;</script><script>window.acPwaConfig = {};</script>',
    );
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('script').length).toBe(2);
  });

  it('opens card embed lightbox on Enter and Space keyboard activation', () => {
    const openSpy = vi.fn();
    TestBed.configureTestingModule({
      imports: [AcRichContent],
      providers: [
        provideRouter([]),
        { provide: DOCUMENT, useValue: document },
        { provide: AcOverlayService, useValue: { open: openSpy } },
      ],
    });

    const fixture = TestBed.createComponent(AcRichContent);
    fixture.componentRef.setInput('trusted', true);
    fixture.componentRef.setInput(
      'html',
      '<span class="altered-card-embed" data-ref="ALT_CORE_B_AX_01_C"><img src="https://cdn.example/c.webp" alt=""></span>',
    );
    fixture.detectChanges();

    const embed = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.altered-card-embed')!;
    expect(embed.getAttribute('tabindex')).toBe('0');
    expect(embed.getAttribute('role')).toBe('button');

    embed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    embed.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(openSpy).toHaveBeenCalledTimes(2);
  });

  it('navigates to card detail without rewinding history when clicking View detail in RichCardLightboxOverlay', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'pages/news', component: DummyCardPage },
          { path: 'pages/card', component: DummyCardPage },
        ]),
        { provide: CardCatalogService, useValue: { byReference: vi.fn() } },
      ],
    });

    const router = TestBed.inject(Router);
    const overlay = TestBed.inject(AcOverlayService);
    await router.navigateByUrl('/pages/news');

    const goSpy = vi.spyOn(history, 'go').mockImplementation(() => undefined);
    overlay.open(RichCardLightboxOverlay, {
      title: 'ALT_CORE_B_AX_01_C',
      width: 400,
      bare: true,
      data: {
        ref: 'ALT_CORE_B_AX_01_C',
        unique: false,
        lang: 'en',
        imgSrc: 'https://cdn.example/c.webp',
        detailUrl: '/pages/card?ref=ALT_CORE_B_AX_01_C&card_lang=en',
      },
    });
    TestBed.tick();

    expect(overlay.openCount).toBe(1);
    const btn = document.querySelector('ac-rich-card-lightbox button[acButton]') as HTMLButtonElement;
    expect(btn).toBeTruthy();

    btn.click();
    await new Promise((r) => setTimeout(r, 0));
    TestBed.tick();

    expect(goSpy).not.toHaveBeenCalled();
    expect(overlay.openCount).toBe(0);
    expect(router.url).toBe('/pages/card?ref=ALT_CORE_B_AX_01_C&card_lang=en');
  });

  it('ignores external script tags with non-https / non-same-origin protocols', async () => {
    TestBed.configureTestingModule({
      imports: [AcRichContent],
      providers: [provideRouter([]), { provide: DOCUMENT, useValue: document }],
    });

    const headCountBefore = document.head.querySelectorAll('script').length;
    const fixture = TestBed.createComponent(AcRichContent);
    fixture.componentRef.setInput('trusted', true);
    fixture.componentRef.setInput('executeScripts', true);
    fixture.componentRef.setInput(
      'html',
      '<script src="javascript:alert(1)"></script><script src="data:text/javascript,window.__bad=1"></script>',
    );
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    expect(document.head.querySelectorAll('script').length).toBe(headCountBefore);
  });
});
