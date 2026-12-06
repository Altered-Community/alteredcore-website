import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { HiddenCreaturesOverlay } from './hidden-creatures-overlay';

@Component({ selector: 'app-dummy-page', template: '' })
class DummyPage {}

describe('HiddenCreaturesOverlay', () => {
  beforeAll(() => {
    if (!customElements.get('cotton-fall')) {
      customElements.define('cotton-fall', class extends HTMLElement {});
    }
  });

  afterEach(() => {
    resetRuntimeConfigForTests();
    localStorage.removeItem('acHiddenCreatures');
    document.querySelectorAll('cotton-fall').forEach((el) => el.remove());
  });

  async function mount(loggedIn: boolean) {
    setRuntimeConfigForTests({
      user: loggedIn ? { id: 42, username: 'Alice', email: null, sub: null, isAdmin: false } : null,
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'pages/news', component: DummyPage }]),
      ],
    });
    const fixture = TestBed.createComponent(HiddenCreaturesOverlay);
    const http = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/pages/news');
    const stateReq = http.expectOne('/api/hidden-creatures/state?page=news');
    stateReq.flush({
      loggedIn,
      totalSpots: 3,
      found: [],
      spots: [
        {
          id: 'news',
          when: 'load',
          found: false,
          creature: { id: 'luciole', name: 'Luciole', normalUrl: '', clickUrl: '' },
        },
      ],
    });
    await Promise.resolve();
    fixture.detectChanges();
    return { fixture, http };
  }

  it('matches preprod toast wording for a visitor and hides the toast when Copier is clicked', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const { fixture, http } = await mount(false);
    const creature = document.querySelector('cotton-fall');
    expect(creature).not.toBeNull();
    creature!.dispatchEvent(new MouseEvent('click'));

    const findReq = http.expectOne('/api/hidden-creatures/find');
    expect(findReq.request.body).toEqual({ spot: 'news' });
    findReq.flush({ code: 'SECRET-1' });
    await Promise.resolve();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const message = host.querySelector('.ac-toast__message')?.textContent?.trim();
    expect(message).toBe('Trouvé : Luciole ! 1/3 · Code : SECRET-1 Connecte-toi pour qu’il compte.');

    const copyBtn = host.querySelector<HTMLButtonElement>('.ac-toast__action');
    expect(copyBtn?.textContent?.trim()).toBe('Copier');
    copyBtn!.click();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('SECRET-1');
    expect(host.querySelector('.ac-toast')).toBeNull();
  });

  it('matches preprod already-found wording for a signed-in user without login hint', async () => {
    const { fixture, http } = await mount(true);
    const creature = document.querySelector('cotton-fall');
    expect(creature).not.toBeNull();
    creature!.dispatchEvent(new MouseEvent('click'));

    const findReq = http.expectOne('/api/hidden-creatures/find');
    findReq.flush({ code: 'SECRET-1', new: false, found: ['news'] });
    await Promise.resolve();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const message = host.querySelector('.ac-toast__message')?.textContent?.trim();
    expect(message).toBe('Luciole, déjà trouvé (1/3) · Code : SECRET-1');
  });

  it('does not mark spot locally found on POST error and allows retrying the click', async () => {
    const { fixture, http } = await mount(true);
    const creature = document.querySelector('cotton-fall')!;
    creature.dispatchEvent(new MouseEvent('click'));

    http.expectOne('/api/hidden-creatures/find').flush({ error: 'server' }, { status: 500, statusText: 'Server Error' });
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(localStorage.getItem('acHiddenCreatures')).toBeNull();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.ac-toast__message')?.textContent).toContain('erreur');

    // Retry click must send a fresh request instead of staying stuck on announced=true
    creature.dispatchEvent(new MouseEvent('click'));
    const retryReq = http.expectOne('/api/hidden-creatures/find');
    retryReq.flush({ code: 'OK-1', new: true, found: ['news'] });
    await Promise.resolve();
    fixture.detectChanges();
    expect(host.querySelector('.ac-toast__message')?.textContent).toContain('OK-1');
  });

  it('aborts in-flight state load on destroy without appending <cotton-fall>', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'pages/news', component: DummyPage }]),
      ],
    });
    const fixture = TestBed.createComponent(HiddenCreaturesOverlay);
    const http = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/pages/news');
    const req = http.expectOne('/api/hidden-creatures/state?page=news');
    fixture.destroy();
    req.flush({
      loggedIn: false,
      totalSpots: 1,
      found: [],
      spots: [{ id: 'news', when: 'load', found: false, creature: { id: 'c', name: 'C', normalUrl: '', clickUrl: '' } }],
    });
    await Promise.resolve();
    expect(document.querySelector('cotton-fall')).toBeNull();
  });

  it('exposes role=button, tabindex=0, and activates capture on Enter and Space keys (NCP-009)', async () => {
    const { fixture, http } = await mount(true);
    const creature = document.querySelector('cotton-fall')!;
    expect(creature.getAttribute('role')).toBe('button');
    expect(creature.getAttribute('tabindex')).toBe('0');
    expect(creature.getAttribute('aria-label')).toBe('Luciole');

    const enterEv = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    creature.dispatchEvent(enterEv);
    expect(enterEv.defaultPrevented).toBe(true);
    http.expectOne('/api/hidden-creatures/find').flush({ error: 'retry' }, { status: 500, statusText: 'Err' });
    await Promise.resolve();
    await Promise.resolve();

    const spaceEv = new KeyboardEvent('keydown', { key: ' ', cancelable: true });
    creature.dispatchEvent(spaceEv);
    expect(spaceEv.defaultPrevented).toBe(true);
    http.expectOne('/api/hidden-creatures/find').flush({ code: 'KEY-1', new: true, found: ['news'] });
    await Promise.resolve();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.ac-toast__message')?.textContent).toContain('KEY-1');
  });

  it('releases scroll-end spots immediately on short pages that do not scroll (NCP-009)', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'pages/news', component: DummyPage }]),
      ],
    });
    const fixture = TestBed.createComponent(HiddenCreaturesOverlay);
    const http = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/pages/news');
    http.expectOne('/api/hidden-creatures/state?page=news').flush({
      loggedIn: false,
      totalSpots: 1,
      found: [],
      spots: [{ id: 'short', when: 'scroll-end', found: false, creature: { id: 'c', name: 'Puff', normalUrl: '', clickUrl: '' } }],
    });
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(document.querySelector('cotton-fall')).not.toBeNull();
    fixture.destroy();
  });
});
