let base = '';

/**
 * URL of a file from `frontend/public/` (`assets/…`), prefixed with the built browser base URL.
 */
export function assetUrl(path: string): string {
  return base + path;
}

export function setAssetBase(url: string): void {
  base = url && !url.endsWith('/') ? `${url}/` : url;
}
