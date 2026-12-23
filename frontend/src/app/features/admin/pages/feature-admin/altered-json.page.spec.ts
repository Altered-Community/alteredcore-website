import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setCurrentUiLocale, uiLocale } from '../../../../core/i18n/locale-state';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminCardsJsonResponse } from '../../core/admin.models';
import { AdminAlteredJsonPage } from './altered-json.page';

function makeJsonResponse(overrides: Partial<AdminCardsJsonResponse> = {}): AdminCardsJsonResponse {
  return {
    availableFiles: ['cards.json', 'sets.json'],
    selectedFile: 'cards.json',
    content: '{"hello":"world"}',
    sizeBytes: 1536,
    modifiedAt: '2026-04-10 12:00',
    featureActive: true,
    ...overrides,
  };
}

function mustQuery<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Element not found: ${selector}`);
  return el;
}

function setTextarea(el: HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

interface SetupOptions {
  initial?: AdminCardsJsonResponse;
  canEdit?: boolean;
  confirmResults?: boolean[];
}

function setup(opts: SetupOptions = {}) {
  const initial = opts.initial ?? makeJsonResponse();
  const confirmQueue = [...(opts.confirmResults ?? [true])];

  const api = {
    getCardsJson: vi.fn().mockImplementation(async (file?: string) =>
      file === 'sets.json'
        ? makeJsonResponse({
            selectedFile: 'sets.json',
            content: '{"sets":[]}',
            sizeBytes: 512,
            modifiedAt: '2026-04-11 08:00',
          })
        : initial,
    ),
    saveCardsJson: vi.fn().mockImplementation(async (file: string, content: string) => ({
      file,
      sizeBytes: content.length,
      modifiedAt: '2026-04-12 09:30',
    })),
  };

  const session = {
    canEdit: vi.fn().mockReturnValue(opts.canEdit ?? true),
    notify: vi.fn(),
  };

  const overlay = {
    open: vi.fn().mockImplementation(() => ({
      afterClosed: of(confirmQueue.length > 0 ? confirmQueue.shift() : false),
    })),
  };

  TestBed.configureTestingModule({
    imports: [AdminAlteredJsonPage],
    providers: [
      provideRouter([]),
      { provide: AdminApiService, useValue: api },
      { provide: AdminSessionService, useValue: session },
      { provide: AcOverlayService, useValue: overlay },
    ],
  });

  const fixture = TestBed.createComponent(AdminAlteredJsonPage);
  return { fixture, api, session, overlay };
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminAlteredJsonPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminAlteredJsonPage', () => {
  const initialLocale = uiLocale();

  afterEach(() => {
    setCurrentUiLocale(initialLocale);
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('validates valid, empty, malformed, non-object, and oversized JSON and blocks saving when invalid', async () => {
    const { fixture, api, session } = setup();
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const editor = mustQuery<HTMLTextAreaElement>(el, '#altered-json-editor');
    const form = mustQuery<HTMLFormElement>(el, 'form');
    const validateBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('.altered-json-head button'))[1];

    // Valid root object -> success status notice
    validateBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--success[role="status"]')).not.toBeNull();

    // Empty content -> alert & save blocked
    setTextarea(editor, '   ');
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--success')).toBeNull();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
    expect(api.saveCardsJson).not.toHaveBeenCalled();

    // Invalid syntax -> alert & save blocked
    setTextarea(editor, '{"broken":');
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
    expect(api.saveCardsJson).not.toHaveBeenCalled();

    // Non-object root (array) -> alert & save blocked
    setTextarea(editor, '[1, 2, 3]');
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
    expect(api.saveCardsJson).not.toHaveBeenCalled();

    // Oversized (> 2 MiB) -> alert & save blocked
    setTextarea(editor, `{"x":"${'a'.repeat(2 * 1024 * 1024)}"}`);
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
    expect(api.saveCardsJson).not.toHaveBeenCalled();

    // Valid save clears dirty state and notifies
    setTextarea(editor, '{"ok":true}');
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveCardsJson).toHaveBeenCalledWith('cards.json', '{"ok":true}');
    expect(session.notify).toHaveBeenCalledTimes(1);
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
  });

  it('formats valid JSON with 4-space indentation and preserves content on invalid format attempt', async () => {
    const { fixture } = setup({ initial: makeJsonResponse({ content: '{"a":1,"b":{"c":2}}' }) });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const editor = mustQuery<HTMLTextAreaElement>(el, '#altered-json-editor');
    const formatBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('.altered-json-head button'))[0];

    formatBtn.click();
    fixture.detectChanges();
    expect(editor.value).toBe('{\n    "a": 1,\n    "b": {\n        "c": 2\n    }\n}');
    expect(el.querySelector('.ac-notice--success')).not.toBeNull();

    setTextarea(editor, '[1,2]');
    fixture.detectChanges();
    formatBtn.click();
    fixture.detectChanges();
    expect(editor.value).toBe('[1,2]');
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
  });

  it('prompts before switching files when dirty: cancel preserves edits, confirm switches and clears dirty', async () => {
    const { fixture, api, overlay } = setup({ confirmResults: [false, true] });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const editor = mustQuery<HTMLTextAreaElement>(el, '#altered-json-editor');
    const [cardsChip, setsChip] = Array.from(el.querySelectorAll<HTMLButtonElement>('.ac-chip'));

    // Clicking active file is a no-op
    cardsChip.click();
    await flush(fixture);
    expect(api.getCardsJson).toHaveBeenCalledTimes(1);

    // Edit content -> dirty
    setTextarea(editor, '{"unsaved":true}');
    fixture.detectChanges();

    // Cancel confirm preserves selection and unsaved edits
    setsChip.click();
    await flush(fixture);
    expect(overlay.open).toHaveBeenCalledTimes(1);
    expect(api.getCardsJson).toHaveBeenCalledTimes(1);
    expect(cardsChip.getAttribute('aria-pressed')).toBe('true');
    expect(editor.value).toBe('{"unsaved":true}');

    // Confirm switch loads new file and clears dirty state
    setsChip.click();
    await flush(fixture);
    expect(overlay.open).toHaveBeenCalledTimes(2);
    expect(api.getCardsJson).toHaveBeenCalledWith('sets.json');
    expect(setsChip.getAttribute('aria-pressed')).toBe('true');
    expect(editor.value).toBe('{"sets":[]}');
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
  });

  it('guards canDeactivate when dirty and respects resetContent', async () => {
    const { fixture, overlay } = setup({ confirmResults: [false, true] });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;
    const editor = mustQuery<HTMLTextAreaElement>(el, '#altered-json-editor');
    const resetBtn = mustQuery<HTMLButtonElement>(el, '.admin-form-footer button[type="button"]');

    expect(resetBtn.disabled).toBe(true);
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).not.toHaveBeenCalled();

    setTextarea(editor, '{"changed":true}');
    fixture.detectChanges();
    expect(resetBtn.disabled).toBe(false);
    expect(await cmp.canDeactivate()).toBe(false);
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(2);

    resetBtn.click();
    fixture.detectChanges();
    expect(editor.value).toBe('{"hello":"world"}');
    expect(resetBtn.disabled).toBe(true);
    expect(await cmp.canDeactivate()).toBe(true);
  });

  it('formats byte and kilobyte sizes according to uiLocale', async () => {
    setCurrentUiLocale('fr');
    const frRun = setup({ initial: makeJsonResponse({ sizeBytes: 1536 }) });
    await flush(frRun.fixture);
    const frMeta = mustQuery(frRun.fixture.nativeElement as HTMLElement, '.altered-json-meta').textContent ?? '';
    expect(frMeta).toContain('1.5');
    expect(frMeta).toContain((1536).toLocaleString('fr-FR'));
    TestBed.resetTestingModule();

    setCurrentUiLocale('en');
    const enRun = setup({ initial: makeJsonResponse({ sizeBytes: 1536 }) });
    await flush(enRun.fixture);
    const enMeta = mustQuery(enRun.fixture.nativeElement as HTMLElement, '.altered-json-meta').textContent ?? '';
    expect(enMeta).toContain('1.5');
    expect(enMeta).toContain((1536).toLocaleString('en-GB'));
    expect(frMeta).not.toBe(enMeta);
    TestBed.resetTestingModule();

    const smallRun = setup({ initial: makeJsonResponse({ sizeBytes: 512 }) });
    await flush(smallRun.fixture);
    const smallMeta = mustQuery(smallRun.fixture.nativeElement as HTMLElement, '.altered-json-meta').textContent ?? '';
    expect(smallMeta).toContain('512');
    expect(smallMeta).not.toContain('0.5');
  });

  it('renders read-only mode when user lacks edit permission', async () => {
    const { fixture } = setup({ canEdit: false });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(mustQuery<HTMLTextAreaElement>(el, '#altered-json-editor').readOnly).toBe(true);
    expect(el.querySelector('button[type="submit"]')).toBeNull();
  });
});
