export function resolveSiteRoute(url: string, baseUrl: string): string | null {
  if (!url || url === '#') return null;
  if (/^https?:\/\//i.test(url) || url.startsWith('//')) return null;
  const base = baseUrl.replace(/\/+$/, '');
  const rel = base && url.startsWith(base) ? url.slice(base.length) : url;
  if (!rel.startsWith('/')) return `/${rel}`;
  if (rel.startsWith('/pages/rss') || rel.startsWith('/pages/re-bga-json-download') || rel.startsWith('/admin') || rel.startsWith('/auth/')) {
    return null;
  }
  return rel;
}
