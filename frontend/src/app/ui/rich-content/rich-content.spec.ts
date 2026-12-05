import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, vi } from 'vitest';
import {
  SiteBootstrapService,
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '../../core/bootstrap/site-bootstrap.service';
import { CardCatalogService } from '../../features/shared/domain/card-catalog.service';
import { AcOverlayService } from '../overlay';
import { RichCardLightboxOverlay } from './rich-card-lightbox';
import { AcRichContent } from './rich-content';
import { needsBlockScope } from './rich-scripts';

@Component({ selector: 'ac-dummy-card-page', template: '<p>card</p>' })
class DummyCardPage {}

describe('AcRichContent', () => {
  afterEach(() => {
    for (const s of Array.from(document.head.querySelectorAll('script[data-ac-test-ext]'))) {
      s.remove();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetRuntimeConfigForTests();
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
    expect(needsBlockScope('  const x = 1;', '')).toBe(true);
    expect(needsBlockScope('\n\tlet y = 2;', 'text/javascript')).toBe(true);
    expect(needsBlockScope('  class Foo {}', '')).toBe(true);
    expect(needsBlockScope('var a = 1; const b = 2;', '')).toBe(true);
    expect(needsBlockScope('const { a } = obj;', '')).toBe(true);
    expect(needsBlockScope('const x = 1;', 'module')).toBe(false);
    expect(needsBlockScope('function greet() { const inner = 1; return inner; }', '')).toBe(false);
    expect(needsBlockScope('for (let i = 0; i < 3; i++) {}', '')).toBe(false);
    expect(needsBlockScope('/*\nconst commented = 1;\n*/\nfunction ok() {}', '')).toBe(false);
    expect(needsBlockScope('// const lineComment = 1;\nvar x = 1;', '')).toBe(false);
    expect(needsBlockScope('var tpl = `\nconst insideTpl = 1;\n`;', '')).toBe(false);
    expect(needsBlockScope('var tpl = `${a}\nlet stillTpl = 2;\n`;', '')).toBe(false);
    expect(needsBlockScope('var str = "const inStr = 1;";', '')).toBe(false);
    expect(needsBlockScope('var cls = class Expr {};', '')).toBe(false);
    expect(needsBlockScope('obj.class = 1;', '')).toBe(false);
    expect(needsBlockScope('var re = /[\'"`]/;\n  const afterRe = 1;', '')).toBe(true);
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

  it('opens card embed lightbox on Enter and Space keyboard activation and sets accessible attributes', async () => {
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
    expect(embed.getAttribute('aria-haspopup')).toBe('dialog');
    expect(embed.getAttribute('aria-label')).toContain('ALT_CORE_B_AX_01_C');

    embed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    embed.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(openSpy).toHaveBeenCalledTimes(2));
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
    const closeBtn = document.querySelector('ac-rich-card-lightbox button[acIconButton="x"]') as HTMLButtonElement;
    expect(closeBtn).toBeTruthy();
    expect(closeBtn.type).toBe('button');
    const btn = document.querySelector('ac-rich-card-lightbox button[acButton]') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.type).toBe('button');

    btn.click();
    await new Promise((r) => setTimeout(r, 0));
    TestBed.tick();

    expect(goSpy).not.toHaveBeenCalled();
    expect(overlay.openCount).toBe(0);
    expect(router.url).toBe('/pages/card?ref=ALT_CORE_B_AX_01_C&card_lang=en');
  });

  it('enforces same-origin or allowlisted HTTPS + SRI for external script tags', async () => {
    TestBed.configureTestingModule({
      imports: [AcRichContent],
      providers: [provideRouter([]), { provide: DOCUMENT, useValue: document }],
    });

    const added: HTMLScriptElement[] = [];
    const origAppend = document.head.appendChild.bind(document.head);
    vi.spyOn(document.head, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
      if (node instanceof HTMLScriptElement) {
        node.setAttribute('data-ac-test-ext', '1');
        added.push(node);
        queueMicrotask(() => node.dispatchEvent(new Event('load')));
      }
      return origAppend(node);
    });

    const fixture = TestBed.createComponent(AcRichContent);
    fixture.componentRef.setInput('trusted', true);
    fixture.componentRef.setInput('executeScripts', true);
    fixture.componentRef.setInput(
      'html',
      '<script src="javascript:alert(1)"></script>' +
        '<script src="data:text/javascript,window.__bad=1"></script>' +
        '<script src="https://evil.example/x.js" integrity="sha384-abc"></script>' +
        '<script src="https://cdn.jsdelivr.net/npm/no-sri@1/a.js"></script>' +
        '<script src="https://cdn.jsdelivr.net/npm/with-sri@1/a.js" integrity="sha384-valid"></script>' +
        '<script src="/js/same-origin-widget.js"></script>',
    );
    fixture.detectChanges();
    await vi.waitFor(() => expect(added.length).toBe(2));

    expect(added[0].src).toBe('https://cdn.jsdelivr.net/npm/with-sri@1/a.js');
    expect(added[0].integrity).toBe('sha384-valid');
    expect(added[0].crossOrigin).toBe('anonymous');
    expect(added[1].src).toBe(new URL('/js/same-origin-widget.js', document.baseURI).href);
  });

  it('keeps active CMS script listeners alive across bootstrap.refresh() and restores unblocked links', async () => {
    setRuntimeConfigForTests({
      baseUrl: '',
      flags: { disabledFeatures: ['events'] },
    });
    TestBed.configureTestingModule({
      imports: [AcRichContent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
      ],
    });

    const bootstrap = TestBed.inject(SiteBootstrapService);
    const http = TestBed.inject(HttpTestingController);

    const fixture = TestBed.createComponent(AcRichContent);
    fixture.componentRef.setInput('trusted', true);
    fixture.componentRef.setInput('executeScripts', true);
    fixture.componentRef.setInput(
      'html',
      '<p><a href="/pages/events">Events</a> <a href="/pages/news">News</a></p>' +
        '<div id="flag-log"></div>' +
        '<script>document.addEventListener("ac-flag-ping", function() { document.getElementById("flag-log").textContent += "ok,"; });</script>',
    );
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    const host = fixture.nativeElement as HTMLElement;
    expect(Array.from(host.querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual(['/pages/news']);
    expect(host.querySelector('span[data-ac-blocked-link]')?.textContent).toBe('Events');

    const refreshPromise = bootstrap.refresh();
    http.expectOne('/api/v1/site/bootstrap').flush({ baseUrl: '', flags: { disabledFeatures: [] } });
    await refreshPromise;
    fixture.detectChanges();

    expect(Array.from(host.querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual(['/pages/events', '/pages/news']);
    expect(host.querySelector('span[data-ac-blocked-link]')).toBeNull();

    document.dispatchEvent(new Event('ac-flag-ping'));
    expect(host.querySelector('#flag-log')?.textContent).toBe('ok,');

    fixture.destroy();
  });

  it('opens official altered.gg card detail URLs in a new tab with noopener and rejects arbitrary external hosts', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: CardCatalogService, useValue: { byReference: vi.fn() } },
      ],
    });
    const overlay = TestBed.inject(AcOverlayService);
    vi.spyOn(history, 'go').mockImplementation(() => undefined);
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    overlay.open(RichCardLightboxOverlay, {
      title: 'ALT_1',
      bare: true,
      data: {
        ref: 'ALT_1',
        unique: false,
        lang: 'en',
        imgSrc: 'https://cdn.example/c.webp',
        imgAlt: 'Robin Hood',
        detailUrl: 'https://www.altered.gg/cards/ALT_1',
      },
    });
    TestBed.tick();
    const img = document.querySelector('ac-rich-card-lightbox img') as HTMLImageElement;
    expect(img.alt).toBe('Robin Hood');
    (document.querySelector('ac-rich-card-lightbox button[acButton]') as HTMLButtonElement).click();
    TestBed.tick();
    expect(openSpy).toHaveBeenCalledWith('https://www.altered.gg/cards/ALT_1', '_blank', 'noopener,noreferrer');

    openSpy.mockClear();
    overlay.open(RichCardLightboxOverlay, {
      title: 'ALT_2',
      bare: true,
      data: {
        ref: 'ALT_2',
        unique: false,
        lang: 'en',
        imgSrc: 'https://cdn.example/c.webp',
        detailUrl: 'https://evil.example/phish',
      },
    });
    TestBed.tick();
    (document.querySelector('ac-rich-card-lightbox button[acButton]') as HTMLButtonElement).click();
    TestBed.tick();
    expect(openSpy).not.toHaveBeenCalled();
    expect(overlay.openCount).toBe(0);
  });
});
