import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteApiService } from '../../../core/site-api/site-api.service';
import { AcOverlayRef } from '../../../ui/overlay';
import { SubmitProjectOverlay } from './submit-project.overlay';

describe('SubmitProjectOverlay', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(submitProject = vi.fn().mockResolvedValue({ ok: true })) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [SubmitProjectOverlay],
      providers: [
        { provide: AcOverlayRef, useValue: { close } },
        { provide: SiteApiService, useValue: { submitProject } },
      ],
    });
    const fixture = TestBed.createComponent(SubmitProjectOverlay);
    fixture.detectChanges();
    return { fixture, close, submitProject };
  }

  function setValue(el: HTMLElement, id: string, value: string): void {
    const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }

  async function submitForm(fixture: ReturnType<typeof setup>['fixture']): Promise<void> {
    const form = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('closes with false when cancel is clicked', () => {
    const { fixture, close } = setup();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.ac-overlay-footer button[type="button"]')?.click();
    expect(close).toHaveBeenCalledWith(false);
  });

  it('requires title, url, and contact and enforces http(s) URLs on url and screenshot', async () => {
    const { fixture, submitProject } = setup();
    const el = fixture.nativeElement as HTMLElement;

    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('remplir tous les champs');

    setValue(el, 'proj-title', 'Deck Tool');
    setValue(el, 'proj-url', 'javascript:alert(1)');
    setValue(el, 'proj-contact', 'alice@example.com');
    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('URL http(s) valide');

    setValue(el, 'proj-url', 'https://tool.example');
    setValue(el, 'proj-shot', 'ftp://files.example/shot.png');
    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('URL http(s) valide');
    expect(submitProject).not.toHaveBeenCalled();
  });

  it('submits trimmed payload and closes with true when ok is true', async () => {
    const { fixture, submitProject, close } = setup();
    const el = fixture.nativeElement as HTMLElement;

    setValue(el, 'proj-title', '  Deck Tracker  ');
    setValue(el, 'proj-url', '  https://tracker.example/app  ');
    setValue(el, 'proj-desc', '  Statistiques de parties  ');
    setValue(el, 'proj-contact', '  @alice  ');
    setValue(el, 'proj-shot', '  https://tracker.example/preview.png  ');
    await submitForm(fixture);

    expect(submitProject).toHaveBeenCalledWith({
      title: 'Deck Tracker',
      url: 'https://tracker.example/app',
      description: 'Statistiques de parties',
      contact: '@alice',
      screenshot: 'https://tracker.example/preview.png',
    });
    expect(close).toHaveBeenCalledWith(true);
  });

  it('displays API error when ok is false or request rejects and re-enables submit', async () => {
    const submitProject = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'Projet déjà proposé.' })
      .mockRejectedValueOnce(new HttpErrorResponse({ status: 429, error: { error: 'Trop de requêtes.' } }));
    const { fixture, close } = setup(submitProject);
    const el = fixture.nativeElement as HTMLElement;

    setValue(el, 'proj-title', 'Altered Stats');
    setValue(el, 'proj-url', 'https://stats.example');
    setValue(el, 'proj-contact', 'alice@example.com');

    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Projet déjà proposé.');
    expect(close).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);

    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Trop de requêtes.');
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  });
});
