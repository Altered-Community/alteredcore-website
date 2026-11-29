export interface CollectionImportEntry {
  cardReference: string;
  quantity: number;
  isFoil: boolean;
}

/**
 * Parses an altered.gg `collection.csv` export into deduplicated collection entries capped at 99 copies.
 * Skips header rows and foiler items.
 */
export function parseCollectionCsv(csv: string): CollectionImportEntry[] {
  const map = new Map<string, number>();
  const lines = csv.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || (i === 0 && /reference/i.test(line))) continue;
    const cols = line.split(/[;,]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    const ref = cols.find((c) => /^ALT_[A-Z0-9_]+$/i.test(c))?.toUpperCase();
    if (!ref || ref.includes('FOILER')) continue;
    const qtyCol = cols.find((c) => /^\d+$/.test(c));
    const qty = qtyCol ? Math.min(99, Math.max(0, Number(qtyCol))) : 1;
    if (qty > 0) map.set(ref, Math.min(99, (map.get(ref) ?? 0) + qty));
  }
  return Array.from(map.entries()).map(([cardReference, quantity]) => ({
    cardReference,
    quantity,
    isFoil: false,
  }));
}
