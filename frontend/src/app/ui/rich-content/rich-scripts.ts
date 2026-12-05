const externalScriptLoads = new Map<string, Promise<void>>();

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
  return type !== 'module' && /^(?:const|let|class)\s+/m.test(code);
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

  cleanup(): void {
    this.runToken++;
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
  }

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

  private isAllowedExternalSrc(doc: Document, src: string): boolean {
    try {
      const parsed = new URL(src, doc.baseURI);
      const origin = doc.defaultView?.location?.origin ?? '';
      if (parsed.protocol === 'https:') {
        return true;
      }
      if (parsed.protocol === 'http:' && origin !== '' && parsed.origin === origin) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  private loadExternalScript(doc: Document, host: HTMLElement, src: string, template: HTMLScriptElement): Promise<void> {
    if (!this.isAllowedExternalSrc(doc, src)) {
      return Promise.resolve();
    }
    const existing = externalScriptLoads.get(src);
    if (existing) return existing;

    const alreadyInDom = doc.querySelector<HTMLScriptElement>(`script[src="${CSS.escape(src)}"]`);
    if (alreadyInDom && !host.contains(alreadyInDom)) {
      const resolved = Promise.resolve();
      externalScriptLoads.set(src, resolved);
      return resolved;
    }

    const promise = new Promise<void>((resolve) => {
      const live = doc.createElement('script');
      live.src = src;
      live.async = false;
      const type = template.getAttribute('type');
      if (type) live.type = type;
      const integrity = template.getAttribute('integrity');
      if (integrity) live.integrity = integrity;
      const crossOrigin = template.getAttribute('crossorigin');
      if (crossOrigin !== null) live.crossOrigin = crossOrigin;
      live.addEventListener('load', () => resolve(), { once: true });
      live.addEventListener(
        'error',
        () => {
          externalScriptLoads.delete(src);
          resolve();
        },
        { once: true },
      );
      doc.head.appendChild(live);
    });
    externalScriptLoads.set(src, promise);
    return promise;
  }
}
