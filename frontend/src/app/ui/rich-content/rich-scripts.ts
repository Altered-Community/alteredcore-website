import { RichChartThemeAdapter } from './rich-theme';

const externalScriptLoads = new Map<string, Promise<void>>();

/** Explicit allowlist of third-party CDN hosts allowed for `<script src="https://...">` (must also carry SRI `integrity`). */
export const ALLOWED_EXTERNAL_SCRIPT_HOSTS: ReadonlySet<string> = new Set([
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
]);

/**
 * Pinned SRI hashes for immutable third-party CDN libraries embedded without an `integrity`
 * attribute in existing CMS pages. Applied only when the `<script>` omits `integrity` entirely;
 * any explicit attribute is validated strictly as written.
 */
export const KNOWN_EXTERNAL_SCRIPT_SRI: ReadonlyMap<string, string> = new Map([
  [
    'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js',
    'sha512-CQBWl4fJHWbryGE+Pc7UAxWMUMNMWzWxF4SQo9CgkJIN1kx6djDQZjh3Y8SZ1d+6I+1zze6Z7kHXO7q3UyZAWw==',
  ],
  [
    'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js',
    'sha512-ZwR1/gSZM3ai6vCdI+LVF1zSq/5HznD3ZSTk7kajkaj4D292NLuduDCO1c/NT8Id+jE58KYLKT7hXnbtryGmMg==',
  ],
]);

const EXTERNAL_SCRIPT_TIMEOUT_MS = 15_000;

const REGEX_PREV_KEYWORDS = new Set([
  'return',
  'typeof',
  'void',
  'delete',
  'in',
  'of',
  'new',
  'case',
  'throw',
  'else',
  'do',
  'yield',
  'await',
  'instanceof',
]);
const IDENT_START = /[$_A-Za-z\u00C0-\u024F]/;
const IDENT_PART = /[$_A-Za-z0-9\u00C0-\u024F]/;

