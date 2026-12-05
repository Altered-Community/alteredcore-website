const COMBINING_MARKS = /[\u0300-\u036f]/g;
const SINGLE_COMBINING_MARK = /^[\u0300-\u036f]$/;

/** Text compared by the list searches: lower case, accents removed (« épuisé » finds « Épuisé »). */
export function normalizeSearch(s: string): string {
  return s.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase();
}

/** Splits `label` around the first accent/case-insensitive match for `query`, mapping normalized offsets back to original UTF-16 indices. */
export function highlightMatch(label: string, query: string): { before: string; match: string; after: string } {
  const q = normalizeSearch(query.trim());
  if (!q) return { before: label, match: '', after: '' };
  let norm = '';
  const startMap: number[] = [];
  const endMap: number[] = [];
  let pos = 0;
  for (const ch of label) {
    const nextPos = pos + ch.length;
    const piece = ch.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase();
    for (let rem = piece.length; rem > 0; rem--) {
      startMap.push(pos);
      endMap.push(nextPos);
    }
    norm += piece;
    pos = nextPos;
  }
  const at = norm.indexOf(q);
  if (at < 0) return { before: label, match: '', after: '' };
  const origStart = startMap[at];
  let origEnd = endMap[at + q.length - 1];
  while (origEnd < label.length && SINGLE_COMBINING_MARK.test(label[origEnd])) {
    origEnd++;
  }
  return {
    before: label.slice(0, origStart),
    match: label.slice(origStart, origEnd),
    after: label.slice(origEnd),
  };
}

/** Ids of the options that start a group (`group` differs from the previous option's): where a heading goes. */
export function groupStarts(options: readonly { id: number; group?: string }[]): Set<number> {
  const starts = new Set<number>();
  let last: string | undefined;
  for (const o of options) {
    if (o.group && o.group !== last) starts.add(o.id);
    last = o.group;
  }
  return starts;
}
