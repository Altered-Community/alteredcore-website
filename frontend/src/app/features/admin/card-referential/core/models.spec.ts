import { describe, expect, it } from 'vitest';
import {
  composeEffectTexts,
  familyNumberOf,
  isAltReference,
  isFanReference,
  isValidEchoLine,
  localizedTargetLabel,
  localizedValue,
  printShortLabel,
  raritySegmentOf,
  resolveEffectText,
  type FragmentReminderEntry,
  type KeywordEntry,
  type ReminderEntry,
} from './models';

describe('models helpers', () => {
  it('extracts rarity segment and family number from ALT_ and FAN_ references', () => {
    expect(raritySegmentOf('ALT_CORE_B_AX_04_C')).toBe('C');
    expect(raritySegmentOf('FAN_REUNION_A_MU_12_R2')).toBe('R2');
    expect(raritySegmentOf('OTHER_SET_B_AX_04_C')).toBe('');
    expect(familyNumberOf('FAN_REUNION_B_YZ_07_E')).toBe('07');
    expect(familyNumberOf('BAD_REF_A_B_07_C')).toBe('');
    expect(isFanReference('fan_test_b_ax_01_c')).toBe(true);
    expect(isFanReference('ALT_CORE_B_AX_01_C')).toBe(false);
    expect(isAltReference('ALT_CORE_B_AX_01_C')).toBe(true);
    expect(
      printShortLabel({
        reference: 'FAN_TEST_B_AX_01_R2',
        setReference: 'TEST',
        productReference: 'B',
        factionReference: 'AX',
        rarityReference: 'R',
      }),
    ).toBe('TEST · B · AX · R2');
  });

  it('validates echo lines by slot or leading echo glyph', () => {
    expect(isValidEchoLine({ trigger: { slot: 'ECHO_EFFECT' } })).toBe(true);
    expect(isValidEchoLine({ trigger: { slot: 'MAIN_EFFECT', text: { en_US: '{D}' } } })).toBe(false);
    expect(isValidEchoLine({ output: { text: { en_US: '  #{I} Gain 1.' } } })).toBe(true);
    expect(isValidEchoLine({ output: { text: { en_US: '{J} Draw.' } } })).toBe(false);
  });

  it('inserts inline reminder on the second occurrence when an earlier keyword shares the display label', () => {
    const keywords: KeywordEntry[] = [
      { reference: 'DUMMY_KW', displayWeb: { en_US: 'Tough 2' } },
      { reference: 'TOUGH_2', displayWeb: { en_US: 'Tough 2' } },
    ];
    const reminders: ReminderEntry[] = [
      { id: 'R10', concept: 'TOUGH', kind: 'generic', position: 'inline', text: { en_US: 'Pay {X} more.' } },
    ];
    const res = composeEffectTexts(
      [
        {
          slot: 'MAIN_EFFECT',
          trigger: { text: { en_US: '{J}' } },
          condition: null,
          output: { text: { en_US: '[DUMMY_KW] then [TOUGH_2]. Draw a card.' } },
          reminders: ['R10'],
        },
      ],
      keywords,
      reminders,
    );
    expect(res.mainEffect['en_US']).toBe('{J} [Tough 2] then [Tough 2] (Pay {2} more.). Draw a card.');
  });

  it('picks localized value with fallback to en_US and first value', () => {
    expect(localizedValue({ en_US: 'Kelon', fr_FR: 'Kélon' }, 'fr')).toBe('Kélon');
    expect(localizedValue({ en_US: 'Kelon' }, 'fr')).toBe('Kelon');
    expect(localizedValue({ it_IT: 'Kelone' }, 'en')).toBe('Kelone');
    expect(localizedValue(undefined, 'en')).toBe('');
  });

  it('localizes history target labels from cardFamilyName with fallback to targetLabel', () => {
    const fam = {
      targetLabel: "L'Affamé (#808)",
      cardFamilyId: 808,
      cardFamilyName: { fr_FR: "L'Affamé", en_US: 'The Hungry' },
      entityType: 'card_family',
      entityKey: '808',
    };
    expect(localizedTargetLabel(fam, 'en')).toBe('The Hungry (#808)');
    expect(localizedTargetLabel(fam, 'fr')).toBe("L'Affamé (#808)");

    const printGroup = {
      targetLabel: 'Kélon · ALT_CORE_B_AX_04_C',
      cardFamilyId: 302,
      cardFamilyName: { fr_FR: 'Kélon', en_US: 'Kelon' },
      printReference: 'ALT_CORE_B_AX_04_C',
      changes: [{ entityType: 'print', entityKey: 'ALT_CORE_B_AX_04_C' }],
    };
    expect(localizedTargetLabel(printGroup, 'en')).toBe('Kelon · ALT_CORE_B_AX_04_C');
    expect(localizedTargetLabel(printGroup, 'fr')).toBe('Kélon · ALT_CORE_B_AX_04_C');

    expect(
      localizedTargetLabel(
        { targetLabel: 'Lore · Kélon', cardFamilyName: { fr_FR: 'Kélon', en_US: 'Kelon' }, entityType: 'lore_story', entityKey: 'abc' },
        'en',
      ),
    ).toBe('Lore · Kelon');

    expect(
      localizedTargetLabel(
        { targetLabel: 'Ruling · Kélon', cardFamilyName: { fr_FR: 'Kélon', en_US: 'Kelon' }, entityType: 'ruling', entityKey: 'abc' },
        'en',
      ),
    ).toBe('Ruling · Kelon');

    expect(
      localizedTargetLabel({ targetLabel: 'Set QAFORGE', cardFamilyName: null, entityType: 'set', entityKey: 'QAFORGE' }, 'en'),
    ).toBe('Set QAFORGE');

    // Family-deletion / LIFO-revert batch where print_effects/print precede card_family in ascending changes[]
    const familyDeleteBatch = {
      targetLabel: 'Carte Test (#808)',
      primaryChangeId: 12,
      cardFamilyId: 808,
      cardFamilyName: { fr_FR: 'Carte Test', en_US: 'Test Card' },
      printReference: 'FAN_QAFORGE_B_AX_01_C',
      changes: [
        { id: 10, entityType: 'print_effects', entityKey: 'FAN_QAFORGE_B_AX_01_C' },
        { id: 11, entityType: 'print', entityKey: 'FAN_QAFORGE_B_AX_01_C' },
        { id: 12, entityType: 'card_family', entityKey: '808' },
      ],
    };
    expect(localizedTargetLabel(familyDeleteBatch, 'en')).toBe('Test Card (#808)');
    expect(localizedTargetLabel(familyDeleteBatch, 'fr')).toBe('Carte Test (#808)');
    // Without primaryChangeId, still prefers card_family over earlier print_effects/print rows
    expect(localizedTargetLabel({ ...familyDeleteBatch, primaryChangeId: null }, 'en')).toBe('Test Card (#808)');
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

  it('supports printed, beginner (fragment-linked with card-wide concept dedup), and expert modes', () => {
    const keywords: KeywordEntry[] = [
      {
        reference: 'AFTER_YOU',
        displayWeb: { en_US: 'After You', fr_FR: 'Après vous' },
      },
      {
        reference: 'ASLEEP',
        displayWeb: { en_US: 'Asleep', fr_FR: 'Endormi' },
      },
      {
        reference: 'TOUGH_1',
        displayWeb: { en_US: 'Tough 1', fr_FR: 'Coriace 1' },
      },
      {
        reference: 'TOUGH_2',
        displayWeb: { en_US: 'Tough 2', fr_FR: 'Coriace 2' },
      },
    ];
    const reminders: ReminderEntry[] = [
      {
        id: 'R001',
        concept: 'DISCARD_ECHO',
        kind: 'generic',
        position: 'end',
        text: { en_US: 'Discard me from Reserve to do this.', fr_FR: 'Défaussez-moi de la Réserve pour ça.' },
      },
      {
        id: 'R038',
        concept: 'AFTER_YOU',
        kind: 'generic',
        position: 'end',
        text: { en_US: 'End your turn as if you had played a card.', fr_FR: 'Terminez votre tour comme si vous aviez joué une carte.' },
      },
      {
        id: 'R045',
        concept: null,
        kind: 'card',
        position: 'end',
        text: {
          en_US: 'Discard me from Reserve to end your turn as if you had played a card.',
          fr_FR: 'Défaussez-moi de la Réserve pour terminer votre tour comme si vous aviez joué une carte.',
        },
      },
      {
        id: 'R007',
        concept: 'ASLEEP',
        kind: 'generic',
        position: 'end',
        text: { en_US: 'Ignore its stats during Dusk.', fr_FR: 'Ignorez ses stats au Crépuscule.' },
      },
      {
        id: 'R041',
        concept: 'ASLEEP',
        kind: 'generic',
        position: 'end',
        text: { en_US: 'Ignore my stats during Dusk.', fr_FR: 'Ignorez mes stats au Crépuscule.' },
      },
      {
        id: 'R024',
        concept: 'TOUGH',
        kind: 'generic',
        position: 'end',
        text: { en_US: 'Opponents pay {X} extra.', fr_FR: 'Les adversaires paient {X} de plus.' },
      },
      {
        id: 'R022',
        concept: 'TOUGH',
        kind: 'generic',
        position: 'end',
        text: { en_US: 'Opponents pay {X} extra to target them.', fr_FR: 'Les adversaires paient {X} de plus pour les cibler.' },
      },
    ];
    const fragmentReminders: FragmentReminderEntry[] = [
      { fragmentId: 33, reminderId: 'R041', order: 0 },
      { fragmentId: 34, reminderId: 'R007', order: 0 },
      { fragmentId: 50, reminderId: 'R024', order: 0 },
      { fragmentId: 51, reminderId: 'R022', order: 0 },
      { fragmentId: 192, reminderId: 'R001', order: 0 },
      { fragmentId: 193, reminderId: 'R038', order: 0 },
    ];
    const lines = [
      {
        slot: 'MAIN_EFFECT' as const,
        trigger: { id: 24, text: { en_US: '{J}', fr_FR: '{J}' } },
        condition: null,
        output: { id: 33, text: { en_US: 'I gain [ASLEEP].', fr_FR: 'Je gagne [ASLEEP].' } },
        reminders: ['R041'],
      },
      {
        slot: 'MAIN_EFFECT' as const,
        trigger: null,
        condition: null,
        output: { id: 34, text: { en_US: 'Target gains [ASLEEP].', fr_FR: 'Une cible gagne [ASLEEP].' } },
        reminders: [],
      },
      {
        slot: 'MAIN_EFFECT' as const,
        trigger: null,
        condition: null,
        output: { id: 50, text: { en_US: '[TOUGH_1].', fr_FR: '[TOUGH_1].' } },
        reminders: [],
      },
      {
        slot: 'MAIN_EFFECT' as const,
        trigger: null,
        condition: null,
        output: { id: 51, text: { en_US: 'Allies gain [TOUGH_2].', fr_FR: 'Les alliés gagnent [TOUGH_2].' } },
        reminders: [],
      },
      {
        slot: 'ECHO_EFFECT' as const,
        trigger: { id: 192, text: { en_US: '{D} :', fr_FR: '{D} :' } },
        condition: null,
        output: { id: 193, text: { en_US: '[AFTER_YOU].', fr_FR: '[AFTER_YOU].' } },
        reminders: ['R045'],
      },
    ];

    // Printed: keeps fused R045 on echo and only explicit printed reminders
    const printed = composeEffectTexts(lines, keywords, reminders, 'printed', fragmentReminders);
    expect(printed.echoEffect['fr_FR']).toBe(
      '{D} : [Après vous]. (Défaussez-moi de la Réserve pour terminer votre tour comme si vous aviez joué une carte.)',
    );
    expect(printed.mainEffect['fr_FR']).toContain('Je gagne [Endormi]. (Ignorez mes stats au Crépuscule.)');
    expect(printed.mainEffect['fr_FR']).not.toContain('paient {1}');

    // Beginner: splits {D} + [AFTER_YOU] via fragment links, deduplicates ASLEEP once per card, keeps both TOUGH reminders
    const beginner = composeEffectTexts(lines, keywords, reminders, 'beginner', fragmentReminders);
    expect(beginner.echoEffect['fr_FR']).toBe(
      '{D} : [Après vous]. (Défaussez-moi de la Réserve pour ça. Terminez votre tour comme si vous aviez joué une carte.)',
    );
    expect(beginner.mainEffect['fr_FR']).toContain('Je gagne [Endormi]. (Ignorez mes stats au Crépuscule.)');
    expect(beginner.mainEffect['fr_FR']).not.toContain('Ignorez ses stats au Crépuscule.');
    expect(beginner.mainEffect['fr_FR']).toContain('[Coriace 1]. (Les adversaires paient {1} de plus.)');
    expect(beginner.mainEffect['fr_FR']).toContain('Les alliés gagnent [Coriace 2]. (Les adversaires paient {2} de plus pour les cibler.)');

    // Expert: strips all reminders
    const expert = composeEffectTexts(lines, keywords, reminders, 'expert', fragmentReminders);
    expect(expert.echoEffect['fr_FR']).toBe('{D} : [Après vous].');
    expect(expert.mainEffect['fr_FR']).not.toContain('(');
  });
});
