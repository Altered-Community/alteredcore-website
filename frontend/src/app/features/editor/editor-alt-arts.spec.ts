import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import { AuthSession } from '../../core/auth/auth.service';
import { DeckStore } from '../shared/domain/deck-store';
import { printKey } from '../shared/domain/deck-prints';
import type { Card, HydratedLine } from '../shared/domain/models';
import { OwnershipApiService, type AltArtChoice, type AltArtPreferenceSaved } from '../shared/domain/ownership-api.service';
import { EditorAltArts } from './editor-alt-arts';

const BASE = 'ALT_CORE_B_AX_04_C';
const ALT = 'ALT_DUSTERTOP_P_AX_04_C';
const NONE = 'ALT_CORE_A_AX_04_C';
const kelon: AltArtChoice = {
  family: { familyId: 302, faction: 'AX', rarity: 'C' },
  options: {
    options: [
      { reference: BASE, ownedQuantity: null },
      { reference: ALT, ownedQuantity: 2 },
      { reference: NONE, ownedQuantity: 0 },
    ],
    slots: [1, 2, 3].map((slotIndex) => ({ slotIndex, reference: ALT })),
  },
};
const card = (reference: string): Card => ({ reference, name: 'Élémentaire de Kélon' });

describe('EditorAltArts', () => {
  let answers: Subject<Record<string, AltArtChoice>>;
  let preferenceSaved$: Subject<AltArtPreferenceSaved>;
  let deckId: ReturnType<typeof signal<string | null>>;
  let lines: ReturnType<typeof signal<HydratedLine[]>>;
  let pins: ReturnType<typeof signal<ReadonlyMap<string, readonly string[]>>>;
  let familyAdds: number[];
  let directAdds: [string, number][];
  let pinned: (readonly string[])[];
  let shown: Record<string, AltArtChoice>[];
  let preferences: [AltArtChoice['family'], string[]][];
  let preferenceFails: boolean;
  let cleared: number;

  function setup(): EditorAltArts {
    answers = new Subject();
    preferenceSaved$ = new Subject();
    deckId = signal<string | null>('deck-1');
    lines = signal<HydratedLine[]>([]);
    pins = signal<ReadonlyMap<string, readonly string[]>>(new Map());
    familyAdds = [];
    directAdds = [];
    pinned = [];
    shown = [];
    preferences = [];
    preferenceFails = false;
    cleared = 0;
    TestBed.configureTestingModule({
      providers: [
        EditorAltArts,
        { provide: AuthSession, useValue: { isLoggedIn: () => true } },
        {
          provide: OwnershipApiService,
          useValue: {
            baseUrl: '/ownership',
            altArtChoices: () => answers,
            preferenceSaved$,
            setAltArtPreference: (family: AltArtChoice['family'], refs: string[]) =>
              preferenceFails ? throwError(() => new Error('down')) : (preferences.push([family, refs]), of(undefined)),
          },
        },
        {
          provide: DeckStore,
          useValue: {
            deckId,
            lines,
            pins,
            hero: signal(null),
            editable: signal(true),
            owned: signal(true),
            familyCap: () => 3,
            maxFor: () => 1,
            quantityOf: (ref: string) => lines().find((l) => l.card.reference === ref)?.quantity ?? 0,
            pinsOf: (c: Pick<Card, 'reference'>) => pins().get(printKey(c.reference)) ?? [],
            setQuantity: (c: Card, n: number) => directAdds.push([c.reference, n]),
            setFamilyQuantity: (_card: Card, _choice: AltArtChoice, _members: Set<string>, n: number) => familyAdds.push(n),
            pinPrints: (c: Card, _choice: AltArtChoice | null, _members: Set<string>, prints: readonly string[]) => {
              pinned.push(prints);
              pins.set(prints.length ? new Map([[printKey(c.reference), prints]]) : new Map());
            },
            showPreferences: (choices: Record<string, AltArtChoice>) => shown.push(choices),
            clearPins: () => (cleared++, true),
          },
        },
      ],
    });
    return TestBed.inject(EditorAltArts);
  }

  function ready(alt: EditorAltArts, copies = 2): void {
    alt.request([BASE]);
    answers.next({ [BASE]: kelon });
    lines.set([{ card: card(BASE), quantity: copies }]);
  }

  it('waits for a card’s family before adding a copy, so that it takes its preferred alt art', () => {
    const alt = setup();
    alt.request([BASE]);
    alt.setQuantity(card(BASE), 1);
    expect(familyAdds).toEqual([]);
    answers.next({ [BASE]: kelon });
    expect(familyAdds).toEqual([1]);
  });

  it('gives a family card the whole limit of its card, and a print what its card leaves', () => {
    const alt = setup();
    ready(alt);
    expect(alt.maxFor(card(BASE), true)).toBe(3);
    expect(alt.maxFor(card(ALT), false)).toBe(1);
    expect(alt.familyQuantity(card(BASE))).toBe(2);
  });

  it('shows the player’s preferences for the copies the deck does not pin, once the families are known', () => {
    const alt = setup();
    ready(alt);
    TestBed.tick();
    expect(shown.at(-1)).toEqual({ [BASE]: kelon });
  });

  it('« Pour ce deck »: pins the brush’s cards for the deck’s copies, the preferences unchanged', () => {
    const alt = setup();
    ready(alt);
    expect(alt.cardsFor(kelon)).toEqual([ALT, ALT, ALT]);
    alt.setCards(card(BASE), [BASE, NONE, ALT], 'deck').subscribe();
    expect(pinned).toEqual([[BASE, NONE]]);
    expect(preferences).toEqual([]);
    expect(alt.cardsFor(kelon)).toEqual([BASE, NONE, ALT]);
    expect(alt.followsPreferences(kelon)).toBe(false);
  });

  it('« Pour ce deck »: forces the base art over a player’s default alt art (a pin on the canonical print)', () => {
    const alt = setup();
    ready(alt);
    alt.setCards(card(BASE), [BASE, BASE, BASE], 'deck').subscribe();
    expect(pinned).toEqual([[BASE, BASE]]);
    expect(alt.followsPreferences(kelon)).toBe(false);
    expect(alt.cardsFor(kelon)).toEqual([BASE, BASE, ALT]);
    alt.resetCards(card(BASE));
    expect(pinned.at(-1)).toEqual([]);
    expect(alt.followsPreferences(kelon)).toBe(true);
  });

  it('« Partout »: saves the player’s preferences and drops the deck’s own choice for the card', () => {
    const alt = setup();
    ready(alt);
    alt.setCards(card(BASE), [NONE], 'deck').subscribe();
    alt.setCards(card(BASE), [BASE, BASE, ALT], 'global').subscribe();
    expect(preferences).toEqual([[kelon.family, [BASE, BASE, ALT]]]);
    expect(pinned.at(-1)).toEqual([]);
    expect(alt.followsPreferences(kelon)).toBe(true);
    // Every print of the family has the new preferences.
    expect(alt.cardsFor(alt.choiceFor(ALT)!)).toEqual([BASE, BASE, ALT]);
  });

  it('« Partout » refused: the error reaches the brush, nothing changes', () => {
    const alt = setup();
    ready(alt);
    preferenceFails = true;
    let failed = false;
    alt.setCards(card(BASE), [BASE, BASE, BASE], 'global').subscribe({ error: () => (failed = true) });
    expect(failed).toBe(true);
    expect(alt.cardsFor(kelon)).toEqual([ALT, ALT, ALT]);
    expect(pinned).toEqual([]);
  });

  it('« Utiliser mes arts par défaut » unpins the card; « Arts par défaut » unpins the whole deck', () => {
    const alt = setup();
    ready(alt);
    alt.setCards(card(BASE), [NONE], 'deck').subscribe();
    alt.resetCards(card(BASE));
    expect(pinned.at(-1)).toEqual([]);
    TestBed.tick();
    let applied: boolean | undefined;
    alt.applyDefaults().subscribe((a) => (applied = a));
    expect(applied).toBe(true);
    expect(cleared).toBe(1);
  });

  it('gives a brush to a card with several illustrations of an editable deck', () => {
    const alt = setup();
    ready(alt);
    expect(alt.canIllustrate(card(BASE))).toBe(true);
    expect(alt.pickerFor(card(BASE))?.pinned()).toBe(false);
  });

  it('does not query alt-art families for Unique references', () => {
    const alt = setup();
    const ownership = TestBed.inject(OwnershipApiService);
    const spy = vi.spyOn(ownership, 'altArtChoices');
    const uniqueRef = 'ALT_CORE_B_AX_04_U_1';
    alt.request([uniqueRef, BASE]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith([BASE]);
    answers.next({ [BASE]: kelon });
    expect(alt.canIllustrate(card(uniqueRef))).toBe(false);
  });

  it('marks cached sibling prints as asked so subsequent requests do not refetch them (WND-029)', () => {
    const alt = setup();
    const spy = vi.spyOn(TestBed.inject(OwnershipApiService), 'altArtChoices');
    alt.request([BASE]);
    answers.next({ [BASE]: kelon });
    expect(spy).toHaveBeenCalledTimes(1);

    alt.request([ALT, NONE]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('drops queued waiting callbacks when switching decks or on destroy, and guards setCards on deck switch (WND-029)', () => {
    const alt = setup();
    alt.request([BASE]);
    alt.setQuantity(card(BASE), 1);
    deckId.set('deck-2');
    TestBed.tick();
    answers.next({ [BASE]: kelon });
    expect(familyAdds).toEqual([]);

    // Global setCards must not unpin prints in a newly opened deck.
    const pref$ = new Subject<void>();
    vi.spyOn(TestBed.inject(OwnershipApiService), 'setAltArtPreference').mockReturnValue(pref$);
    lines.set([{ card: card(BASE), quantity: 2 }]);
    alt.setCards(card(BASE), [BASE, BASE, BASE], 'global').subscribe();
    deckId.set('deck-3');
    pref$.next();
    expect(pinned).toEqual([]);
  });

  it('allows retrying a chunk when altArtChoices errors transiently and blocks edits when locked (WND-002, WND-029)', () => {
    const alt = setup();
    const ownership = TestBed.inject(OwnershipApiService);
    const spy = vi.spyOn(ownership, 'altArtChoices').mockReturnValueOnce(throwError(() => new Error('502')));
    alt.request([BASE]);
    expect(spy).toHaveBeenCalledTimes(1);

    // Retry succeeds after transient error cleared `asked`.
    spy.mockReturnValueOnce(of({ [BASE]: kelon }));
    alt.request([BASE]);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(alt.canIllustrate(card(BASE))).toBe(true);

    // Locked blocks mutations during guest moveToAccount().
    alt.locked.set(true);
    expect(alt.canChoose()).toBe(false);
    alt.setQuantity(card(BASE), 2);
    alt.setFamilyQuantity(card(BASE), 2);
    alt.setCards(card(BASE), [BASE, BASE], 'deck').subscribe();
    alt.resetCards(card(BASE));
    expect(familyAdds).toEqual([]);
    expect(pinned).toEqual([]);
    expect(alt.controlsVisible()).toBe(true);
  });

  it('flushes queued setQuantity() fallback on altArtChoices error and guards applyDefaults() against errors and deck switch (NED-002)', () => {
    const alt = setup();
    alt.request([BASE]);
    alt.setQuantity(card(BASE), 2);
    answers.error(new Error('502'));
    expect(directAdds).toEqual([[BASE, 2]]);

    // applyDefaults() retries transient errors and resolves false instead of hanging if retry fails.
    lines.set([{ card: card(BASE), quantity: 1 }]);
    const spy = vi.spyOn(TestBed.inject(OwnershipApiService), 'altArtChoices').mockReturnValueOnce(throwError(() => new Error('503')));
    const errOut: boolean[] = [];
    alt.applyDefaults().subscribe((v) => errOut.push(v));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(errOut).toEqual([false]);
    expect(cleared).toBe(0);

    // applyDefaults() cancels and never clears pins when switching decks before ready$.
    const slow$ = new Subject<Record<string, AltArtChoice>>();
    spy.mockReturnValueOnce(slow$);
    const switchOut: boolean[] = [];
    alt.applyDefaults().subscribe((v) => switchOut.push(v));
    deckId.set('deck-2');
    TestBed.tick();
    slow$.next({ [BASE]: kelon });
    expect(switchOut).toEqual([false]);
    expect(cleared).toBe(0);
  });

  it('preserves 1-slot length for heroes in cardsFor() and syncs cached preferences on preferenceSaved$', () => {
    const heroBase = 'ALT_BISE_B_BR_02_C';
    const heroAlt = 'ALT_WCS25_P_BR_02_C';
    const heroChoice: AltArtChoice = {
      family: { familyId: 133, faction: 'BR', rarity: 'C' },
      options: {
        options: [
          { reference: heroBase, ownedQuantity: null },
          { reference: heroAlt, ownedQuantity: 3 },
        ],
        slots: [{ slotIndex: 1, reference: heroBase }],
      },
    };
    const alt = setup();
    alt.request([heroBase]);
    answers.next({ [heroBase]: heroChoice });
    expect(alt.cardsFor(alt.choiceFor(heroBase)!)).toEqual([heroBase]);

    preferenceSaved$.next({ family: heroChoice.family, slotReferences: [heroAlt] });
    expect(alt.cardsFor(alt.choiceFor(heroBase)!)).toEqual([heroAlt]);
    expect(alt.cardsFor(alt.choiceFor(heroAlt)!)).toEqual([heroAlt]);
  });

  it('blocks adding unowned non-base alt arts, caps owned alt arts, and still lets existing unowned copies be reduced', () => {
    const alt = setup();
    ready(alt, 0);

    // Unowned alt art at 0 copies: max is 0, blockedReason is set, setQuantity refuses to add.
    expect(alt.ownedQuantityOf(card(NONE))).toBe(0);
    expect(alt.maxFor(card(NONE), true)).toBe(0);
    expect(alt.blockedReason(card(NONE))).toBe('Illustration non possédée');
    alt.setQuantity(card(NONE), 1);
    expect(directAdds).toEqual([]);

    // Base print is never blocked by ownership.
    expect(alt.ownedQuantityOf(card(BASE))).toBeNull();
    expect(alt.blockedReason(card(BASE))).toBeNull();
    expect(alt.maxFor(card(BASE), true)).toBe(3);

    // Owned alt art (2 copies): blockedReason is null, setQuantity above owned is clamped to owned (2).
    expect(alt.ownedQuantityOf(card(ALT))).toBe(2);
    expect(alt.blockedReason(card(ALT))).toBeNull();
    alt.setQuantity(card(ALT), 3);
    expect(directAdds).toEqual([[ALT, 2]]);

    // Existing unowned alt art already in deck (1 copy, e.g. from import): cannot increase, can decrease to 0.
    directAdds = [];
    lines.set([{ card: card(NONE), quantity: 1 }]);
    expect(alt.blockedReason(card(NONE))).toBeNull();
    expect(alt.maxFor(card(NONE), false)).toBe(1);
    alt.setQuantity(card(NONE), 2);
    expect(directAdds).toEqual([]);
    alt.setQuantity(card(NONE), 0);
    expect(directAdds).toEqual([[NONE, 0]]);
  });
});
