const CARD_REF_RE = /^ALT_[A-Z0-9_]+$/i;

/** Validates and normalizes a canonical `ALT_*` card reference (uppercase), returning `null` otherwise. */
export function normalizeCardRef(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  return CARD_REF_RE.test(trimmed) ? trimmed.toUpperCase() : null;
}

/** Extracts a direct `ALT_*` card reference from raw QR text or an Altered card URL. */
export function extractDirectRef(raw: string): string | null {
  const direct = normalizeCardRef(raw);
  if (direct) return direct;
  try {
    const u = new URL(raw.trim());
    const r = normalizeCardRef(u.searchParams.get('r'));
    if (r) return r;
    const pathRef = /\/cards\/(ALT_[A-Z0-9_]+)/i.exec(u.pathname);
    if (pathRef) return pathRef[1].toUpperCase();
  } catch {
    // Not a URL
  }
  return null;
}
