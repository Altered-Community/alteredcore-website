import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type {
  AdminEventBrand,
  AdminEventsSettingsResponse,
  AdminFrontierSeason,
} from '../../core/admin.models';
import { AdminEventsSettingsPage } from './events-settings.page';

const SEASON_ONE: AdminFrontierSeason = {
  id: 's1',
  name: 'Season 1',
  startDate: '2026-01-01',
  endDate: '2026-03-31',
  color: '#2f6fed',
};

const BRAND_ONE: AdminEventBrand = {
  id: 'b1',
  name: 'Monday Night TOPCUT',
  matchName: 'topcut',
  matchSeries: 'weekly',
  source: 'bga',
  showEveryWeekday: true,
  logoUrl: '/uploads/topcut.png',
};

function makeSettings(overrides: Partial<AdminEventsSettingsResponse> = {}): AdminEventsSettingsResponse {
  return {
    featureActive: true,
    apiKeyConfigured: false,
    bga: {
      count: 2,
      exportedAt: '2026-04-01',
      uploadedAt: '2026-04-02 10:00',
      formatOptions: ['Swiss', 'Elimination'],
      deckOptions: ['Constructed', 'Draft'],
      paceOptions: ['Normal', 'Fast'],
    },
    frontierSeasons: [SEASON_ONE],
    frontierLogoUrl: '/uploads/frontier.png',
    frontierLogoCustom: true,
    eventBrands: [BRAND_ONE],
    ...overrides,
  };
}

