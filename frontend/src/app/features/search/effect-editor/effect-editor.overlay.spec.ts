import { TestBed } from '@angular/core/testing';
import { of, throwError, type Observable } from 'rxjs';
import type { AbilityRef, EffectBlock } from '../../shared/domain/card-filters';
import { CardCatalogService, NO_CONDITION, toAbilityRefs, type AbilityKind } from '../../shared/domain/card-catalog.service';
import type { CardSearchParams, EffectFilterBlock } from '../../shared/domain/models';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcOverlayRef, type AcStepConfig } from '../../../ui/overlay';
import type { AbilityPickerData } from '../ability-picker/ability-picker.overlay';
import { EffectEditorOverlay, type EffectEditorData } from './effect-editor.overlay';

const MAIN: AbilityRef = { id: 1, text: 'Joué depuis la Main' };
const EXPEDITION: AbilityRef = { id: 2, text: 'Quitte la zone d’Expédition' };
const RAVITAILLEZ: AbilityRef = { id: 3, text: 'Ravitaillez' };
const SABOTEZ: AbilityRef = { id: 4, text: 'Sabotez' };

/** The API rows the editor reads, through the real mapper. */
const ROWS: Record<AbilityKind, { alteredId: number; text: { fr: string } }[]> = {
  triggers: [
    { alteredId: 22, text: { fr: '{H}' } },
    { alteredId: 1, text: { fr: '{R}' } },
    { alteredId: 24, text: { fr: '{J}' } },
    { alteredId: 17, text: { fr: 'Au Crépuscule ' } },
  ],
  conditions: [
    { alteredId: 191, text: { fr: '[]' } },
    { alteredId: 188, text: { fr: 'Si vous contrôlez un jeton :' } },
  ],
  effects: [
    { alteredId: 3, text: { fr: 'Ravitaillez' } },
    { alteredId: 4, text: { fr: 'Sabotez' } },
    { alteredId: 5, text: { fr: 'Piochez une carte.' } },
  ],
};
const api = (kind: AbilityKind) => of(toAbilityRefs(ROWS[kind], kind === 'conditions' ? NO_CONDITION : undefined));
const EMPTY: EffectBlock = { id: 'e1', triggers: [], conditions: [], effects: [] };

type Narrow = (query: CardSearchParams, index: number, block: EffectFilterBlock, kind: AbilityKind) => Observable<Set<number>>;

function setup(
  effect: EffectBlock,
  abilities: (kind: AbilityKind) => Observable<AbilityRef[]> = () => of([]),
  narrow?: { query: CardSearchParams; index: number; narrowAbilities: Narrow },
  width = 1440,
) {
  const ref = new AcOverlayRef<EffectBlock, EffectEditorData>({ effect, index: narrow?.index ?? 0, query: narrow?.query });
  TestBed.configureTestingModule({
    imports: [EffectEditorOverlay],
    providers: [
      { provide: AcOverlayRef, useValue: ref },
      { provide: CardCatalogService, useValue: { abilities, narrowAbilities: narrow?.narrowAbilities } },
    ],
  });
  TestBed.inject(AcBreakpointService).setWidth(width);
  const fixture = TestBed.createComponent(EffectEditorOverlay);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const detect = () => fixture.detectChanges();
  return { fixture, ref, el, detect };
}

const text = (node: Element) => node.textContent!.replace(/[-]/g, '').trim();

/** What a criterion card (or the compact criterion) shows: values and « ou », in order. */
function sequence(values: Element): string[] {
  return [...values.children].map((c) => (c.classList.contains('or') ? 'ou' : c.classList.contains('empty') ? `empty:${text(c)}` : `value:${text(c)}`));
}

const cards = (el: HTMLElement) => [...el.querySelectorAll('.card')];
const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLLabelElement>('ac-check-list .option')];
const listed = (el: HTMLElement) => rows(el).map(text);
function select(el: HTMLElement, label: string, detect: () => void) {
  [...el.querySelectorAll<HTMLButtonElement>('.card-head')].find((b) => b.textContent!.includes(label))!.click();
  detect();
}
function check(el: HTMLElement, value: string, detect: () => void) {
  rows(el)
    .find((r) => text(r) === value)!
    .querySelector('input')!
    .click();
  detect();
}

