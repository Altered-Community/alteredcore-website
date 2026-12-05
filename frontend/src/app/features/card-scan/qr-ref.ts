/** Extracts a direct `ALT_*` card reference from raw QR text or an Altered card URL. */
export function extractDirectRef(raw: string): string | null {
  const direct = /^(ALT_[A-Z0-9_]+)$/.exec(raw.trim());
  if (direct) return direct[1];
  try {
    const u = new URL(raw);
    const r = u.searchParams.get('r');
    if (r) return r;
    const pathRef = /\/cards\/(ALT_[A-Z0-9_]+)/i.exec(u.pathname);
    if (pathRef) return pathRef[1];
  } catch {
    // Not a URL
  }
  return null;
}