/** Defensive skip-list for legacy PHP shell scripts that may exist in mirrored CMS HTML (kept in sync with docker/stack/mirror-prod.php). */
export function isLegacyShellScript(script: HTMLScriptElement): boolean {
  const src = script.getAttribute('src') ?? '';
  if (/(?:^|\/)(?:js\/pwa\.js|plugins\/card-scan\/|bootstrap(?:\.bundle)?\.min\.js)(?:[?#]|$)/i.test(src)) {
    return true;
  }
  const code = script.textContent ?? '';
  if (!src && /\b(?:acPwaConfig|window\.acSpinner|showCookieModal|sc-card-lightbox|alteredcore_consent)\b|Altered-Card-Renderer/.test(code)) {
    return true;
  }
  return false;
}

/** True when a classic inline script has top-level `const`/`let`/`class` declarations that would throw on SPA re-entry. */
export function needsBlockScope(code: string, type: string): boolean {
  if (type === 'module') return false;
  const len = code.length;
  let i = 0;
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  const templateBraceDepths: number[] = [];
  let inTemplate = false;
  let canStartDecl = true;
  let lastSig = '';
  let lastWord = '';

  const skipWs = (pos: number): number => {
    let p = pos;
    while (p < len && (code[p] === ' ' || code[p] === '\t' || code[p] === '\r' || code[p] === '\n' || code[p] === '\f' || code[p] === '\v')) {
      p++;
    }
    return p;
  };

  while (i < len) {
    if (inTemplate) {
      const ch = code[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '`') {
        inTemplate = false;
        lastSig = 'lit';
        lastWord = '';
        canStartDecl = false;
        i++;
        continue;
      }
      if (ch === '$' && code[i + 1] === '{') {
        inTemplate = false;
        braceDepth++;
        templateBraceDepths.push(braceDepth);
        lastSig = '{';
        lastWord = '';
        canStartDecl = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    const ch = code[i];
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
        if (
          lastSig === '' ||
          lastSig === ';' ||
          lastSig === '}' ||
          lastSig === 'id' ||
          lastSig === 'lit' ||
          lastSig === 'post' ||
          lastSig === ')' ||
          lastSig === ']'
        ) {
          canStartDecl = true;
        }
      }
      i++;
      continue;
    }

    if (ch === '/') {
      const next = code[i + 1];
      if (next === '/') {
        i += 2;
        while (i < len && code[i] !== '\n' && code[i] !== '\r') i++;
        continue;
      }
      if (next === '*') {
        i += 2;
        while (i < len && !(code[i] === '*' && code[i + 1] === '/')) i++;
        i = i < len ? i + 2 : len;
        continue;
      }
      const regexAllowed =
        lastSig === '' ||
        '=(,[!&|?:;{~^+-*%<>'.includes(lastSig) ||
        (lastSig === 'id' && REGEX_PREV_KEYWORDS.has(lastWord));
      if (regexAllowed) {
        i++;
        let inClass = false;
        while (i < len && code[i] !== '\n' && code[i] !== '\r') {
          if (code[i] === '\\') {
            i += 2;
            continue;
          }
          if (code[i] === '[') inClass = true;
          else if (code[i] === ']') inClass = false;
          else if (code[i] === '/' && !inClass) {
            i++;
            while (i < len && IDENT_PART.test(code[i])) i++;
            break;
          }
          i++;
        }
        lastSig = 'lit';
        lastWord = '';
        canStartDecl = false;
        continue;
      }
      lastSig = '/';
      lastWord = '';
      canStartDecl = false;
      i++;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < len) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          i++;
          break;
        }
        if (code[i] === '\n' || code[i] === '\r') break;
        i++;
      }
      lastSig = 'lit';
      lastWord = '';
      canStartDecl = false;
      continue;
    }

    if (ch === '`') {
      inTemplate = true;
      i++;
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      lastSig = '{';
      lastWord = '';
      canStartDecl = false;
      i++;
      continue;
    }
    if (ch === '}') {
      if (templateBraceDepths.length > 0 && templateBraceDepths[templateBraceDepths.length - 1] === braceDepth) {
        templateBraceDepths.pop();
        braceDepth--;
        inTemplate = true;
        i++;
        continue;
      }
      if (braceDepth > 0) braceDepth--;
      lastSig = '}';
      lastWord = '';
      canStartDecl = braceDepth === 0 && parenDepth === 0 && bracketDepth === 0;
      i++;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      lastSig = '(';
      lastWord = '';
      canStartDecl = false;
      i++;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      lastSig = ')';
      lastWord = '';
      canStartDecl = false;
      i++;
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      lastSig = '[';
      lastWord = '';
      canStartDecl = false;
      i++;
      continue;
    }
    if (ch === ']') {
      if (bracketDepth > 0) bracketDepth--;
      lastSig = ']';
      lastWord = '';
      canStartDecl = false;
      i++;
      continue;
    }
    if (ch === ';') {
      lastSig = ';';
      lastWord = '';
      canStartDecl = braceDepth === 0 && parenDepth === 0 && bracketDepth === 0;
      i++;
      continue;
    }

    if (IDENT_START.test(ch)) {
      const start = i;
      i++;
      while (i < len && IDENT_PART.test(code[i])) i++;
      const word = code.slice(start, i);
      const atTop = braceDepth === 0 && parenDepth === 0 && bracketDepth === 0;
      if (atTop && canStartDecl && lastSig !== '.') {
        if (word === 'const' || word === 'let') {
          const after = skipWs(i);
          const nextCh = code[after] ?? '';
          const separated = after > i || nextCh === '{' || nextCh === '[';
          if (separated && (IDENT_START.test(nextCh) || nextCh === '{' || nextCh === '[')) {
            return true;
          }
        } else if (word === 'class') {
          const after = skipWs(i);
          const nextCh = code[after] ?? '';
          if (after > i && IDENT_START.test(nextCh)) {
            return true;
          }
        }
      }
      lastSig = 'id';
      lastWord = word;
      canStartDecl = false;
      continue;
    }

    if (ch >= '0' && ch <= '9') {
      while (i < len && (IDENT_PART.test(code[i]) || code[i] === '.')) i++;
      lastSig = 'lit';
      lastWord = '';
      canStartDecl = false;
      continue;
    }

    if ((ch === '+' || ch === '-') && code[i + 1] === ch) {
      lastSig = 'post';
      lastWord = '';
      canStartDecl = false;
      i += 2;
      continue;
    }

    lastSig = ch;
    lastWord = '';
    canStartDecl = false;
    i++;
  }
  return false;
}

interface PendingReadyCallback {
  target: EventTarget;
  eventType: 'DOMContentLoaded' | 'load';
  listener: EventListenerOrEventListenerObject;
}

