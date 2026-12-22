import { keywordLabel, printKeywordCodes } from './card-vocabulary';
import { KEYWORD_CODES, type KeywordCodeLabels } from './keyword-codes';

const LOCALES: readonly (keyof KeywordCodeLabels)[] = ['en', 'fr', 'de', 'es', 'it'];
const RAW_CODE_RE = /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/;

describe('KEYWORD_CODES (Keywords.csv 5-locale sync)', () => {
  it('defines non-empty localized labels for every keyword across all 5 locales without raw code placeholders', () => {
    const entries = Object.entries(KEYWORD_CODES);
    expect(entries.length).toBe(83);
    for (const [code, labels] of entries) {
      for (const loc of LOCALES) {
        const val = labels[loc];
        expect(val, `${code}.${loc} must be non-empty`).toBeTruthy();
        expect(RAW_CODE_RE.test(val), `${code}.${loc} must not be raw code placeholder (${val})`).toBe(false);
        if (code !== 'BB') {
          expect(val, `${code}.${loc} must not equal raw uppercase code`).not.toBe(code);
        }
      }
    }
  });

  it('syncs SIGNATURE_TOKEN FR and ECHO/SHIFT/TEMPLE/TOOT across all 5 locales', () => {
    expect(KEYWORD_CODES['SIGNATURE_TOKEN']).toEqual({
      en: 'Signature token',
      fr: 'jeton Signature',
      de: 'Signature token',
      es: 'Signature token',
      it: 'Signature token',
    });
    expect(KEYWORD_CODES['GIGANTIC_CHA_P'].fr).toBe('Gigantesques');
    for (const loc of LOCALES) {
      expect(keywordLabel('ECHO', loc)).toBe('Echo 1/1/1');
      expect(keywordLabel('SHIFT', loc)).toBe('Shift 1/1/1');
      expect(keywordLabel('TEMPLE', loc)).toBe('Temple');
      expect(keywordLabel('TOOT', loc)).toBe('Toot 1/1/1');
    }
    expect(printKeywordCodes('Créez un [SIGNATURE_TOKEN].', 'fr')).toBe('Créez un [jeton Signature].');
    expect(printKeywordCodes('Create a [SIGNATURE_TOKEN].', 'en')).toBe('Create a [Signature token].');
    expect(printKeywordCodes('Erstelle [SIGNATURE_TOKEN].', 'de')).toBe('Erstelle [Signature token].');
  });
});
