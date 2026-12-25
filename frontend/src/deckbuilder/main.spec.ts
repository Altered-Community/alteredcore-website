import { setAssetBase } from '../app/core/asset-url';
import { DEFAULT_HOST_CONFIG, hostConfig, setHostConfig } from '../app/core/host/host-config';
import { createMountDeckbuilder } from './main';
import type { DeckbuilderOptions } from './options';

function mockOptions(overrides: Partial<DeckbuilderOptions> = {}): DeckbuilderOptions {
  return {
    services: {
      decks: 'https://decks.test',
      cards: 'https://cards.test',
      uniques: 'https://uniques.test',
      cdn: 'https://cdn.test',
    },
    siteUrl: 'https://site.test',
    appName: 'Host',
    account: {
      user: null,
      token: async () => null,
      refresh: async () => null,
      login: () => undefined,
    },
    ...overrides,
  };
}

interface MockMediaList extends EventTarget {
  matches: boolean;
  listeners: Set<EventListenerOrEventListenerObject>;
}

function mockMatchMedia(initial: Record<string, boolean>) {
  const lists = new Map<string, MockMediaList>();
  const getList = (query: string) => {
    let list = lists.get(query);
    if (!list) {
      const target = new EventTarget();
      const listeners = new Set<EventListenerOrEventListenerObject>();
      const origAdd = target.addEventListener.bind(target);
      const origRemove = target.removeEventListener.bind(target);
      target.addEventListener = (type, listener, options) => {
        if (type === 'change' && listener) listeners.add(listener);
        origAdd(type, listener, options);
      };
      target.removeEventListener = (type, listener, options) => {
        if (type === 'change' && listener) listeners.delete(listener);
        origRemove(type, listener, options);
      };
      list = Object.assign(target, { matches: Boolean(initial[query]), listeners });
      lists.set(query, list);
    }
    return list;
  };
  window.matchMedia = ((query: string) => getList(query)) as unknown as typeof window.matchMedia;
  const set = (query: string, matches: boolean) => {
    const list = getList(query);
    if (list.matches === matches) return;
    list.matches = matches;
    list.dispatchEvent(new Event('change'));
  };
  const listenerCount = () => [...lists.values()].reduce((sum, list) => sum + list.listeners.size, 0);
  return { set, listenerCount };
}

