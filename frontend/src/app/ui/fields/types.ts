export type AcTone = 'blue' | 'green' | 'violet' | 'red' | 'orange' | 'neutral';

/**
 * A run of an option's label as the card prints it (`ac-rich-label`): text, bold (a keyword) or an `alteredicons` glyph
 * with its name.
 */
export type RichPart = { text: string; bold?: boolean } | { glyph: string; title: string; scale: number };
