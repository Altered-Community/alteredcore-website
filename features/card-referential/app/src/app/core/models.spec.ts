import { describe, expect, it } from 'vitest';
import {
  composeEffectTexts,
  familyNumberOf,
  localizedValue,
  raritySegmentOf,
  resolveEffectText,
  type KeywordEntry,
  type ReminderEntry,
} from './models';

describe('models helpers', () => {
  it('extracts rarity segment and family number from ALT_ and FAN_ references', () => {
    expect(raritySegmentOf('ALT_CORE_B_AX_04_C')).toBe('C');
    expect(raritySegmentOf('FAN_REUNION_A_MU_12_R2')).toBe('R2');
    expect(familyNumberOf('FAN_REUNION_B_YZ_07_E')).toBe('07');
  });

  it('picks localized value with fallback to en_US and first value', () => {
    expect(localizedValue({ en_US: 'Kelon', fr_FR: 'Kélon' }, 'fr')).toBe('Kélon');
    expect(localizedValue({ en_US: 'Kelon' }, 'fr')).toBe('Kelon');
    expect(localizedValue({ it_IT: 'Kelone' }, 'en')).toBe('Kelone');
    expect(localizedValue(undefined, 'en')).toBe('');
  });

  it('resolves [KEYWORD] and $[KEYWORD] tokens per locale with reminders', () => {
    const keywords: KeywordEntry[] = [
      {
        reference: 'FLEETING',
        displayWeb: { en_US: 'Fleeting', fr_FR: 'Fugace' },
        description: { en_US: 'Discard when leaving play.', fr_FR: 'Défaussez en quittant le jeu.' },
      },
      {
        reference: 'RESUPPLY',
        displayWeb: { en_US: 'Resupply', fr_FR: 'Ravitaillement' },
        description: { en_US: 'Put top card in Reserve.', fr_FR: 'Mettez en Réserve.' },
      },
    ];
    const kwMap = new Map(keywords.map((k) => [k.reference, k]));

    expect(resolveEffectText('[FLEETING] $[RESUPPLY] [UNKNOWN]', 'fr_FR', kwMap)).toBe(
      '[Fugace] [Ravitaillement] [UNKNOWN] (Mettez en Réserve.)',
    );

    const composed = composeEffectTexts(
      [
        {
          slot: 'MAIN_EFFECT',
          trigger: { text: { en_US: '{J}', fr_FR: '{J}' } },
          condition: null,
          output: { text: { en_US: '$[RESUPPLY]', fr_FR: '$[RESUPPLY]' } },
        },
        {
          slot: 'ECHO_EFFECT',
          trigger: null,
          condition: null,
          output: { text: { en_US: '{D} [FLEETING]' } },
        },
      ],
      keywords,
    );

    expect(composed.mainEffect['fr_FR']).toBe('{J} [Ravitaillement] (Mettez en Réserve.)');
    expect(composed.echoEffect['fr_FR']).toBe('{D} [Fugace]');
    expect(composed.echoEffect['en_US']).toBe('{D} [Fleeting]');
  });

  it('skips [] sentinel fragments and renders end, inline, and {X} reminders from the reminder catalog', () => {
    const keywords: KeywordEntry[] = [
      {
        reference: 'TOUGH_2',
        displayWeb: { en_US: 'Tough 2', fr_FR: 'Coriace 2' },
      },
    ];
    const reminders: ReminderEntry[] = [
      {
        id: 'R034',
        concept: null,
        kind: 'card',
        position: 'end',
        text: {
          en_US: 'Choose after seeing the result.',
          fr_FR: 'Choisissez après avoir vu le résultat.',
        },
      },
      {
        id: 'R010',
        concept: 'TOUGH',
        kind: 'generic',
        position: 'inline',
        text: {
          en_US: 'Opponents must pay {X} more to target me.',
          fr_FR: 'Les adversaires paient {X} de plus pour me cibler.',
        },
      },
    ];

    const composed = composeEffectTexts(
      [
        {
          slot: 'MAIN_EFFECT',
          trigger: { text: { en_US: '[]', fr_FR: '[]' } },
          condition: { text: { en_US: '[]', fr_FR: '[]' } },
          output: {
            text: {
              en_US: 'If you would roll a die, you may add 1 to its result.',
              fr_FR: 'Si vous deviez lancer un dé, vous pouvez ajouter 1 au résultat.',
            },
          },
          reminders: ['R034'],
        },
        {
          slot: 'MAIN_EFFECT',
          trigger: { text: { en_US: '{J}', fr_FR: '{J}' } },
          condition: null,
          output: {
            text: {
              en_US: '[TOUGH_2]. Draw a card.',
              fr_FR: '[TOUGH_2]. Piochez une carte.',
            },
          },
          reminders: ['R010'],
        },
      ],
      keywords,
      reminders,
    );

    expect(composed.mainEffect['en_US']).toBe(
      'If you would roll a die, you may add 1 to its result. (Choose after seeing the result.)\n' +
        '{J} [Tough 2] (Opponents must pay {2} more to target me.). Draw a card.',
    );
    expect(composed.mainEffect['fr_FR']).toBe(
      'Si vous deviez lancer un dé, vous pouvez ajouter 1 au résultat. (Choisissez après avoir vu le résultat.)\n' +
        '{J} [Coriace 2] (Les adversaires paient {2} de plus pour me cibler.). Piochez une carte.',
    );
  });
});
