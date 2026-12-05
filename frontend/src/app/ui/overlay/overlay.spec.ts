import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterLink, provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayRef, AcOverlayService } from './overlay';

@Component({ selector: 'ac-test-content', template: '<p>content</p>' })
class TestContent {}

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
});
