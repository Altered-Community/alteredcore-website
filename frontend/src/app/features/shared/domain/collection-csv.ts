import { isFoilerReference } from './models';

export interface CollectionImportEntry {
  cardReference: string;
  quantity: number;
  isFoil: boolean;
}

/** Expected path inside the altered.gg GDPR ZIP archive. */
export const COLLECTION_CSV_ZIP_PATH = 'clear/collection.csv';

/** Parses RFC-style CSV records supporting quoted delimiters, doubled quotes, and embedded newlines. */
function parseCsvRecords(input: string, delimiter: ';' | ','): string[][] {
  const records: string[][] = [];
  let i = 0;
  const len = input.length;
  while (i < len) {
    if (input[i] === '\n') {
      i++;
      continue;
    }
    const fields: string[] = [];
    while (i <= len) {
      let field = '';
      if (i < len && input[i] === '"') {
        i++;
        while (i < len) {
          if (input[i] === '"') {
            if (input[i + 1] === '"') {
              field += '"';
              i += 2;
            } else {
              i++;
              break;
            }
          } else {
            field += input[i++];
          }
        }
        while (i < len && input[i] !== delimiter && input[i] !== '\n') i++;
      } else {
        while (i < len && input[i] !== delimiter && input[i] !== '\n') field += input[i++];
      }
      fields.push(field);
      if (i < len && input[i] === delimiter) {
        i++;
      } else {
        if (i < len && input[i] === '\n') i++;
        break;
      }
    }
    records.push(fields);
  }
  return records;
}

interface CsvHeader {
  delimiter: ';' | ',';
  refCol: number;
  qtyCol: number;
}

function detectHeader(line: string): CsvHeader | null {
  for (const delimiter of [';', ','] as const) {
    const cols = parseCsvRecords(line, delimiter)[0] ?? [];
    if (cols.length < 2) continue;
    const normalized = cols.map((c) => c.trim().toLowerCase());
    const refCol = normalized.indexOf('card_reference');
    if (refCol === -1) continue;
    const qtyIdx = normalized.indexOf('quantity');
    return { delimiter, refCol, qtyCol: qtyIdx !== -1 ? qtyIdx : 3 };
  }
  return null;
}

/**
 * Parses an altered.gg `clear/collection.csv` export into deduplicated collection entries capped at 99 copies.
 * Skips preamble rows until the `card_reference` header, resolves `card_reference` and `quantity` columns
 * dynamically (falling back to index `3` when no `quantity` column exists), supports quoted newlines,
 * and ignores foilers and rows with missing/non-numeric/`<= 0` quantities.
 */
export function parseCollectionCsv(csv: string): CollectionImportEntry[] {
  const map = new Map<string, number>();
  const text = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let pos = 0;
  let header: CsvHeader | null = null;

  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const end = nl === -1 ? text.length : nl;
    const rawLine = text.slice(pos, end).trim();
    pos = nl === -1 ? text.length : end + 1;
    if (!rawLine) continue;
    const detected = detectHeader(rawLine);
    if (detected) {
      header = detected;
      break;
    }
  }
  if (!header) return [];

  for (const fields of parseCsvRecords(text.slice(pos), header.delimiter)) {
    const ref = (fields[header.refCol] ?? '').trim().toUpperCase();
    const rawQty = (fields[header.qtyCol] ?? '').trim();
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