function mustQuery<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Element not found: ${selector}`);
  return el;
}

function setInputValue(el: HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

function setSelectValue(el: HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change'));
}

function setCheckbox(el: HTMLInputElement, checked: boolean): void {
  el.checked = checked;
  el.dispatchEvent(new Event('change'));
}

function setFileInput(el: HTMLInputElement, file: File): void {
  Object.defineProperty(el, 'files', { value: [file], configurable: true });
  el.dispatchEvent(new Event('change'));
}

interface SetupOptions {
  initial?: AdminEventsSettingsResponse;
  initialError?: unknown;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  confirmResults?: boolean[];
}

function setup(opts: SetupOptions = {}) {
  const initial = opts.initial ?? makeSettings();
  const confirmQueue = [...(opts.confirmResults ?? [true])];

  const api = {
    getEventsSettings: opts.initialError
      ? vi.fn().mockRejectedValueOnce(opts.initialError).mockResolvedValue(initial)
      : vi.fn().mockResolvedValue(initial),
    saveEventsApiKey: vi.fn().mockResolvedValue({ apiKeyConfigured: true }),
    testEventsApiKey: vi.fn().mockResolvedValue({ ok: true, message: 'OK' }),
    eventsBgaDownloadUrl: vi.fn().mockReturnValue('/api/events/bga/download'),
    uploadEventsBgaJson: vi.fn().mockResolvedValue({ count: 5 }),
    addEventsBgaTournament: vi.fn().mockResolvedValue({ count: 3 }),
    createFrontierSeason: vi.fn().mockResolvedValue({ season: { ...SEASON_ONE, id: 's2' } }),
    updateFrontierSeason: vi.fn().mockResolvedValue({ season: SEASON_ONE }),
    deleteFrontierSeason: vi.fn().mockResolvedValue({ ok: true }),
    uploadEventsFrontierLogo: vi.fn().mockResolvedValue({
      frontierLogoUrl: '/uploads/frontier-new.png',
      frontierLogoCustom: true,
    }),
    deleteEventsFrontierLogo: vi.fn().mockResolvedValue({
      frontierLogoUrl: '',
      frontierLogoCustom: false,
    }),
    saveEventBrand: vi.fn().mockResolvedValue({ brand: BRAND_ONE }),
    deleteEventBrand: vi.fn().mockResolvedValue({ ok: true }),
  };

  const session = {
    hasSection: vi.fn().mockReturnValue(true),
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
    imports: [AdminEventsSettingsPage],
    providers: [
      provideRouter([]),
      { provide: AdminApiService, useValue: api },
      { provide: AdminSessionService, useValue: session },
      { provide: AcOverlayService, useValue: overlay },
    ],
  });

  const fixture = TestBed.createComponent(AdminEventsSettingsPage);
  return { fixture, api, session, overlay };
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminEventsSettingsPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminEventsSettingsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('loads settings, renders all 4 cards, and reports load error without being dirty', async () => {
    const { fixture } = setup({ initial: makeSettings({ featureActive: false }) });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-admin-feature-inactive-banner')).not.toBeNull();
    expect(el.querySelector('app-att-api-key-card')).not.toBeNull();
    expect(el.querySelector('app-bga-tournaments-card')).not.toBeNull();
    expect(el.querySelector('app-frontier-seasons-card')).not.toBeNull();
    expect(el.querySelector('app-event-brands-card')).not.toBeNull();
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
    TestBed.resetTestingModule();

    const errSetup = setup({ initialError: { error: { error: 'boom' } } });
    await flush(errSetup.fixture);
    const errEl = errSetup.fixture.nativeElement as HTMLElement;
    expect(mustQuery(errEl, '.ac-notice--danger').textContent).toContain('boom');
    expect(errEl.querySelector('app-att-api-key-card')).toBeNull();
    expect(await errSetup.fixture.componentInstance.canDeactivate()).toBe(true);
  });

  it('aggregates canDeactivate dirty state across all 4 cards independently', async () => {
    const { fixture, overlay } = setup({
      initial: makeSettings({ apiKeyConfigured: true }),
      confirmResults: [false, false, false, false, true],
    });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    // Clean when all 4 cards are clean
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).not.toHaveBeenCalled();

    // 1) ATT card dirty only
    const apiKeyInput = mustQuery<HTMLInputElement>(el, '#events-att-api-key');
    setInputValue(apiKeyInput, 'att_secret');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(false);
    setInputValue(apiKeyInput, '');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(true);

    // 2) BGA card dirty only
    const bgaName = mustQuery<HTMLInputElement>(el, '#events-bga-name');
    setInputValue(bgaName, 'Draft Cup');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(false);
    setInputValue(bgaName, '');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(true);

    // 3) Frontier seasons card dirty only
    const seasonName = mustQuery<HTMLInputElement>(el, '#events-frontier-name');
    setInputValue(seasonName, 'Season 2');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(false);
    setInputValue(seasonName, '');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(true);

    // 4) Event brands card dirty only (cancel then confirm)
    const brandName = mustQuery<HTMLInputElement>(el, '#events-brand-name');
    setInputValue(brandName, 'New Brand');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(false);
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(5);
  });

  it('handles ATT API key save, clear, test connection, and dirty reset', async () => {
    const { fixture, api, session } = setup({ initial: makeSettings({ apiKeyConfigured: false }) });
    await flush(fixture);

    const attCard = mustQuery(fixture.nativeElement as HTMLElement, 'app-att-api-key-card');
    const keyInput = mustQuery<HTMLInputElement>(attCard, '#events-att-api-key');
    const testBtn = mustQuery<HTMLButtonElement>(attCard, 'button[type="button"]');
    const form = mustQuery<HTMLFormElement>(attCard, 'form');

    // Clear checkbox hidden when no key configured
    expect(attCard.querySelector('#events-clear-api-key')).toBeNull();

    // Test with no configured key and empty input warns without calling API
    testBtn.click();
    await flush(fixture);
    expect(api.testEventsApiKey).not.toHaveBeenCalled();
    expect(session.notify).toHaveBeenLastCalledWith(expect.any(String), 'warning');

    // Test with candidate key: ok=true -> success, ok=false -> danger
    setInputValue(keyInput, '  att_test123  ');
    fixture.detectChanges();
    testBtn.click();
    await flush(fixture);
    expect(api.testEventsApiKey).toHaveBeenCalledWith('att_test123');
    expect(session.notify).toHaveBeenLastCalledWith('OK', 'success');

    api.testEventsApiKey.mockResolvedValueOnce({ ok: false, message: 'Bad key' });
    testBtn.click();
    await flush(fixture);
    expect(session.notify).toHaveBeenLastCalledWith('Bad key', 'danger');

    // Save sets apiKeyConfigured via parent output, clears input & dirty state
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveEventsApiKey).toHaveBeenCalledWith({ apiKey: 'att_test123' });
    expect(keyInput.value).toBe('');
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);

    // Clear checkbox is now visible after apiKeyConfigured became true
    const clearCheck = mustQuery<HTMLInputElement>(attCard, '#events-clear-api-key');
    expect(clearCheck.checked).toBe(false);
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
  });

  it('clears a configured ATT API key and resets dirty state', async () => {
    const { fixture, api, overlay } = setup({
      initial: makeSettings({ apiKeyConfigured: true }),
      confirmResults: [false],
    });
    await flush(fixture);

    const attCard = mustQuery(fixture.nativeElement as HTMLElement, 'app-att-api-key-card');
    const clearCheck = mustQuery<HTMLInputElement>(attCard, '#events-clear-api-key');
    setCheckbox(clearCheck, true);
    fixture.detectChanges();

    expect(await fixture.componentInstance.canDeactivate()).toBe(false);
    expect(overlay.open).toHaveBeenCalledTimes(1);

    api.saveEventsApiKey.mockResolvedValueOnce({ apiKeyConfigured: false });
    mustQuery<HTMLFormElement>(attCard, 'form').dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.saveEventsApiKey).toHaveBeenCalledWith({ clear: true });
    expect(attCard.querySelector('#events-clear-api-key')).toBeNull();
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
  });

  it('validates and submits BGA JSON upload and single tournament form, triggering silent reload', async () => {
    const { fixture, api, session } = setup();
    await flush(fixture);

    const bgaCard = mustQuery(fixture.nativeElement as HTMLElement, 'app-bga-tournaments-card');
    const downloadLink = mustQuery<HTMLAnchorElement>(bgaCard, 'a[download="bga-tournaments.json"]');
    expect(downloadLink.getAttribute('href')).toBe('/api/events/bga/download');

    // Oversized file rejected client-side
    const fileInput = mustQuery<HTMLInputElement>(bgaCard, 'input[type="file"]');
    const bigFile = new File(['{}'], 'huge.json', { type: 'application/json' });
    Object.defineProperty(bigFile, 'size', { value: 2 * 1024 * 1024 + 1 });
    setFileInput(fileInput, bigFile);
    fixture.detectChanges();
    const uploadBtn = mustQuery<HTMLButtonElement>(bgaCard, '.events-upload-row button[type="button"]');
    uploadBtn.click();
    await flush(fixture);
    expect(api.uploadEventsBgaJson).not.toHaveBeenCalled();
    expect(session.notify).toHaveBeenLastCalledWith(expect.any(String), 'danger');

    // Valid file upload emits changed -> silent load(true)
    const smallFile = new File(['{"tournaments":[]}'], 'bga.json', { type: 'application/json' });
    setFileInput(fileInput, smallFile);
    fixture.detectChanges();
    uploadBtn.click();
    await flush(fixture);
    expect(api.uploadEventsBgaJson).toHaveBeenCalledWith(smallFile);
    expect(api.getEventsSettings).toHaveBeenCalledTimes(2);

    // Toggle collapsible add panel and validate bad ID
    const toggleBtn = mustQuery<HTMLButtonElement>(bgaCard, '.ac-collapsible__head');
    const panel = mustQuery<HTMLElement>(bgaCard, '#events-bga-add-panel');
    expect(panel.hidden).toBe(true);
    toggleBtn.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);

    const form = mustQuery<HTMLFormElement>(bgaCard, 'form');
    setInputValue(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-id'), 'abc');
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.addEventsBgaTournament).not.toHaveBeenCalled();
    expect(mustQuery(bgaCard, '[role="alert"]')).toBeTruthy();

    // Fill valid tournament draft and submit
    setInputValue(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-id'), '566604');
    setInputValue(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-name'), 'Weekend Swiss');
    setInputValue(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-series'), 'Community');
    setInputValue(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-start-date'), '2026-05-10');
    setInputValue(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-start-time'), '19:30');
    setInputValue(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-players-max'), '32');
    setSelectValue(mustQuery<HTMLSelectElement>(bgaCard, '#events-bga-format'), 'Swiss');
    setSelectValue(mustQuery<HTMLSelectElement>(bgaCard, '#events-bga-deck-format'), 'Constructed');
    setInputValue(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-game-mode'), 'Normal');
    setSelectValue(mustQuery<HTMLSelectElement>(bgaCard, '#events-bga-pace'), 'Normal');
    setSelectValue(mustQuery<HTMLSelectElement>(bgaCard, '#events-bga-allow-undo'), '1');
    setInputValue(
      mustQuery<HTMLInputElement>(bgaCard, '#events-bga-url'),
      'https://boardgamearena.com/tournament?id=566604',
    );
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.addEventsBgaTournament).toHaveBeenCalledWith({
      id: '566604',
      name: 'Weekend Swiss',
      series: 'Community',
      startDate: '2026-05-10',
      startTime: '19:30',
      tournamentFormat: 'Swiss',
      deckFormat: 'Constructed',
      gameMode: 'Normal',
      gamePace: 'Normal',
      allowUndo: '1',
      playersMax: 32,
      url: 'https://boardgamearena.com/tournament?id=566604',
    });
    expect(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-id').value).toBe('');
    expect(mustQuery<HTMLInputElement>(bgaCard, '#events-bga-start-time').value).toBe('20:00');
    expect(api.getEventsSettings).toHaveBeenCalledTimes(3);
  });

  it('validates, creates, edits, cancels, and deletes Frontier seasons with confirm dialog', async () => {
    const { fixture, api, overlay } = setup({ confirmResults: [false, true] });
    await flush(fixture);

    const card = mustQuery(fixture.nativeElement as HTMLElement, 'app-frontier-seasons-card');
    const nameInput = mustQuery<HTMLInputElement>(card, '#events-frontier-name');
    const startInput = mustQuery<HTMLInputElement>(card, '#events-frontier-start');
    const endInput = mustQuery<HTMLInputElement>(card, '#events-frontier-end');
    const colorInput = mustQuery<HTMLInputElement>(card, '#events-frontier-color-hex');
    const colorPicker = mustQuery<HTMLInputElement>(card, '#events-frontier-color-picker');
    const form = mustQuery<HTMLFormElement>(card, 'form');

    // Invalid date range blocks submit and invalid hex falls back on color picker
    setInputValue(nameInput, 'Season 2');
    setInputValue(startInput, '2026-06-01');
    setInputValue(endInput, '2026-05-01');
    setInputValue(colorInput, 'bad');
    fixture.detectChanges();
    expect(colorPicker.value).toBe('#2f6fed');
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.createFrontierSeason).not.toHaveBeenCalled();
    expect(mustQuery(card, '[role="alert"]')).toBeTruthy();

    // Valid create
    setInputValue(endInput, '2026-06-30');
    setInputValue(colorInput, '#11aa22');
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.createFrontierSeason).toHaveBeenCalledWith({
      name: 'Season 2',
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      color: '#11aa22',
    });
    expect(api.getEventsSettings).toHaveBeenCalledTimes(2);

    // Click edit button in row -> baseline matches edited season (still clean)
    const rowBtns = card.querySelectorAll<HTMLButtonElement>('tbody tr button');
    rowBtns[0].click();
    fixture.detectChanges();
    expect(nameInput.value).toBe('Season 1');
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);

    // Update season
    setInputValue(nameInput, 'Season 1 Updated');
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.updateFrontierSeason).toHaveBeenCalledWith('s1', {
      name: 'Season 1 Updated',
      startDate: '2026-01-01',
      endDate: '2026-03-31',
      color: '#2f6fed',
    });

    // Load edit again, cancel delete confirm -> no delete API call
    card.querySelectorAll<HTMLButtonElement>('tbody tr button')[0].click();
    fixture.detectChanges();
    card.querySelectorAll<HTMLButtonElement>('tbody tr button')[1].click();
    await flush(fixture);
    expect(overlay.open).toHaveBeenCalledTimes(1);
    expect(api.deleteFrontierSeason).not.toHaveBeenCalled();
    expect(nameInput.value).toBe('Season 1');

    // Confirm delete -> calls API and clears active edit form
    card.querySelectorAll<HTMLButtonElement>('tbody tr button')[1].click();
    await flush(fixture);
    expect(api.deleteFrontierSeason).toHaveBeenCalledWith('s1');
    expect(nameInput.value).toBe('');
  });

  it('validates, creates, edits, and deletes event brands and updates Frontier logo', async () => {
    const { fixture, api, session, overlay } = setup({ confirmResults: [false, true] });
    await flush(fixture);

    const card = mustQuery(fixture.nativeElement as HTMLElement, 'app-event-brands-card');
    const nameInput = mustQuery<HTMLInputElement>(card, '#events-brand-name');
    const matchNameInput = mustQuery<HTMLInputElement>(card, '#events-brand-match-name');
    const sourceSelect = mustQuery<HTMLSelectElement>(card, '#events-brand-source');
    const weekdayCheck = mustQuery<HTMLInputElement>(card, '#events-brand-weekday');
    const fileInputs = card.querySelectorAll<HTMLInputElement>('input[type="file"]');
    const frontierFileInput = fileInputs[0];
    const brandFileInput = fileInputs[1];
    const form = mustQuery<HTMLFormElement>(card, 'form');

    // Frontier logo upload updates parent preview URL
    const frontierImgFile = new File(['png'], 'frontier.png', { type: 'image/png' });
    setFileInput(frontierFileInput, frontierImgFile);
    fixture.detectChanges();
    mustQuery<HTMLButtonElement>(card, '.events-upload-row button').click();
    await flush(fixture);
    expect(api.uploadEventsFrontierLogo).toHaveBeenCalledWith(frontierImgFile);
    expect(mustQuery<HTMLImageElement>(card, '.events-frontier-preview__img').getAttribute('src')).toBe(
      '/uploads/frontier-new.png',
    );

    // Missing match criteria blocks brand create
    setInputValue(nameInput, 'Local Night');
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveEventBrand).not.toHaveBeenCalled();
    expect(mustQuery(card, '[role="alert"]')).toBeTruthy();

    // Missing file blocks brand create
    setInputValue(matchNameInput, 'local night');
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveEventBrand).not.toHaveBeenCalled();

    // Valid brand create
    const brandFile = new File(['png'], 'brand.png', { type: 'image/png' });
    setSelectValue(sourceSelect, 'physical');
    setCheckbox(weekdayCheck, true);
    setFileInput(brandFileInput, brandFile);
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveEventBrand).toHaveBeenCalledWith(null, {
      name: 'Local Night',
      matchName: 'local night',
      matchSeries: '',
      source: 'physical',
      showEveryWeekday: true,
      file: brandFile,
    });
    expect(api.getEventsSettings).toHaveBeenCalledTimes(2);

    // Edit brand allows saving without uploading a new file
    const rowBtns = card.querySelectorAll<HTMLButtonElement>('tbody tr button');
    rowBtns[0].click();
    fixture.detectChanges();
    expect(nameInput.value).toBe('Monday Night TOPCUT');
    setInputValue(nameInput, 'Monday TOPCUT');
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveEventBrand).toHaveBeenLastCalledWith('b1', {
      name: 'Monday TOPCUT',
      matchName: 'topcut',
      matchSeries: 'weekly',
      source: 'bga',
      showEveryWeekday: true,
      file: null,
    });

    // Delete brand: cancel then confirm (clears active edit)
    card.querySelectorAll<HTMLButtonElement>('tbody tr button')[0].click();
    fixture.detectChanges();
    card.querySelectorAll<HTMLButtonElement>('tbody tr button')[1].click();
    await flush(fixture);
    expect(overlay.open).toHaveBeenCalledTimes(1);
    expect(api.deleteEventBrand).not.toHaveBeenCalled();

    card.querySelectorAll<HTMLButtonElement>('tbody tr button')[1].click();
    await flush(fixture);
    expect(api.deleteEventBrand).toHaveBeenCalledWith('b1');
    expect(nameInput.value).toBe('');

    // Silent reload error notifies instead of wiping page
    api.getEventsSettings.mockRejectedValueOnce({ error: { error: 'refresh failed' } });
    setInputValue(mustQuery<HTMLInputElement>(card, '#events-brand-name'), 'X');
    setInputValue(mustQuery<HTMLInputElement>(card, '#events-brand-match-name'), 'x');
    setFileInput(brandFileInput, brandFile);
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(session.notify).toHaveBeenCalledWith('refresh failed', 'danger');
    expect(fixture.nativeElement.querySelector('app-event-brands-card')).not.toBeNull();
  });
});
