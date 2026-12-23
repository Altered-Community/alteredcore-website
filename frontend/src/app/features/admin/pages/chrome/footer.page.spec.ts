import { Component, input, model } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminFooterLinkItem, AdminFooterResponse } from '../../core/admin.models';
import { AdminTinymceEditor } from '../../ui';
import { FooterColumnsTab } from './footer/footer-columns-tab';
import { AdminFooterPage } from './footer.page';

@Component({
  selector: 'app-admin-tinymce-editor',
  template:
    '<textarea class="stub-tinymce" [value]="value()" [disabled]="disabled()" [attr.aria-label]="ariaLabel()" (input)="onInput($event)"></textarea>',
})
class StubTinymceEditor {
  readonly value = model<string>('');
  readonly height = input<number>(360);
  readonly disabled = input<boolean>(false);
  readonly ariaLabel = input<string>('');
  readonly mediaFolder = input<string>('editor');

  protected onInput(event: Event): void {
    this.value.set((event.target as HTMLTextAreaElement).value);
  }
}

const LINK_1: AdminFooterLinkItem = {
  id: 10,
  labelEn: 'News',
  labelFr: 'Actualités',
  url: '/pages/news',
  icon: 'newspaper',
  columnNum: 1,
  sortOrder: 1,
};

const LINK_2: AdminFooterLinkItem = {
  id: 11,
  labelEn: 'About',
  labelFr: 'À propos',
  url: '/pages/about',
  icon: null,
  columnNum: 1,
  sortOrder: 2,
};

function makeFooter(col1Links: AdminFooterLinkItem[] = [LINK_1, LINK_2]): AdminFooterResponse {
  return {
    tagline: { en: 'Initial tagline EN', fr: 'Slogan initial FR' },
    legal: {
      rightsEn: 'All rights',
      rightsFr: 'Tous droits',
      fanLabelEn: 'Fan site',
      fanLabelFr: 'Site fan',
      unofficialEn: 'Unofficial',
      unofficialFr: 'Non officiel',
    },
    columns: [
      {
        num: 1,
        titleEn: 'Col 1 EN',
        titleFr: 'Col 1 FR',
        contentEn: '<p>Hello 1</p>',
        contentFr: '<p>Bonjour 1</p>',
        links: col1Links,
      },
      {
        num: 2,
        titleEn: 'Col 2 EN',
        titleFr: 'Col 2 FR',
        contentEn: '',
        contentFr: '',
        links: [],
      },
    ],
  };
}