describe('EffectEditorOverlay window', () => {
  it('shows each criterion with its values joined by « ou », or what it matches when empty', () => {
    const { el } = setup({ id: 'e1', triggers: [], conditions: [MAIN], effects: [RAVITAILLEZ, SABOTEZ] });
    expect(cards(el).map((c) => text(c.querySelector('.card-head')!))).toEqual(['Quand · déclencheur', 'Si · condition', 'Alors · effet']);
    expect(cards(el).map((c) => sequence(c.querySelector('ac-or-values')!))).toEqual([
      ['empty:Tous les déclencheurs'],
      [`value:${MAIN.text}`],
      [`value:${RAVITAILLEZ.text}`, 'ou', `value:${SABOTEZ.text}`],
    ]);
  });

  it('lists the checkboxes of the selected criterion, triggers first, with their glyphs', () => {
    const { el, detect } = setup(EMPTY, api);
    expect(el.querySelector('.card.on')?.textContent).toContain('Quand');
    const glyphs = Object.fromEntries(rows(el).map((r) => [text(r), r.querySelector('.glyph')?.textContent ?? null]));
    expect(glyphs).toEqual({
      'Joué depuis la Main': '',
      'Joué depuis la Réserve': '',
      'Quand j’entre en jeu': '',
      'Au Crépuscule': null,
    });
    select(el, 'Alors', detect);
    expect(listed(el)).toEqual(['Piochez une carte.', 'Ravitaillez', 'Sabotez']);
  });

  it('checks several values in a row: the list stays, rows keep their place, the card fills with « ou »', () => {
    const { el, ref, detect } = setup(EMPTY, api);
    select(el, 'Alors', detect);
    const before = listed(el);
    check(el, 'Sabotez', detect);
    check(el, 'Ravitaillez', detect);
    check(el, 'Piochez une carte.', detect);
    expect(listed(el)).toEqual(before);
    expect(rows(el).map((r) => r.querySelector('input')!.checked)).toEqual([true, true, true]);
    expect(sequence(cards(el)[2].querySelector('ac-or-values')!)).toEqual(['value:Sabotez', 'ou', 'value:Ravitaillez', 'ou', 'value:Piochez une carte.']);
    check(el, 'Ravitaillez', detect);

    let applied: EffectBlock | undefined;
    ref.dialogRef = { close: (v) => (applied = v as EffectBlock) };
    el.querySelector<HTMLButtonElement>('.ac-overlay-footer button:last-child')!.click();
    expect(applied?.effects.map((a) => a.text)).toEqual(['Sabotez', 'Piochez une carte.']);
  });

  it('offers « Sans condition » first and applies it as the empty condition', () => {
    const { el, ref, detect } = setup(EMPTY, api);
    select(el, 'Si', detect);
    expect(listed(el)[0]).toBe('Sans condition');
    check(el, 'Sans condition', detect);
    expect(sequence(cards(el)[1].querySelector('ac-or-values')!)).toEqual(['value:Sans condition']);

    let applied: EffectBlock | undefined;
    ref.dialogRef = { close: (v) => (applied = v as EffectBlock) };
    el.querySelector<HTMLButtonElement>('.ac-overlay-footer button:last-child')!.click();
    expect(applied?.conditions).toEqual([{ id: 191, text: 'Sans condition' }]);
  });

  it('removes a value from its card, and Enter in the search checks the first match', () => {
    const { el, detect } = setup({ ...EMPTY, triggers: [MAIN, EXPEDITION] }, api);
    cards(el)[0].querySelector<HTMLButtonElement>('ac-or-values button')!.click();
    detect();
    expect(sequence(cards(el)[0].querySelector('ac-or-values')!)).toEqual([`value:${EXPEDITION.text}`]);

    const search = el.querySelector<HTMLInputElement>('ac-check-list input[type=search]')!;
    search.value = 'crep';
    search.dispatchEvent(new Event('input'));
    detect();
    expect(listed(el)).toEqual(['Au Crépuscule']);
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    detect();
    expect(search.value).toBe('');
    expect(listed(el)).toHaveLength(4);
    expect(sequence(cards(el)[0].querySelector('ac-or-values')!)).toEqual([`value:${EXPEDITION.text}`, 'ou', 'value:Au Crépuscule']);
  });
});

