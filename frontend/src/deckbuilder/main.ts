import { setAssetBase } from '../app/core/asset-url';
import { BREAKPOINTS } from '../app/core/breakpoints';
import { DEFAULT_HOST_CONFIG, hostConfig, setHostConfig, type HostConfig } from '../app/core/host/host-config';
import { setCurrentUiLocale, setSiteLocale } from '../app/core/i18n/locale-state';
import type { DeckbuilderAccount, DeckbuilderOptions, MountDeckbuilder } from './options';
import type { DeckBuilderMount } from './start';

/** Folder of the package's files, wherever the page serves them. */
const files = new URL('.', import.meta.url).href;

function stylesheet(href: string, parent: Node): Promise<void> {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  const loaded = new Promise<void>((resolve, reject) => {
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      reject(new Error(`deck builder: ${href} did not load`));
    };
  });
  parent.appendChild(link);
  return loaded;
}

/** `element` or its nearest ancestor that scrolls, across shadow roots; null when it is the window. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  let node: Node | null = element;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node instanceof HTMLElement && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
    node = node instanceof ShadowRoot ? node.host : node.parentNode;
  }
  return null;
}

function hostConfigOf(options: DeckbuilderOptions, scroller: HTMLElement | null): HostConfig {
  const url = (value: string) => value.replace(/\/+$/, '');
  const { services } = options;
  return {
    baseUrl: url(options.siteUrl),
    siteName: options.appName,
    csrf: '',
    iconsUrl: `${files}icons.svg`,
    cardAssetsUrl: `${files}card-renderer`,
    uniquesFrontierFormat: options.uniquesFrontierFormat ?? DEFAULT_HOST_CONFIG.uniquesFrontierFormat,
    services: {
      cards: url(services.cards),
      cardApi: url(services.cards),
      cdn: url(services.cdn),
      communityCdn: url(services.communityCdn ?? services.cdn),
      uniques: url(services.uniques),
      decks: url(services.decks),
      collection: '',
      ownership: '',
    },
    features: {
      siteApi: false,
      cards: false,
      ownership: false,
      equinoxImport: false,
      cardPage: 'link',
      altArtsPage: false,
      renderedCards: false,
    },
    scroller,
    localArt: options.localArt ?? null,
    guestCopy: options.onGuestCopy ?? null,
    deckUrl: options.deckUrl ?? null,
  };
}

async function loadLanguage(lang: 'fr' | 'en'): Promise<void> {
  if (!('$localize' in globalThis)) await import('@angular/localize/init');
  if (lang !== 'fr') {
    const [{ loadTranslations }, { translations }] = await Promise.all([
      import('@angular/localize'),
      import('../locale/messages.en.json'),
    ]);
    loadTranslations(translations);
  }
  setCurrentUiLocale(lang);
  setSiteLocale(lang);
}

interface DensityController {
  set(mode: 'pointer' | 'touch' | null): void;
  stop(): void;
}

function followDensity(element: HTMLElement, initial: DeckbuilderOptions['density']): DensityController {
  let fixed: 'pointer' | 'touch' | null = initial ?? null;
  const queries =
    typeof matchMedia === 'function'
      ? ['(pointer: coarse)', `(max-width: ${BREAKPOINTS.medium - 0.02}px)`].map((query) => matchMedia(query))
      : [];
  const apply = () => {
    const next = fixed ?? (queries.some((q) => q.matches) ? 'touch' : 'pointer');
    if (element.getAttribute('data-density') !== next) element.setAttribute('data-density', next);
  };
  apply();
  queries.forEach((query) => query.addEventListener('change', apply));
  return {
    set: (mode) => {
      fixed = mode;
      apply();
    },
    stop: () => queries.forEach((query) => query.removeEventListener('change', apply)),
  };
}

function safePromise<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return fn();
  } catch (error) {
    return Promise.reject(error);
  }
}

export interface DeckbuilderRuntime {
  loadLanguage?: (lang: 'fr' | 'en') => Promise<void>;
  loadStylesheet?: (href: string, parent: Node) => Promise<void>;
  start?: (mount: DeckBuilderMount) => Promise<{
    setUser(user: DeckbuilderAccount['user']): void;
    destroy(): void;
  }>;
}

export function createMountDeckbuilder(runtime: DeckbuilderRuntime = {}): MountDeckbuilder {
  const runLanguage = runtime.loadLanguage ?? loadLanguage;
  const runStylesheet = runtime.loadStylesheet ?? stylesheet;
  const runStart =
    runtime.start ??
    (async (mount) => {
      // Only now: these modules read the language and the assets' folder as they load.
      const { startDeckbuilder } = await import('./start');
      return startDeckbuilder(mount);
    });

  /** Loaded once: the texts are read when the deck builder's modules load. */
  let language: Promise<'fr' | 'en'> | null = null;
  /** Browsers ignore @font-face inside a shadow root. */
  let fonts: Promise<void> | null = null;

  const ensureLanguage = (lang: 'fr' | 'en'): Promise<'fr' | 'en'> => {
    if (!language) {
      const loading = safePromise(() => runLanguage(lang))
        .then(() => lang)
        .catch((error) => {
          if (language === loading) language = null;
          throw error;
        });
      language = loading;
    }
    return language;
  };

  const ensureFonts = (): void => {
    if (fonts) return;
    const loading = safePromise(() => runStylesheet(`${files}document.css`, document.head)).catch((error) => {
      if (fonts === loading) fonts = null;
      console.warn(error);
    });
    fonts = loading;
  };

  return async (element, options) => {
    setAssetBase(files);
    setHostConfig(hostConfigOf(options, scrollerOf(element)));
    const lang = await ensureLanguage(options.lang ?? 'fr');

    const host = document.createElement('ac-deckbuilder');
    host.setAttribute('data-theme', options.theme ?? 'light');
    const density = followDensity(host, options.density);
    const cleanUp = () => {
      density.stop();
      host.remove();
    };
    try {
      const shadow = host.attachShadow({ mode: 'open' });
      const container = document.createElement('div');
      container.className = 'ac-spa-root';
      container.lang = lang;
      container.style.visibility = 'hidden';
      const styled = Promise.all(
        [`${files}deckbuilder.css`, ...(options.stylesheets ?? [])].map((href) =>
          safePromise(() => runStylesheet(href, shadow)),
        ),
      );
      styled.catch(() => undefined); // reported by the await below
      shadow.appendChild(container);
      element.appendChild(host);

      ensureFonts();
      const app = await runStart({ shadow, container, basePath: options.basePath ?? '/', account: options.account });
      try {
        await styled;
      } catch (error) {
        app.destroy();
        throw error;
      }
      container.style.visibility = '';
      let destroyed = false;
      return {
        update: ({ user, uniquesFrontierFormat, density: nextDensity }) => {
          if (destroyed) return;
          if (user !== undefined) app.setUser(user);
          if (uniquesFrontierFormat) setHostConfig({ ...hostConfig(), uniquesFrontierFormat });
          if (nextDensity !== undefined) density.set(nextDensity);
        },
        destroy: () => {
          if (destroyed) return;
          destroyed = true;
          app.destroy();
          cleanUp();
        },
      };
    } catch (error) {
      cleanUp();
      throw error;
    }
  };
}

export const mountDeckbuilder: MountDeckbuilder = createMountDeckbuilder();