describe('mountDeckbuilder', () => {
  const originalMatchMedia = window.matchMedia;
  let hostParent: HTMLElement;

  beforeEach(() => {
    hostParent = document.createElement('div');
    document.body.appendChild(hostParent);
    mockMatchMedia({});
  });

  afterEach(() => {
    hostParent.remove();
    document.head.querySelectorAll('link[href*="document.css"]').forEach((link) => link.remove());
    window.matchMedia = originalMatchMedia;
    setAssetBase('');
    setHostConfig(DEFAULT_HOST_CONFIG);
    vi.restoreAllMocks();
  });

  it('retries language loading after a transient failure and keeps the loaded language on remount', async () => {
    const loadLanguage = vi
      .fn<(lang: 'fr' | 'en') => Promise<void>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const loadStylesheet = vi.fn().mockResolvedValue(undefined);
    const app = { setUser: vi.fn(), destroy: vi.fn() };
    const start = vi.fn().mockResolvedValue(app);
    const mount = createMountDeckbuilder({ loadLanguage, loadStylesheet, start });

    await expect(mount(hostParent, mockOptions({ lang: 'en' }))).rejects.toThrow('offline');
    expect(hostParent.querySelector('ac-deckbuilder')).toBeNull();
    expect(start).not.toHaveBeenCalled();

    const first = await mount(hostParent, mockOptions({ lang: 'en' }));
    expect(loadLanguage).toHaveBeenCalledTimes(2);
    expect(hostParent.querySelector('ac-deckbuilder')?.shadowRoot?.querySelector('.ac-spa-root')?.getAttribute('lang')).toBe('en');
    first.destroy();

    // Once loaded, language stays cached and container.lang reflects the actual loaded language.
    const second = await mount(hostParent, mockOptions({ lang: 'fr' }));
    expect(loadLanguage).toHaveBeenCalledTimes(2);
    expect(hostParent.querySelector('ac-deckbuilder')?.shadowRoot?.querySelector('.ac-spa-root')?.getAttribute('lang')).toBe('en');
    second.destroy();
  });

  it('lets concurrent mounts recover when an in-flight language load fails', async () => {
    let rejectFirst!: (error: Error) => void;
    const loadLanguage = vi
      .fn<(lang: 'fr' | 'en') => Promise<void>>()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockResolvedValue(undefined);
    const loadStylesheet = vi.fn().mockResolvedValue(undefined);
    const start = vi.fn().mockResolvedValue({ setUser: vi.fn(), destroy: vi.fn() });
    const mount = createMountDeckbuilder({ loadLanguage, loadStylesheet, start });

    const p1 = mount(hostParent, mockOptions({ lang: 'en' }));
    const p2 = mount(hostParent, mockOptions({ lang: 'en' }));
    expect(loadLanguage).toHaveBeenCalledTimes(1);

    rejectFirst(new Error('network down'));
    await expect(p1).rejects.toThrow('network down');
    await expect(p2).rejects.toThrow('network down');

    const handle = await mount(hostParent, mockOptions({ lang: 'en' }));
    expect(loadLanguage).toHaveBeenCalledTimes(2);
    handle.destroy();
  });

  it('retries document.css via the default stylesheet helper after an error and caches it once loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loadLanguage = vi.fn().mockResolvedValue(undefined);
    const start = vi.fn().mockResolvedValue({ setUser: vi.fn(), destroy: vi.fn() });
    const mount = createMountDeckbuilder({ loadLanguage, start });

    // First mount: document.css errors -> warning logged, broken <link> removed, mount still succeeds.
    const firstPromise = mount(hostParent, mockOptions());
    await vi.waitFor(() => {
      const host = hostParent.querySelector('ac-deckbuilder');
      expect(host?.shadowRoot?.querySelector('link[href*="deckbuilder.css"]')).not.toBeNull();
      expect(document.head.querySelector('link[href*="document.css"]')).not.toBeNull();
    });
    const shadowLink1 = hostParent.querySelector('ac-deckbuilder')!.shadowRoot!.querySelector('link') as HTMLLinkElement;
    const docLink1 = document.head.querySelector('link[href*="document.css"]') as HTMLLinkElement;
    docLink1.onerror?.(new Event('error'));
    shadowLink1.onload?.(new Event('load'));
    const first = await firstPromise;
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(document.head.querySelector('link[href*="document.css"]')).toBeNull();
    first.destroy();

    // Second mount: document.css is retried and succeeds.
    const secondPromise = mount(hostParent, mockOptions());
    await vi.waitFor(() => {
      const host = hostParent.querySelector('ac-deckbuilder');
      expect(host?.shadowRoot?.querySelector('link[href*="deckbuilder.css"]')).not.toBeNull();
      expect(document.head.querySelector('link[href*="document.css"]')).not.toBeNull();
    });
    const shadowLink2 = hostParent.querySelector('ac-deckbuilder')!.shadowRoot!.querySelector('link') as HTMLLinkElement;
    const docLink2 = document.head.querySelector('link[href*="document.css"]') as HTMLLinkElement;
    docLink2.onload?.(new Event('load'));
    shadowLink2.onload?.(new Event('load'));
    const second = await secondPromise;
    expect(document.head.querySelectorAll('link[href*="document.css"]')).toHaveLength(1);
    second.destroy();

    // Third mount: document.css stays cached (no duplicate <link> appended).
    const thirdPromise = mount(hostParent, mockOptions());
    await vi.waitFor(() => {
      const host = hostParent.querySelector('ac-deckbuilder');
      expect(host?.shadowRoot?.querySelector('link[href*="deckbuilder.css"]')).not.toBeNull();
    });
    const shadowLink3 = hostParent.querySelector('ac-deckbuilder')!.shadowRoot!.querySelector('link') as HTMLLinkElement;
    shadowLink3.onload?.(new Event('load'));
    const third = await thirdPromise;
    expect(document.head.querySelectorAll('link[href*="document.css"]')).toHaveLength(1);
    third.destroy();
  });

  it('supports live density updates, skips redundant attribute writes, and detaches matchMedia listeners on destroy', async () => {
    const media = mockMatchMedia({ '(max-width: 767.98px)': false, '(pointer: coarse)': false });
    const loadLanguage = vi.fn().mockResolvedValue(undefined);
    const loadStylesheet = vi.fn().mockResolvedValue(undefined);
    const app = { setUser: vi.fn(), destroy: vi.fn() };
    const start = vi.fn().mockResolvedValue(app);
    const mount = createMountDeckbuilder({ loadLanguage, loadStylesheet, start });

    const handle = await mount(hostParent, mockOptions({ density: 'touch' }));
    const host = hostParent.querySelector('ac-deckbuilder') as HTMLElement;
    expect(host.getAttribute('data-density')).toBe('touch');
    expect(media.listenerCount()).toBe(2);

    const setAttr = vi.spyOn(host, 'setAttribute');

    // Explicit override updates data-density live; media query flips while fixed do not redundantly write data-density.
    handle.update({ density: 'pointer' });
    expect(host.getAttribute('data-density')).toBe('pointer');
    expect(setAttr).toHaveBeenCalledTimes(1);
    media.set('(max-width: 767.98px)', true);
    expect(host.getAttribute('data-density')).toBe('pointer');
    expect(setAttr).toHaveBeenCalledTimes(1);

    // Returning to null resumes following media queries immediately.
    handle.update({ density: null });
    expect(host.getAttribute('data-density')).toBe('touch');
    media.set('(max-width: 767.98px)', false);
    expect(host.getAttribute('data-density')).toBe('pointer');

    // Unrelated updates do not disturb density.
    handle.update({ user: { username: 'alice' }, uniquesFrontierFormat: 'season-2' });
    expect(app.setUser).toHaveBeenCalledWith({ username: 'alice' });
    expect(hostConfig().uniquesFrontierFormat).toBe('season-2');
    expect(host.getAttribute('data-density')).toBe('pointer');

    // Destroyed handle detaches matchMedia listeners and ignores late updates cleanly.
    handle.destroy();
    handle.destroy();
    expect(app.destroy).toHaveBeenCalledTimes(1);
    expect(media.listenerCount()).toBe(0);
    setAttr.mockClear();
    media.set('(max-width: 767.98px)', true);
    expect(setAttr).not.toHaveBeenCalled();
    handle.update({ user: null, density: 'touch', uniquesFrontierFormat: 'season-3' });
    expect(app.setUser).toHaveBeenCalledTimes(1);
    expect(hostConfig().uniquesFrontierFormat).toBe('season-2');
  });

  it('destroys the app, detaches density listeners, and removes the host when a shadow stylesheet fails', async () => {
    const media = mockMatchMedia({});
    const loadLanguage = vi.fn().mockResolvedValue(undefined);
    const loadStylesheet = vi.fn((href: string, parent: Node) =>
      parent === document.head ? Promise.resolve() : Promise.reject(new Error(`failed ${href}`)),
    );
    const app = { setUser: vi.fn(), destroy: vi.fn() };
    const start = vi.fn().mockResolvedValue(app);
    const mount = createMountDeckbuilder({ loadLanguage, loadStylesheet, start });

    await expect(mount(hostParent, mockOptions())).rejects.toThrow('failed');
    expect(app.destroy).toHaveBeenCalledTimes(1);
    expect(hostParent.querySelector('ac-deckbuilder')).toBeNull();
    expect(media.listenerCount()).toBe(0);
  });

  it('cleans up host and density listeners when start() rejects without unhandled stylesheet rejection', async () => {
    const media = mockMatchMedia({});
    const loadLanguage = vi.fn().mockResolvedValue(undefined);
    let rejectShadow!: (error: Error) => void;
    const loadStylesheet = vi.fn((_href: string, parent: Node) =>
      parent === document.head
        ? Promise.resolve()
        : new Promise<void>((_resolve, reject) => {
            rejectShadow = reject;
          }),
    );
    const start = vi.fn().mockRejectedValue(new Error('bootstrap failed'));
    const mount = createMountDeckbuilder({ loadLanguage, loadStylesheet, start });

    await expect(mount(hostParent, mockOptions())).rejects.toThrow('bootstrap failed');
    expect(hostParent.querySelector('ac-deckbuilder')).toBeNull();
    expect(media.listenerCount()).toBe(0);

    // Late rejection of the abandoned shadow stylesheet must not become an unhandled rejection.
    rejectShadow(new Error('late css failure'));
    await Promise.resolve();
  });

  it('handles synchronous throws in loadLanguage and loadStylesheet without poisoning caches or leaking listeners', async () => {
    const media = mockMatchMedia({});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loadLanguage = vi
      .fn<(lang: 'fr' | 'en') => Promise<void>>()
      .mockImplementationOnce(() => {
        throw new Error('sync lang boom');
      })
      .mockResolvedValue(undefined);
    let docAttempts = 0;
    let failShadowSync = false;
    const loadStylesheet = vi.fn((_href: string, parent: Node) => {
      if (parent === document.head) {
        docAttempts++;
        if (docAttempts === 1) throw new Error('sync fonts boom');
        return Promise.resolve();
      }
      if (failShadowSync) throw new Error('sync shadow boom');
      return Promise.resolve();
    });
    const app = { setUser: vi.fn(), destroy: vi.fn() };
    const start = vi.fn().mockResolvedValue(app);
    const mount = createMountDeckbuilder({ loadLanguage, loadStylesheet, start });

    // Sync throw in loadLanguage rejects cleanly and resets cache.
    await expect(mount(hostParent, mockOptions())).rejects.toThrow('sync lang boom');
    expect(media.listenerCount()).toBe(0);

    // Sync throw in document.css loadStylesheet warns and resets fonts so the next mount retries.
    const first = await mount(hostParent, mockOptions());
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(docAttempts).toBe(1);
    first.destroy();
    expect(media.listenerCount()).toBe(0);

    const second = await mount(hostParent, mockOptions());
    expect(docAttempts).toBe(2);
    second.destroy();
    expect(media.listenerCount()).toBe(0);

    // Sync throw in shadow loadStylesheet destroys app and cleans up host & density listeners.
    failShadowSync = true;
    await expect(mount(hostParent, mockOptions())).rejects.toThrow('sync shadow boom');
    expect(app.destroy).toHaveBeenCalledTimes(3);
    expect(hostParent.querySelector('ac-deckbuilder')).toBeNull();
    expect(media.listenerCount()).toBe(0);
    expect(docAttempts).toBe(2);
  });
});