describe('EffectEditorOverlay compact', () => {
  it('shows each criterion with « ou » and opens its checkbox list as a step sharing the picked values', () => {
    const { el, ref, detect } = setup({ ...EMPTY, effects: [RAVITAILLEZ, SABOTEZ] }, api, undefined, 390);
    expect(el.querySelector('.cols')).toBeNull();
    const crits = [...el.querySelectorAll('.crit')];
    expect(crits.map((c) => c.querySelector('.add')!.textContent!.trim())).toEqual(['Ajouter un déclencheur', 'Ajouter une condition', 'Ajouter un effet']);
    expect(sequence(crits[2].querySelector('ac-or-values')!)).toEqual(['value:Ravitaillez', 'ou', 'value:Sabotez']);

    let step: AcStepConfig<AbilityPickerData> | undefined;
    ref.stepOpener = (_c, config) => {
      step = config as AcStepConfig<AbilityPickerData>;
      return new AcOverlayRef(config.data);
    };
    crits[2].querySelector<HTMLButtonElement>('.add')!.click();
    expect(step?.title).toBe('Alors');
    expect(step?.subtitle).toBe('effet');
    expect(step?.data?.options().map((o) => o.text)).toEqual(['Piochez une carte.', 'Ravitaillez', 'Sabotez']);
    step!.data!.picked.update((v) => [...v, { id: 5, text: 'Piochez une carte.' }]);
    detect();
    expect(sequence(el.querySelectorAll('.crit')[2].querySelector('ac-or-values')!)).toEqual(['value:Ravitaillez', 'ou', 'value:Sabotez', 'ou', 'value:Piochez une carte.']);
  });
});

