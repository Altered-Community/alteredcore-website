import { isFoilerReference } from './models';

export interface CollectionImportEntry {
  cardReference: string;
  quantity: number;
  isFoil: boolean;
}

/** Expected path inside the altered.gg GDPR ZIP archive. */
export const COLLECTION_CSV_ZIP_PATH = 'clear/collection.csv';

/** Parses a single CSV line with RFC-style double-quoted field escaping for the given delimiter (`;` or `,`). */
function parseCsvLine(line: string, delimiter: ';' | ','): string[] {
  const fields: string[] = [];
  let i = 0;
  const len = line.length;
  while (i <= len) {
    let field = '';
    if (i < len && line[i] === '"') {
      i++;
      while (i < len) {
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            field += '"';
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          field += line[i++];
        }
      }
      while (i < len && line[i] !== delimiter) i++;
    } else {
      while (i < len && line[i] !== delimiter) field += line[i++];
    }
    fields.push(field);
    if (i < len && line[i] === delimiter) {
      i++;
    } else {
      break;
    }
  }
  return fields;
}

function detectHeaderDelimiter(line: string): ';' | ',' | null {
  for (const delim of [';', ','] as const) {
    const cols = parseCsvLine(line, delim);
    if (cols.length >= 2 && (cols[0] ?? '').trim().toLowerCase() === 'card_reference') {
      return delim;
    }
  }
  return null;
}

/**
 * Parses an altered.gg `clear/collection.csv` export into deduplicated collection entries capped at 99 copies.
 * Skips preamble rows until the `card_reference` header, reads col 0 (`card_reference`) & col 3 (`quantity`),
 * ignores foilers and rows with missing/non-numeric/`<= 0` quantities.
 */
export function parseCollectionCsv(csv: string): CollectionImportEntry[] {
  const map = new Map<string, number>();
  const lines = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  let delimiter: ';' | ',' | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (!delimiter) {
      delimiter = detectHeaderDelimiter(line);
      continue;
    }
    const fields = parseCsvLine(line, delimiter);
    const ref = (fields[0] ?? '').trim().toUpperCase();
    const rawQty = (fields[3] ?? '').trim();
    if (!/^ALT_[A-Z0-9_]+$/.test(ref) || isFoilerReference(ref)) continue;
    if (!/^\d+$/.test(rawQty)) continue;
    const qty = Number.parseInt(rawQty, 10);
    if (qty > 0) {
      map.set(ref, Math.min(99, (map.get(ref) ?? 0) + qty));
    }
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cardReference, quantity]) => ({
      cardReference,
      quantity,
      isFoil: false,
    }));
}
