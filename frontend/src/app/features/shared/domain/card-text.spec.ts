import { echoText, effectLines } from './card-text';

describe('effectLines', () => {
  it('splits abilities on double spaces and reads triggers, keywords and cost digits', () => {
    const lines = effectLines(
      '{J} Vous pouvez mettre une carte de votre main en Réserve. Si vous le faites\u00a0: [Sabotez].  {R} [] Coût de Base {3} ou moins.',
    );
    expect(lines).toHaveLength(2);
    expect(lines[0][0]).toEqual({ kind: 'icon', glyph: '\ue026', scale: 0.88, title: 'Quand j’entre en jeu' });
    expect(lines[0][1]).toEqual({ kind: 'text', text: ' Vous pouvez mettre une carte de votre main en Réserve. Si vous le faites\u00a0: ' });
    expect(lines[0][2]).toEqual({ kind: 'text', text: 'Sabotez', bold: true });
    expect(lines[0][3]).toEqual({ kind: 'text', text: '.' });
    expect(lines[1].map((p) => p.kind)).toEqual(['icon', 'text', 'number', 'text']);
    expect(lines[1][1]).toEqual({ kind: 'text', text: '   Coût de Base ' });
  });

  it('reads lowercase triggers and ignores empty text', () => {
    expect(effectLines('{h} Piochez.')[0][0]).toMatchObject({ kind: 'icon', glyph: '\ue023', title: 'Joué depuis la Main' });
    expect(effectLines('')).toEqual([]);
    expect(effectLines(null)).toEqual([]);
  });

  it('splits non-unique effects on LF and CRLF newlines as well as double spaces', () => {
    const lf = effectLines('{H} Piochez une carte.\n{R} [Sabotez].');
    expect(lf).toHaveLength(2);
    expect(lf[0][0]).toMatchObject({ kind: 'icon', glyph: '\ue023' });
    expect(lf[1][0]).toMatchObject({ kind: 'icon', glyph: '\ue024' });

    const crlf = effectLines('Première ligne.\r\nDeuxième ligne.  Troisième ligne.');
    expect(crlf).toHaveLength(3);
  });

  it('exposes descriptive localized titles for O/M/V/I icons and preserves nested parenthetical italics', () => {
    const icons = effectLines('{O}{M}{V}{I}')[0];
    expect(icons.map((p) => (p.kind === 'icon' ? p.title : ''))).toEqual([
      'Océan',
      'Montagne',
      'Forêt',
      'Capacité de soutien',
    ]);

    const nested = effectLines('Texte (rappel (détail) suite) fin')[0];
    expect(nested).toEqual([
      { kind: 'text', text: 'Texte ' },
      { kind: 'text', text: '(rappel (détail) suite)', italic: true, reminder: true },
      { kind: 'text', text: ' fin' },
    ]);

    const circled = effectLines('Payez {0} ou {X}')[0];
    expect(circled.filter((p) => p.kind === 'number')).toEqual([
      { kind: 'number', glyph: '\ue022', text: '0' },
      { kind: 'number', glyph: '\ue02c', text: 'X' },
    ]);
  });

  it('carries even #...# gold highlights across double-space and newline separators without leaking literal #', () => {
    const lines = effectLines('#Première ligne  • Deuxième puce\n• Troisième#  Quatrième');
    expect(lines).toHaveLength(4);
    expect(lines[0].some((p) => p.kind === 'text' && p.text.includes('Première ligne') && p.gold)).toBe(true);
    expect(lines[1].some((p) => p.kind === 'text' && p.text.includes('Deuxième puce') && p.gold)).toBe(true);
    expect(lines[2].some((p) => p.kind === 'text' && p.text.includes('Troisième') && p.gold)).toBe(true);
    expect(lines[3].every((p) => !p.gold)).toBe(true);
    expect(lines.flat().every((p) => p.kind !== 'text' || !p.text.includes('#'))).toBe(true);

    // Odd stray '#' stays literal
    const stray = effectLines('Carte #1 gagne [Ancré].');
    expect(stray[0].some((p) => p.kind === 'text' && p.text.includes('#1') && !p.gold)).toBe(true);
    expect(stray[0].some((p) => p.kind === 'text' && p.text === 'Ancré' && p.bold && p.underline)).toBe(true);
  });

  it('underlines Fleeting, Anchored, and Asleep status keywords without underlining other keywords', () => {
    const line = effectLines('[Fleeting] [Anchored] [Asleep] [Fugace] [Endormi] [Sabotez]')[0];
    expect(line.filter((p) => p.kind === 'text' && p.bold && p.underline).map((p) => (p.kind === 'text' ? p.text : ''))).toEqual([
      'Fleeting',
      'Anchored',
      'Asleep',
      'Fugace',
      'Endormi',
    ]);
    expect(line.find((p) => p.kind === 'text' && p.text === 'Sabotez')).toEqual({
      kind: 'text',
      text: 'Sabotez',
      bold: true,
    });
  });
});

describe('echoText', () => {
  it('accepts a string, a locale map or a list of either', () => {
    expect(echoText('{D} : Piochez.')).toBe('{D} : Piochez.');
    expect(echoText({ fr: 'Piochez.', en: 'Draw.' })).toBe('Piochez.');
    expect(echoText([{ fr: 'A' }, 'B'])).toBe('A  B');
    expect(echoText([])).toBe('');
  });
});
