import { setAssetBase } from '../app/core/asset-url';
import { DEFAULT_HOST_CONFIG, hostConfig, setHostConfig, type HostConfig } from '../app/core/host/host-config';
import { setCurrentUiLocale, setSiteLocale } from '../app/core/i18n/locale-state';
import type { DeckbuilderOptions, MountDeckbuilder } from './options';

/** Folder of the package's files, wherever the page serves them. */
const files = new URL('.', import.meta.url).href;

function stylesheet(href: string, parent: Node): Promise<void> {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  const loaded = new Promise<void>((resolve, reject) => {
    link.onload = () => resolve();
    link.onerror = () => reject(new Error(`deck builder: ${href} did not load`));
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

/** Loaded once: the texts are read when the deck builder's modules load. */
let language: Promise<void> | null = null;

async function loadLanguage(lang: 'fr' | 'en'): Promise<void> {
  setCurrentUiLocale(lang);
  setSiteLocale(lang);
  if (!('$localize' in globalThis)) await import('@angular/localize/init');
  if (lang === 'fr') return;
  const [{ loadTranslations }, { translations }] = await Promise.all([
    import('@angular/localize'),
    import('../locale/messages.en.json'),
  ]);
  loadTranslations(translations);
}

/** Browsers ignore @font-face inside a shadow root. */
let fonts: Promise<void> | null = null;

function followDensity(element: HTMLElement, fixed: DeckbuilderOptions['density']): () => void {
  const queries = ['(pointer: coarse)', '(max-width: 767.98px)'].map((query) => matchMedia(query));
  const apply = () => element.setAttribute('data-density', fixed ?? (queries.some((q) => q.matches) ? 'touch' : 'pointer'));
  apply();
  queries.forEach((query) => query.addEventListener('change', apply));
  return () => queries.forEach((query) => query.removeEventListener('change', apply));
}

export const mountDeckbuilder: MountDeckbuilder = async (element, options) => {
  setAssetBase(files);
  setHostConfig(hostConfigOf(options, scrollerOf(element)));
  await (language ??= loadLanguage(options.lang ?? 'fr'));

  const host = document.createElement('ac-deckbuilder');
  host.setAttribute('data-theme', options.theme ?? 'light');
  const stopDensity = followDensity(host, options.density);
  const shadow = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div');
  container.className = 'ac-spa-root';
  container.lang = options.lang ?? 'fr';
  container.style.visibility = 'hidden';
  const styled = Promise.all([`${files}deckbuilder.css`, ...(options.stylesheets ?? [])].map((href) => stylesheet(href, shadow)));
  styled.catch(() => undefined); // reported by the await below
  shadow.appendChild(container);
  element.appendChild(host);

  const cleanUp = () => {
    stopDensity();
    host.remove();
  };
  try {
    fonts ??= stylesheet(`${files}document.css`, document.head).catch((error) => console.warn(error));
    // Only now: these modules read the language and the assets' folder as they load.
    const { startDeckbuilder } = await import('./start');
    const app = await startDeckbuilder({ shadow, container, basePath: options.basePath ?? '/', account: options.account });
    try {
      await styled;
    } catch (error) {
      app.destroy();
      throw error;
    }
    container.style.visibility = '';
    return {
      update: ({ user, uniquesFrontierFormat }) => {
        if (user !== undefined) app.setUser(user);
        if (uniquesFrontierFormat) setHostConfig({ ...hostConfig(), uniquesFrontierFormat });
      },
      destroy: () => {
        app.destroy();
        cleanUp();
      },
    };
  } catch (error) {
    cleanUp();
    throw error;
  }
};
