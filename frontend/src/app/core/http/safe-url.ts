const SENTINEL_ORIGIN = 'https://ac.invalid';
const OIDC_LOGOUT_PATH_RE = /^\/(?:[^/]+\/)*realms\/[^/]+\/protocol\/openid-connect\/logout$/;
const ENCODED_CONTROL_OR_BACKSLASH_RE = /%(?:[01][0-9a-f]|7f|5c)/i;

/** Returns `true` when `value` contains ASCII control characters (`0x00`–`0x1f`, `0x7f`) or a backslash (`\`). */
export function hasControlOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

/** Returns `true` when `value` contains percent-encoded ASCII control characters or `%5c` (`\`). */
export function hasEncodedControlOrBackslash(value: string): boolean {
  return ENCODED_CONTROL_OR_BACKSLASH_RE.test(value);
}

/** Validates an absolute `http:` or `https:` URL, rejecting `javascript:`, `data:`, `//`, `\`, control chars, quotes, and credentials. */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\s"'<>]/.test(trimmed) || hasControlOrBackslash(trimmed) || trimmed.startsWith('//')) {
    return null;
  }
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

/** Extracts an `http:` or `https:` origin without embedded credentials, or `null` if invalid. */
export function parseHttpOrigin(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === 'null' || hasControlOrBackslash(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/** Validates a single-slash root-relative path via WHATWG URL parsing, rejecting `//`, `\`, and control chars. */
export function isSafeRelativePath(raw: string): boolean {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || hasControlOrBackslash(raw)) {
    return false;
  }
  try {
    const parsed = new URL(raw, SENTINEL_ORIGIN);
    return parsed.origin === SENTINEL_ORIGIN;
  } catch {
    return false;
  }
}

/**
 * Extracts a normalized path prefix (without trailing slash) from either a relative (`'/sub/'`)
 * or absolute (`'https://ac.test/sub/'`) `baseUrl`.
 */
export function extractBasePath(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed || hasControlOrBackslash(trimmed) || trimmed.startsWith('//')) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.username || parsed.password) return '';
      return parsed.pathname.replace(/\/+$/, '');
    } catch {
      return '';
    }
  }
  return isSafeRelativePath(trimmed) ? trimmed : '';
}

/**
 * Normalizes `location.pathname` + `search` + `hash` into a safe same-origin relative URL by
 * collapsing leading slashes so `//evil.com?lang=fr` can never become a protocol-relative redirect.
 */
export function normalizeSameOriginPath(pathname: string, search = '', hash = ''): string {
  const collapsed = `/${(pathname || '').replace(/^\/+/, '')}`;
  const candidate = `${collapsed}${search}${hash}`;
  return isSafeRelativePath(candidate) ? candidate : '/';
}

/**
 * Returns `true` when `rawUrl` targets the current site origin (and optional relative or absolute
 * `baseUrl` path boundary), strictly rejecting backslashes (`/\evil.com`), protocol-relative `//`,
 * path traversal outside `baseUrl`, credentials, and non-HTTP(S) schemes.
 */
export function isSameSiteUrl(rawUrl: string, baseUrl = '', currentOrigin?: string): boolean {
  const candidate = rawUrl.trim();
  if (!candidate || hasControlOrBackslash(candidate) || candidate.startsWith('//')) return false;
  if (!candidate.startsWith('/') && !/^https?:\/\//i.test(candidate)) return false;

  const pageOrigin =
    parseHttpOrigin(currentOrigin) ??
    (typeof location !== 'undefined' ? parseHttpOrigin(location.origin) : null);
  const effectiveOrigin = pageOrigin ?? SENTINEL_ORIGIN;

  let expectedOrigin = effectiveOrigin;
  let expectedBasePath = '';
  const trimmedBase = baseUrl.trim().replace(/\/+$/, '');
  if (trimmedBase) {
    if (hasControlOrBackslash(trimmedBase) || trimmedBase.startsWith('//')) return false;
    if (/^https?:\/\//i.test(trimmedBase)) {
      try {
        const baseParsed = new URL(trimmedBase);
        if (
          (baseParsed.protocol !== 'https:' && baseParsed.protocol !== 'http:') ||
          baseParsed.username ||
          baseParsed.password
        ) {
          return false;
        }
        if (pageOrigin && baseParsed.origin !== pageOrigin) return false;
        expectedOrigin = baseParsed.origin;
        expectedBasePath = baseParsed.pathname.replace(/\/+$/, '');
      } catch {
        return false;
      }
    } else if (isSafeRelativePath(trimmedBase)) {
      try {
        expectedBasePath = new URL(trimmedBase, effectiveOrigin).pathname.replace(/\/+$/, '');
      } catch {
        return false;
      }
    } else {
      return false;
    }
  }

  try {
    const parsed = new URL(candidate, effectiveOrigin);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username ||
      parsed.password ||
      parsed.origin !== expectedOrigin
    ) {
      return false;
    }
    if (expectedBasePath && parsed.pathname !== expectedBasePath && !parsed.pathname.startsWith(`${expectedBasePath}/`)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Sanitizes a relative or absolute HTTP(S) `baseUrl` for asset/sprite URL building (rejecting `//` and `\`). */
export function sanitizeSafeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || hasControlOrBackslash(trimmed) || trimmed.startsWith('//')) return '';
  if (trimmed.startsWith('/')) {
    return isSafeRelativePath(trimmed) ? encodeURI(trimmed) : '';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) {
        return '';
      }
      return parsed.href.replace(/\/+$/, '');
    } catch {
      return '';
    }
  }
  return '';
}

function isLocalDevHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost') || h.endsWith('.local.gd');
}

/**
 * Validates a post-logout redirect target (internal path, same-origin URL, explicitly allowed
 * Keycloak origin, or an HTTPS Keycloak OIDC end-session URL when no explicit origin is exposed).
 * Strictly rejects protocol-relative `//`, backslashes `\`, credentials, and arbitrary cross-origin URLs.
 */
export function resolveSafeLogoutRedirect(
  raw: string | undefined,
  fallback: string,
  opts: { origin?: string; allowedOrigins?: readonly (string | undefined)[] } = {},
): string {
  const candidate = raw?.trim();
  if (!candidate || hasControlOrBackslash(candidate) || candidate.startsWith('//')) return fallback;
  if (candidate.startsWith('/')) {
    if (hasEncodedControlOrBackslash(candidate)) return fallback;
    return isSafeRelativePath(candidate) ? candidate : fallback;
  }
  if (!/^https?:\/\//i.test(candidate)) return fallback;

  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) {
      return fallback;
    }
    const pageOrigin = parseHttpOrigin(opts.origin);
    if (pageOrigin && parsed.origin === pageOrigin) {
      return parsed.href;
    }

    const allowHttp = pageOrigin?.startsWith('http://') === true || isLocalDevHostname(parsed.hostname);
    const allowed = (opts.allowedOrigins ?? [])
      .map((entry) => parseHttpOrigin(entry))
      .filter((entry): entry is string => entry !== null);
    if (allowed.length > 0) {
      if (!allowed.includes(parsed.origin)) return fallback;
      return parsed.protocol === 'https:' || allowHttp ? parsed.href : fallback;
    }

    if (
      OIDC_LOGOUT_PATH_RE.test(parsed.pathname) &&
      (parsed.protocol === 'https:' || (isLocalDevHostname(parsed.hostname) && allowHttp))
    ) {
      return parsed.href;
    }
  } catch {
    // Fall through to safe fallback.
  }
  return fallback;
}