/**
 * Executes embedded `<script>` tags inside trusted CMS HTML in document order,
 * fires already-elapsed `DOMContentLoaded`/`load` handlers, and cleans up injected
 * scripts and global `document`/`window` listeners on route change or destroy.
 */
export class RichScriptRunner {
  private runToken = 0;
  private injectedScripts: HTMLScriptElement[] = [];
  private listenerCleanups: (() => void)[] = [];
  private readonly chartTheme = new RichChartThemeAdapter();

  cleanup(): void {
    this.runToken++;
    this.chartTheme.cleanup();
    for (const unsub of this.listenerCleanups) {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors on detached targets.
      }
    }
    this.listenerCleanups = [];
    for (const s of this.injectedScripts) {
      s.remove();
    }
    this.injectedScripts = [];
  }

  async run(host: HTMLElement, doc: Document): Promise<void> {
    this.cleanup();
    const token = this.runToken;
    const inertScripts = Array.from(host.querySelectorAll<HTMLScriptElement>('script'));
    if (!inertScripts.length) return;

    this.chartTheme.activate(host, doc);
    const pendingReady: PendingReadyCallback[] = [];

    for (const oldScript of inertScripts) {
      if (token !== this.runToken) return;
      if (isLegacyShellScript(oldScript)) {
        oldScript.remove();
        continue;
      }

      const type = (oldScript.getAttribute('type') ?? '').trim().toLowerCase();
      if (type && type !== 'text/javascript' && type !== 'application/javascript' && type !== 'module') {
        continue;
      }

      const src = oldScript.getAttribute('src')?.trim();
      if (src) {
        await this.loadExternalScript(doc, host, src, oldScript);
        if (token !== this.runToken) return;
        this.chartTheme.attachChartPlugin();
        oldScript.remove();
        continue;
      }

      const code = oldScript.textContent ?? '';
      if (!code.trim()) {
        oldScript.remove();
        continue;
      }

      const live = doc.createElement('script');
      for (const attr of Array.from(oldScript.attributes)) {
        live.setAttribute(attr.name, attr.value);
      }
      live.textContent = needsBlockScope(code, type) ? `{\n${code}\n}` : code;
      this.injectedScripts.push(live);

      this.withListenerTracking(doc, pendingReady, () => {
        oldScript.replaceWith(live);
      });
    }

    if (token !== this.runToken) return;
    for (const entry of pendingReady) {
      if (token !== this.runToken) return;
      this.withListenerTracking(doc, null, () => {
        try {
          const ev = new Event(entry.eventType);
          if (typeof entry.listener === 'function') entry.listener.call(entry.target, ev);
          else entry.listener.handleEvent(ev);
        } catch (err) {
          console.error(`CMS page ${entry.eventType} handler failed`, err);
        }
      });
    }
    if (token === this.runToken) {
      this.chartTheme.refreshHostCharts();
    }
  }

  /**
   * Intercepts synchronous `document`/`window.addEventListener` calls during initial execution
   * and replayed `DOMContentLoaded`/`load` handlers so `cleanup()` can detach them on unmount.
   * Note: listeners registered asynchronously (e.g. inside `setTimeout`, `fetch().then(...)`,
   * `type="module"`, or external scripts) are not tracked automatically.
   */
  private withListenerTracking(doc: Document, pendingReady: PendingReadyCallback[] | null, fn: () => void): void {
    const win = doc.defaultView;
    const docReadyPast = doc.readyState !== 'loading';
    const winLoadPast = doc.readyState === 'complete';

    const restoreDoc = this.patchAddEventListener(doc, (evType, listener, options) => {
      if (pendingReady && docReadyPast && evType === 'DOMContentLoaded' && listener) {
        pendingReady.push({ target: doc, eventType: 'DOMContentLoaded', listener });
        return true;
      }
      if (listener) {
        this.listenerCleanups.push(() => doc.removeEventListener(evType, listener, options));
      }
      return false;
    });

    const restoreWin = win
      ? this.patchAddEventListener(win, (evType, listener, options) => {
          if (pendingReady && docReadyPast && evType === 'DOMContentLoaded' && listener) {
            pendingReady.push({ target: win, eventType: 'DOMContentLoaded', listener });
            return true;
          }
          if (pendingReady && winLoadPast && evType === 'load' && listener) {
            pendingReady.push({ target: win, eventType: 'load', listener });
            return true;
          }
          if (listener) {
            this.listenerCleanups.push(() => win.removeEventListener(evType, listener, options));
          }
          return false;
        })
      : null;

    try {
      fn();
    } finally {
      restoreDoc();
      restoreWin?.();
    }
  }

  private patchAddEventListener(
    target: EventTarget,
    onAdd: (
      evType: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ) => boolean,
  ): () => void {
    const hadOwn = Object.prototype.hasOwnProperty.call(target, 'addEventListener');
    const orig = target.addEventListener;
    const bound = orig.bind(target);
    target.addEventListener = ((
      evType: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ) => {
      if (onAdd(evType, listener, options)) {
        return;
      }
      bound(evType, listener, options);
    }) as typeof target.addEventListener;

    return () => {
      if (hadOwn) {
        target.addEventListener = orig;
      } else {
        delete (target as { addEventListener?: unknown }).addEventListener;
      }
    };
  }

  private static readonly VALID_SRI_ATTR =
    /^(?:sha256-[A-Za-z0-9+/]{43}=|sha384-[A-Za-z0-9+/]{64}|sha512-[A-Za-z0-9+/]{86}==)(?:\s+(?:sha256-[A-Za-z0-9+/]{43}=|sha384-[A-Za-z0-9+/]{64}|sha512-[A-Za-z0-9+/]{86}==))*$/;

  private parseExternalSrc(
    doc: Document,
    src: string,
    rawIntegrity: string,
    hasIntegrityAttr: boolean,
  ): { href: string; thirdParty: boolean; integrity: string } | null {
    try {
      const parsed = new URL(src, doc.baseURI);
      const origin = doc.defaultView?.location?.origin ?? '';
      const hasOrigin = origin !== '' && origin !== 'null';
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && hasOrigin && parsed.origin === origin) {
        return { href: parsed.href, thirdParty: false, integrity: rawIntegrity };
      }
      if (
        parsed.protocol === 'https:' &&
        !parsed.port &&
        !parsed.username &&
        !parsed.password &&
        ALLOWED_EXTERNAL_SCRIPT_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        const effectiveIntegrity = hasIntegrityAttr
          ? rawIntegrity
          : (KNOWN_EXTERNAL_SCRIPT_SRI.get(parsed.href) ?? '');
        if (RichScriptRunner.VALID_SRI_ATTR.test(effectiveIntegrity)) {
          return { href: parsed.href, thirdParty: true, integrity: effectiveIntegrity };
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  private loadExternalScript(doc: Document, host: HTMLElement, src: string, template: HTMLScriptElement): Promise<void> {
    const hasIntegrityAttr = template.hasAttribute('integrity');
    const rawIntegrity = (template.getAttribute('integrity') ?? '').trim();
    const resolved = this.parseExternalSrc(doc, src, rawIntegrity, hasIntegrityAttr);
    if (!resolved) {
      return Promise.resolve();
    }
    const { href, thirdParty, integrity } = resolved;
    const existing = externalScriptLoads.get(href);
    if (existing) return existing;

    const alreadyInDom = Array.from(doc.querySelectorAll<HTMLScriptElement>('script[src]')).find(
      (el) => !host.contains(el) && el.src === href,
    );
    if (alreadyInDom) {
      const done = Promise.resolve();
      externalScriptLoads.set(href, done);
      return done;
    }

    let failed = false;
    const promise = new Promise<void>((resolve) => {
      let settled = false;
      const live = doc.createElement('script');
      live.src = href;
      live.async = false;
      const type = template.getAttribute('type');
      if (type) live.type = type;
      if (integrity) live.integrity = integrity;
      if (thirdParty) {
        live.crossOrigin = 'anonymous';
      } else {
        const crossOrigin = template.getAttribute('crossorigin');
        if (crossOrigin !== null) live.crossOrigin = crossOrigin;
      }
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const fail = () => {
        if (settled) return;
        failed = true;
        externalScriptLoads.delete(href);
        live.remove();
        finish();
      };
      const timer = setTimeout(fail, EXTERNAL_SCRIPT_TIMEOUT_MS);
      live.addEventListener(
        'load',
        () => {
          if (settled) return;
          live.setAttribute('data-ac-loaded', '1');
          finish();
        },
        { once: true },
      );
      live.addEventListener('error', fail, { once: true });
      doc.head.appendChild(live);
    });
    if (!failed) {
      externalScriptLoads.set(href, promise);
    }
    return promise;
  }
}