function mustQuery<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Element not found: ${selector}`);
  return el;
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

interface SetupOptions {
  initial?: AdminFooterResponse;
  initialError?: unknown;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  confirmResults?: boolean[];
}

function setup(opts: SetupOptions = {}) {
  let serverLinks = [...(opts.initial ?? makeFooter()).columns[0].links];
  const confirmQueue = [...(opts.confirmResults ?? [true])];

  const api = {
    getFooter: opts.initialError
      ? vi.fn().mockRejectedValueOnce(opts.initialError).mockImplementation(async () => makeFooter(serverLinks))
      : vi.fn().mockImplementation(async () => makeFooter(serverLinks)),
    saveFooterTagline: vi.fn().mockResolvedValue({ ok: true }),
    saveFooterLegal: vi.fn().mockResolvedValue({ ok: true }),
    saveFooterColumnTitles: vi.fn().mockResolvedValue({ ok: true }),
    saveFooterColumnContent: vi.fn().mockResolvedValue({ ok: true }),
    createFooterLink: vi.fn().mockImplementation(async (payload: Omit<AdminFooterLinkItem, 'id'>) => {
      const created: AdminFooterLinkItem = { ...payload, id: 99 };
      serverLinks = [...serverLinks, created];
      return { item: created };
    }),
    updateFooterLink: vi.fn().mockImplementation(async (id: number, payload: Omit<AdminFooterLinkItem, 'id'>) => {
      const updated: AdminFooterLinkItem = { ...payload, id };
      serverLinks = serverLinks.map((l) => (l.id === id ? updated : l));
      return { item: updated };
    }),
    moveFooterLink: vi.fn().mockImplementation(async (id: number, direction: 'up' | 'down') => {
      const idx = serverLinks.findIndex((l) => l.id === id);
      const target = direction === 'up' ? idx - 1 : idx + 1;
      if (idx !== -1 && target >= 0 && target < serverLinks.length) {
        const copy = [...serverLinks];
        [copy[idx], copy[target]] = [copy[target], copy[idx]];
        serverLinks = copy;
      }
      return { ok: true };
    }),
    deleteFooterLink: vi.fn().mockImplementation(async (id: number) => {
      serverLinks = serverLinks.filter((l) => l.id !== id);
      return { ok: true };
    }),
  };

  const session = {
    canCreate: vi.fn().mockReturnValue(opts.canCreate ?? true),
    canEdit: vi.fn().mockReturnValue(opts.canEdit ?? true),
    canDelete: vi.fn().mockReturnValue(opts.canDelete ?? true),
    notify: vi.fn(),
  };

  const overlay = {
    open: vi.fn().mockImplementation(() => ({
      afterClosed: of(confirmQueue.length > 0 ? confirmQueue.shift() : false),
    })),
  };

  TestBed.configureTestingModule({
    imports: [AdminFooterPage],
    providers: [
      provideRouter([]),
      { provide: AdminApiService, useValue: api },
      { provide: AdminSessionService, useValue: session },
      { provide: AcOverlayService, useValue: overlay },
    ],
  }).overrideComponent(FooterColumnsTab, {
    remove: { imports: [AdminTinymceEditor] },
    add: { imports: [StubTinymceEditor] },
  });

  const fixture = TestBed.createComponent(AdminFooterPage);
  return { fixture, api, session, overlay };
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminFooterPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

function getTabButtons(el: HTMLElement): HTMLButtonElement[] {
  return Array.from(el.querySelectorAll<HTMLButtonElement>('ac-tabs button[role="tab"]'));
}

describe('AdminFooterPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('lazily mounts Tab 2 TinyMCE editors only when switching to Columns and keeps them mounted', async () => {
    const { fixture } = setup();
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const [textTab, columnsTab, linksTab] = getTabButtons(el);

    expect(el.querySelector('app-footer-columns-tab')).toBeNull();
    expect(el.querySelectorAll('app-admin-tinymce-editor').length).toBe(0);

    columnsTab.click();
    fixture.detectChanges();
    expect(el.querySelector('app-footer-columns-tab')).not.toBeNull();
    expect(el.querySelectorAll('app-admin-tinymce-editor').length).toBe(8);

    linksTab.click();
    fixture.detectChanges();
    expect(el.querySelector('app-footer-columns-tab')).not.toBeNull();
    expect(el.querySelectorAll('app-admin-tinymce-editor').length).toBe(8);

    textTab.click();
    fixture.detectChanges();
    expect(el.querySelector('app-footer-columns-tab')).not.toBeNull();
  });

  it('preserves unsaved Tab 1 and Tab 2 edits when Tab 3 creates, updates, moves, and deletes links', async () => {
    const { fixture, api, overlay } = setup({ confirmResults: [false, true, false] });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const [, columnsTab, linksTab] = getTabButtons(el);

    // Dirty Tab 1 (tagline + legal)
    const taglineEn = mustQuery<HTMLInputElement>(el, '#footer-tagline-en');
    const rightsFr = mustQuery<HTMLInputElement>(el, '#footer-rights-fr');
    setInputValue(taglineEn, 'UNSAVED TAGLINE EN');
    setInputValue(rightsFr, 'UNSAVED RIGHTS FR');

    // Mount & dirty Tab 2 (title + TinyMCE rich content)
    columnsTab.click();
    fixture.detectChanges();
    const col1TitleEn = mustQuery<HTMLInputElement>(el, '#footer-col-title-en-1');
    const col1ContentEn = mustQuery<HTMLTextAreaElement>(el, 'app-admin-tinymce-editor textarea');
    setInputValue(col1TitleEn, 'UNSAVED COL 1 TITLE');
    setInputValue(col1ContentEn, '<p>UNSAVED RICH CONTENT</p>');

    // Switch to Tab 3
    linksTab.click();
    fixture.detectChanges();

    const linksTabEl = mustQuery(el, 'app-footer-links-tab');

    // 1) CREATE link
    mustQuery<HTMLButtonElement>(linksTabEl, '.footer-links-head button').click();
    fixture.detectChanges();
    setInputValue(mustQuery<HTMLInputElement>(linksTabEl, '#fl-label-en'), 'Discord');
    setInputValue(mustQuery<HTMLInputElement>(linksTabEl, '#fl-label-fr'), 'Discord FR');
    setInputValue(mustQuery<HTMLInputElement>(linksTabEl, '#fl-url'), 'https://discord.gg/altered');
    mustQuery<HTMLFormElement>(linksTabEl, 'form').dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.createFooterLink).toHaveBeenCalledTimes(1);
    expect(api.getFooter).toHaveBeenCalledTimes(2);
    expect(linksTabEl.textContent).toContain('Discord FR');
    expect(taglineEn.value).toBe('UNSAVED TAGLINE EN');
    expect(rightsFr.value).toBe('UNSAVED RIGHTS FR');
    expect(col1TitleEn.value).toBe('UNSAVED COL 1 TITLE');
    expect(col1ContentEn.value).toBe('<p>UNSAVED RICH CONTENT</p>');

    // 2) UPDATE link (row 0, edit button is index 2: [up, down, edit, delete])
    let row0Btns = linksTabEl.querySelectorAll<HTMLButtonElement>('tbody tr:first-child .admin-actions--end button');
    row0Btns[2].click();
    fixture.detectChanges();
    setInputValue(mustQuery<HTMLInputElement>(linksTabEl, '#fl-label-en'), 'Latest News');
    mustQuery<HTMLFormElement>(linksTabEl, 'form').dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.updateFooterLink).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ labelEn: 'Latest News', labelFr: 'Actualités' }),
    );
    expect(api.getFooter).toHaveBeenCalledTimes(3);
    expect(linksTabEl.textContent).toContain('Latest News');
    expect(taglineEn.value).toBe('UNSAVED TAGLINE EN');
    expect(col1TitleEn.value).toBe('UNSAVED COL 1 TITLE');
    expect(col1ContentEn.value).toBe('<p>UNSAVED RICH CONTENT</p>');

    // 3) MOVE link down (row 0, button index 1)
    row0Btns = linksTabEl.querySelectorAll<HTMLButtonElement>('tbody tr:first-child .admin-actions--end button');
    row0Btns[1].click();
    await flush(fixture);

    expect(api.moveFooterLink).toHaveBeenCalledWith(10, 'down');
    expect(api.getFooter).toHaveBeenCalledTimes(4);
    const firstRowTextAfterMove = mustQuery(linksTabEl, 'tbody tr:first-child').textContent;
    expect(firstRowTextAfterMove).toContain('About');
    expect(taglineEn.value).toBe('UNSAVED TAGLINE EN');
    expect(col1TitleEn.value).toBe('UNSAVED COL 1 TITLE');
    expect(col1ContentEn.value).toBe('<p>UNSAVED RICH CONTENT</p>');

    // 4) DELETE link (row 0, button index 3): cancel leaves link intact, confirm deletes it
    row0Btns = linksTabEl.querySelectorAll<HTMLButtonElement>('tbody tr:first-child .admin-actions--end button');
    row0Btns[3].click();
    await flush(fixture);

    expect(overlay.open).toHaveBeenCalledTimes(1);
    expect(api.deleteFooterLink).not.toHaveBeenCalled();
    expect(linksTabEl.textContent).toContain('About');

    row0Btns = linksTabEl.querySelectorAll<HTMLButtonElement>('tbody tr:first-child .admin-actions--end button');
    row0Btns[3].click();
    await flush(fixture);

    expect(overlay.open).toHaveBeenCalledTimes(2);
    expect(api.deleteFooterLink).toHaveBeenCalledWith(11);
    expect(api.getFooter).toHaveBeenCalledTimes(5);
    expect(linksTabEl.textContent).not.toContain('About');

    // Unsaved edits in Tab 1 and Tab 2 are STILL intact and page is STILL dirty
    expect(taglineEn.value).toBe('UNSAVED TAGLINE EN');
    expect(rightsFr.value).toBe('UNSAVED RIGHTS FR');
    expect(col1TitleEn.value).toBe('UNSAVED COL 1 TITLE');
    expect(col1ContentEn.value).toBe('<p>UNSAVED RICH CONTENT</p>');
    expect(await fixture.componentInstance.canDeactivate()).toBe(false);
    expect(overlay.open).toHaveBeenCalledTimes(3);
  });

  it('tracks canDeactivate dirty state separately for Tab 1, Tab 2, and Tab 3', async () => {
    const { fixture, api, overlay } = setup({ confirmResults: [false, false, false] });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;
    const [textTab, columnsTab, linksTab] = getTabButtons(el);

    // Clean initially
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).not.toHaveBeenCalled();

    // Dirty in Tab 1 only -> revert -> clean -> save -> clean
    const taglineEn = mustQuery<HTMLInputElement>(el, '#footer-tagline-en');
    setInputValue(taglineEn, 'Changed');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(false);
    setInputValue(taglineEn, 'Initial tagline EN');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(true);

    setInputValue(taglineEn, 'Saved tagline');
    mustQuery<HTMLFormElement>(el, 'app-footer-general-tab form').dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveFooterTagline).toHaveBeenCalledWith('Saved tagline', 'Slogan initial FR');
    expect(await cmp.canDeactivate()).toBe(true);

    // Dirty in Tab 2 only -> saving titles syncs titles to Tab 3 and clears dirty
    columnsTab.click();
    fixture.detectChanges();
    const col1TitleFr = mustQuery<HTMLInputElement>(el, '#footer-col-title-fr-1');
    setInputValue(col1TitleFr, 'Nouveau titre');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(false);

    mustQuery<HTMLFormElement>(el, 'app-footer-columns-tab form').dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveFooterColumnTitles).toHaveBeenCalledTimes(1);
    expect(await cmp.canDeactivate()).toBe(true);

    // Dirty in Tab 3 only (opening form alone is clean; editing field is dirty; closing clears dirty)
    linksTab.click();
    fixture.detectChanges();
    const linksTabEl = mustQuery(el, 'app-footer-links-tab');
    expect(linksTabEl.textContent).toContain('Nouveau titre');

    mustQuery<HTMLButtonElement>(linksTabEl, '.footer-links-head button').click();
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(true);

    setInputValue(mustQuery<HTMLInputElement>(linksTabEl, '#fl-label-en'), 'Draft link');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(false);

    mustQuery<HTMLButtonElement>(linksTabEl, '.admin-form-footer button[type="button"]').click();
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(true);

    // Return to Tab 1 and confirm overlay was invoked exactly 3 times (once per dirty tab)
    textTab.click();
    fixture.detectChanges();
    expect(overlay.open).toHaveBeenCalledTimes(3);
  });

  it('handles load errors cleanly without reporting dirty', async () => {
    const { fixture } = setup({ initialError: { error: { error: 'network down' } } });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(mustQuery(el, '.ac-notice--danger').textContent).toContain('network down');
    expect(el.querySelector('ac-tabs')).toBeNull();
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
  });
});
