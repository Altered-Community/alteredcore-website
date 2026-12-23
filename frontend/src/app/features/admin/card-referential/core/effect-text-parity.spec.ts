import { describe, expect, it } from 'vitest';
import fixture from './effect-text-parity.fixtures.json';
import { composeEffectTexts, type ComposableEffectLine, type FragmentReminderEntry, type ReminderMode } from './models';

describe('EffectText C# <-> TS parity', () => {
  for (const tc of fixture.cases) {
    it(`matches shared fixture: ${tc.name}`, () => {
      const links: FragmentReminderEntry[] = [];
      const lines: ComposableEffectLine[] = tc.lines.map((l) => {
        const partId = l.trigger?.id ?? l.output?.id;
        if (typeof partId === 'number') {
          l.fragmentReminders.forEach((remId, idx) => links.push({ fragmentId: partId, reminderId: remId, order: idx }));
        }
        return {
          slot: l.slot as 'MAIN_EFFECT' | 'ECHO_EFFECT',
          trigger: l.trigger,
          condition: l.condition,
          output: l.output,
          reminders: l.reminders,
        };
      });

      const res = composeEffectTexts(
        lines,
        fixture.keywords,
        fixture.reminders,
        tc.mode as ReminderMode,
        links,
      );

      for (const [loc, expected] of Object.entries(tc.expectedMain)) {
        expect(res.mainEffect[loc]).toBe(expected);
      }
      if (Object.keys(tc.expectedMain).length === 0) {
        expect(res.mainEffect).toEqual({});
      }
      for (const [loc, expected] of Object.entries(tc.expectedEcho)) {
        expect(res.echoEffect[loc]).toBe(expected);
      }
      if (Object.keys(tc.expectedEcho).length === 0) {
        expect(res.echoEffect).toEqual({});
      }
    });
  }

  it('keeps a line without a trigger, whose slot CardApi leaves null, in the main text', () => {
    const res = composeEffectTexts([
      { slot: null, trigger: null, condition: null, output: { text: { en_US: 'Draw two cards.' } } },
    ]);
    expect(res.mainEffect['en_US']).toBe('Draw two cards.');
    expect(res.echoEffect).toEqual({});
  });
});