describe('EffectEditorOverlay narrowing', () => {
  const query: CardSearchParams = { factions: ['AX'], sets: [], effects: [] };

  it('lists only the values the API says still give a card, with the block as picked', () => {
    const calls: { index: number; block: EffectFilterBlock; kind: AbilityKind }[] = [];
    const allowed: Record<AbilityKind, number[]> = { triggers: [24, 17], conditions: [188], effects: [] };
    const narrowAbilities: Narrow = (_q, index, block, kind) => {
      calls.push({ index, block, kind });
      return of(new Set(allowed[kind]));
    };
    const { el, detect } = setup({ ...EMPTY, effects: [RAVITAILLEZ] }, api, { query, index: 1, narrowAbilities });
    expect(listed(el)).toEqual(['Au Crépuscule', 'Quand j’entre en jeu']);
    select(el, 'Si', detect);
    expect(listed(el)).toEqual(['Si vous contrôlez un jeton']);
    // A picked value stays on its card even when the API no longer offers it.
    select(el, 'Alors', detect);
    expect(listed(el)).toEqual([]);
    expect(cards(el)[2].textContent).toContain('Ravitaillez');
    expect(calls).toEqual(
      (['triggers', 'conditions', 'effects'] as AbilityKind[]).map((kind) => ({ index: 1, block: { triggers: [], conditions: [], effects: [3] }, kind })),
    );
  });

  it('lazy-narrows only the active criterion, deduplicating unchanged tabs and never narrowing the list being checked (WND-046)', () => {
    const asked: [AbilityKind, EffectFilterBlock][] = [];
    const narrowAbilities: Narrow = (_q, _i, block, kind) => {
      asked.push([kind, block]);
      return kind === 'conditions' ? throwError(() => new Error('down')) : of(new Set(kind === 'triggers' ? [24, 22] : [3, 4, 5]));
    };
    const { el, detect } = setup(EMPTY, api, { query, index: 0, narrowAbilities });
    // Opening on desktop only narrows the active 'triggers' tab (1 request, not 3).
    expect(asked.map(([kind]) => kind)).toEqual(['triggers']);
    const before = listed(el);
    asked.length = 0;
    check(el, 'Quand j’entre en jeu', detect);
    check(el, 'Joué depuis la Main', detect);
    expect(listed(el)).toEqual(before);
    // Inactive tabs are not requested while checking triggers.
    expect(asked).toEqual([]);
    // Switching to 'Si' narrows conditions once with both triggers; error keeps full list.
    select(el, 'Si', detect);
    expect(asked).toEqual([['conditions', { triggers: [24, 22], conditions: [], effects: [] }]]);
    expect(listed(el)).toEqual(['Sans condition', 'Si vous contrôlez un jeton']);
    // Switching to 'Alors' narrows effects once with both triggers.
    select(el, 'Alors', detect);
    expect(asked.at(-1)).toEqual(['effects', { triggers: [24, 22], conditions: [], effects: [] }]);
    // Returning to 'Quand' with unchanged conditions/effects reuses cache (0 extra requests).
    const countBefore = asked.length;
    select(el, 'Quand', detect);
    expect(asked.length).toBe(countBefore);
  });

  it('shows every value without the search it belongs to, or for an exact reference', () => {
    const narrowAbilities: Narrow = () => {
      throw new Error('not called');
    };
    const { el } = setup(EMPTY, api, { query: { ...query, q: 'ALT_CORE_B_AX_04_U_1' }, index: 0, narrowAbilities });
    expect(listed(el)).toHaveLength(4);
  });

  it('pre-narrows triggers on open in compact mode and lazily narrows other criteria when their step opens', () => {
    const asked: { index: number; kind: AbilityKind; block: EffectFilterBlock }[] = [];
    const narrowAbilities: Narrow = (_q, index, block, kind) => {
      asked.push({ index, kind, block });
      return of(new Set(kind === 'triggers' ? (block.effects.length ? [24] : [24, 17]) : [3, 5]));
    };
    const { ref, el, detect } = setup(EMPTY, api, { query, index: 0, narrowAbilities }, 390);
    // Opening in compact mode narrows only 'triggers' immediately (1 request, not 0 and not 3).
    expect(asked).toEqual([{ index: 0, kind: 'triggers', block: { triggers: [], conditions: [], effects: [] } }]);

    let step: AcStepConfig<AbilityPickerData> | undefined;
    ref.openStep = ((_c: unknown, config: AcStepConfig<AbilityPickerData>) => {
      step = config;
      return new AcOverlayRef(config.data);
    }) as typeof ref.openStep;

    const crits = el.querySelectorAll('.crit');
    // Opening 'Alors' lazily narrows effects; picking an effect does not refire inactive criteria yet.
    crits[2].querySelector<HTMLButtonElement>('.add')!.click();
    detect();
    expect(asked.at(-1)).toEqual({ index: 0, kind: 'effects', block: { triggers: [], conditions: [], effects: [] } });
    expect(step?.data?.options().map((o) => o.text)).toEqual(['Piochez une carte.', 'Ravitaillez']);
    const beforePick = asked.length;
    step!.data!.picked.set([RAVITAILLEZ]);
    detect();
    expect(asked.length).toBe(beforePick);

    // Opening 'Quand' afterward re-narrows triggers with the newly picked effect.
    crits[0].querySelector<HTMLButtonElement>('.add')!.click();
    detect();
    expect(asked.at(-1)).toEqual({ index: 0, kind: 'triggers', block: { triggers: [], conditions: [], effects: [3] } });
    expect(step?.data?.options().map((o) => o.text)).toEqual(['Quand j’entre en jeu']);
  });

  it('pre-narrows triggers for slot 1 on open in compact mode', () => {
    const asked: { index: number; kind: AbilityKind }[] = [];
    const narrowAbilities: Narrow = (_q, index, _block, kind) => {
      asked.push({ index, kind });
      return of(new Set([24]));
    };
    setup(EMPTY, api, { query, index: 1, narrowAbilities }, 390);
    expect(asked).toEqual([{ index: 1, kind: 'triggers' }]);
  });

  it('still narrows for partial ALT_ prefixes and retries after a transient narrowing error', () => {
    let attempts = 0;
    const narrowAbilities: Narrow = (_q, _i, _block, kind) => {
      if (kind === 'triggers') {
        attempts++;
        return attempts === 1 ? throwError(() => new Error('transient')) : of(new Set([17]));
      }
      return of(new Set([188]));
    };
    const { el, detect } = setup(EMPTY, api, { query: { ...query, q: 'ALT_CORE' }, index: 0, narrowAbilities });
    // Partial prefix ALT_CORE is not an exact reference -> narrowing runs and handles transient error.
    expect(attempts).toBe(1);
    expect(listed(el)).toHaveLength(4);
    // Switching away and back retries the failed narrowing call.
    select(el, 'Si', detect);
    select(el, 'Quand', detect);
    expect(attempts).toBe(2);
    expect(listed(el)).toEqual(['Au Crépuscule']);
  });
});
