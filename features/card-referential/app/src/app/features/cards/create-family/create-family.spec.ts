import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, NextNumberResponse } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE, EMBED_MOUNT } from '../../../embed/host';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { CreateFamily } from './create-family';

describe('CreateFamily', () => {
  const getNextNumber = vi.fn<CardApiService['getNextNumber']>();
  const createFamily = vi.fn<CardApiService['createFamily']>();
  const searchEffectFragments = vi.fn<CardApiService['searchEffectFragments']>();

  beforeEach(() => {
    getNextNumber.mockReset();
    createFamily.mockReset();
    searchEffectFragments.mockReset();
    getNextNumber.mockResolvedValue({
      setReference: 'FAN1',
      factionReference: 'AX',
      formatted: '07',
      nextNumber: 7,
      usedNumbers: ['01', '02'],
    });
    searchEffectFragments.mockResolvedValue({
      items: [
        {
          idGd: 192,
          type: 'Trigger',
          slot: 'ECHO_EFFECT',
          keywordReference: null,
          text: { en_US: '{D} :', fr_FR: '{D} :' },
        },
      ],
      total: 1,
      page: 1,
      pageSize: 1,
    });

    TestBed.configureTestingModule({
      imports: [CreateFamily],
      providers: [
        {
          provide: ALTERED_CORE,
          useValue: {
            version: 1,
            baseUrl: '',
            siteName: 'AlteredCore',
            lang: 'fr',
            theme: 'dark',
            csrf: 'tok',
            services: {},
            page: {
              plugin: 'card-referential',
              slug: 'cardref-cards',
              basePath: '',
              subPath: '',
              assetsUrl: '',
              apiUrl: '/api/card-referential/',
              mount: 'shadow',
            },
            fetch: globalThis.fetch,
            setTitle: () => undefined,
            getMount: () => {
              throw new Error('unused');
            },
          },
        },
        { provide: EMBED_MOUNT, useValue: { root: document, host: document.body } },
        {
          provide: CardApiService,
          useValue: { getNextNumber, createFamily, searchEffectFragments },
        },
      ],
    });

    const store = TestBed.inject(ReferentialStore);
    store.context.set({
      configured: true,
      lang: 'fr',
      actor: 'alice',
      actorId: 'u1',
      cdnUrl: 'https://cdn.alteredcore.org',
      communityCdnUrl: 'https://cdn.alteredcore.org',
      csrf: 'tok',
      sections: {
        cards: { access: true, canEdit: true, canPublish: true },
        effects: { access: true, canEdit: true },
        catalog: { access: true, canEdit: true },
        lore: { access: true, canEdit: true },
        rulings: { access: true, canEdit: true },
        history: { access: true, canEdit: true },
        releases: { access: true, canEdit: true },
      },
    } as AdminContext);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setReferentials(): void {
    const store = TestBed.inject(ReferentialStore);
    store.referentials.set({
      factions: [
        { reference: 'AX', name: { en_US: 'Axiom' } },
        { reference: 'BR', name: { en_US: 'Bravos' } },
      ],
      cardTypes: [{ reference: 'CHARACTER', name: { en_US: 'Character' } }],
      cardSubTypes: [],
      rarities: [{ reference: 'C', name: { en_US: 'Common' } }],
      products: [{ reference: 'B', name: { en_US: 'Booster' } }],
      sets: [
        {
          reference: 'CORE',
          name: { en_US: 'Core' },
          isBaseSet: true,
          origin: 'Official',
          organizationReference: 'EQ',
        },
        {
          reference: 'FAN1',
          name: { en_US: 'Fan Set' },
          isBaseSet: false,
          origin: 'FanContent',
          organizationReference: 'CM',
        },
      ],
      organizations: [],
      keywords: [],
    });
  }

  it('initializes setReference when referentials load asynchronously (&new=1 deep-link)', async () => {
    const fixture = TestBed.createComponent(CreateFamily);
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      setReference: () => string;
      numberFormatted: () => string;
    };
    expect(comp.setReference()).toBe('');

    // Simulate async referentials arrival
    setReferentials();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    // FanContent set comes first
    expect(comp.setReference()).toBe('FAN1');
    expect(getNextNumber).toHaveBeenCalledWith('FAN1', 'AX');
    expect(comp.numberFormatted()).toBe('07');
    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#cr-new-set');
    expect(select?.value).toBe('FAN1');
  });

  it('ignores out-of-order refreshNextNumber responses and surfaces errors visibly', async () => {
    setReferentials();
    let resolveFirst!: (val: NextNumberResponse) => void;
    let resolveSecond!: (val: NextNumberResponse) => void;
    getNextNumber
      .mockReturnValueOnce(
        new Promise<NextNumberResponse>((res) => {
          resolveFirst = res;
        }),
      )
      .mockReturnValueOnce(
        new Promise<NextNumberResponse>((res) => {
          resolveSecond = res;
        }),
      );

    const fixture = TestBed.createComponent(CreateFamily);
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      numberFormatted: () => string;
      nextNumberError: () => string | null;
      onSetOrFactionChange: (s?: string, f?: string) => Promise<void>;
    };

    const p2 = comp.onSetOrFactionChange(undefined, 'BR');
    resolveSecond({
      setReference: 'FAN1',
      factionReference: 'BR',
      formatted: '99',
      nextNumber: 99,
      usedNumbers: ['98'],
    });
    await p2;
    resolveFirst({
      setReference: 'FAN1',
      factionReference: 'AX',
      formatted: '01',
      nextNumber: 1,
      usedNumbers: [],
    });
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(comp.numberFormatted()).toBe('99');

    getNextNumber.mockRejectedValueOnce(new Error('CardApi down'));
    await comp.onSetOrFactionChange('CORE', 'AX');
    fixture.detectChanges();
    expect(comp.nextNumberError()).toContain('CardApi down');
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
      'CardApi down',
    );
  });

  it('resets defaultEchoTriggerPromise cache after failure so subsequent echo line retries', async () => {
    setReferentials();
    searchEffectFragments
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValueOnce({
        items: [
          {
            idGd: 192,
            type: 'Trigger',
            slot: 'ECHO_EFFECT',
            keywordReference: null,
            text: { en_US: '{D} :', fr_FR: '{D} :' },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 1,
      });

    const fixture = TestBed.createComponent(CreateFamily);
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      lines: () => { uid: number; trigger: { id: number } | null }[];
      addLine: (slot: 'MAIN_EFFECT' | 'ECHO_EFFECT') => void;
      removeLine: (uid: number) => void;
    };

    comp.addLine('ECHO_EFFECT');
    await new Promise((r) => setTimeout(r, 0));
    expect(comp.lines()[0].trigger).toBeNull();

    comp.removeLine(comp.lines()[0].uid);
    comp.addLine('ECHO_EFFECT');
    await new Promise((r) => setTimeout(r, 0));
    expect(comp.lines()[0].trigger?.id).toBe(192);
    expect(searchEffectFragments).toHaveBeenCalledTimes(2);
  });

  it('supports arrow-key tab navigation and confirms before discarding unsaved edits', async () => {
    setReferentials();
    const fixture = TestBed.createComponent(CreateFamily);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('aria-controls')).toBe('cr-new-panel-en_US');

    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');

    const comp = fixture.componentInstance as unknown as {
      setNameLoc: (loc: 'en_US', val: string) => void;
      onCancel: () => Promise<void>;
    };
    const confirm = TestBed.inject(ConfirmService);
    const askSpy = vi.spyOn(confirm, 'ask').mockResolvedValue(false);
    const cancelSpy = vi.fn();
    fixture.componentInstance.cancelled.subscribe(cancelSpy);

    comp.setNameLoc('en_US', 'Draft Card');
    await comp.onCancel();
    expect(askSpy).toHaveBeenCalledTimes(1);
    expect(cancelSpy).not.toHaveBeenCalled();

    askSpy.mockResolvedValueOnce(true);
    await comp.onCancel();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });
});
