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

function mockMatchMedia(initial: Record<string, boolean>) {
  const lists = new Map<string, EventTarget & { matches: boolean }>();
  const getList = (query: string) => {
    let list = lists.get(query);
    if (!list) {
      list = Object.assign(new EventTarget(), { matches: Boolean(initial[query]) });
      lists.set(query, list);
    }
    return list;
  };
  window.matchMedia = ((query: string) => getList(query)) as unknown as typeof window.matchMedia;
  return (query: string, matches: boolean) => {
    const list = getList(query);
    if (list.matches === matches) return;
    list.matches = matches;
    list.dispatchEvent(new Event('change'));
  };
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

  it('retries language loading after a transient failure instead of poisoning the cache', async () => {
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
    expect(hostParent.querySelector('ac-deckbuilder')).not.toBeNull();
    first.destroy();

    // Once loaded, language stays cached across subsequent mounts.
    const second = await mount(hostParent, mockOptions({ lang: 'en' }));
    expect(loadLanguage).toHaveBeenCalledTimes(2);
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

  it('retries document.css fonts on subsequent mount after a failure and removes the broken link', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loadLanguage = vi.fn().mockResolvedValue(undefined);
    const start = vi.fn().mockResolvedValue({ setUser: vi.fn(), destroy: vi.fn() });
    // Intercept only shadow stylesheets; let document.css use the real <link> loader via a custom wrapper?
    // Test real stylesheet failure/retry by driving the link appended to document.head.
    const mount = createMountDeckbuilder({
      loadLanguage,
      loadStylesheet: (href, parent) => {
        if (parent !== document.head) return Promise.resolve();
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
      },
      start,
    });

    // First mount: document.css fails -> warning logged, broken <link> removed, mount still succeeds.
    const first = await mount(hostParent, mockOptions());
    const firstLink = document.head.querySelector('link[href*="document.css"]') as HTMLLinkElement;
    expect(firstLink).not.toBeNull();
    firstLink.onerror?.(new Event('error'));
    await Promise.resolve();
    await Promise.resolve();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(document.head.querySelector('link[href*="document.css"]')).toBeNull();
    first.destroy();

    // Second mount: document.css is retried and succeeds.
    const second = await mount(hostParent, mockOptions());
    const secondLink = document.head.querySelector('link[href*="document.css"]') as HTMLLinkElement;
    expect(secondLink).not.toBeNull();
    secondLink.onload?.(new Event('load'));
    await Promise.resolve();
    second.destroy();

    // Third mount: document.css stays cached (no duplicate <link>).
    const third = await mount(hostParent, mockOptions());
    expect(document.head.querySelectorAll('link[href*="document.css"]')).toHaveLength(1);
    third.destroy();
  });

  it('retries document.css via the default stylesheet helper when the first link errors', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loadLanguage = vi.fn().mockResolvedValue(undefined);
    const start = vi.fn().mockResolvedValue({ setUser: vi.fn(), destroy: vi.fn() });
    const mount = createMountDeckbuilder({ loadLanguage, start });

    const firstPromise = mount(hostParent, mockOptions());
    await vi.waitFor(() => {
      const host = hostParent.querySelector('ac-deckbuilder');
      expect(host?.shadowRoot?.querySelector('link[href*="deckbuilder.css"]')).not.toBeNull();
      expect(document.head.querySelector('link[href*="document.css"]')).not.toBeNull();
    });

    const shadowLink = hostParent.querySelector('ac-deckbuilder')!.shadowRoot!.querySelector('link') as HTMLLinkElement;
    const docLink1 = document.head.querySelector('link[href*="document.css"]') as HTMLLinkElement;
    docLink1.onerror?.(new Event('error'));
    shadowLink.onload?.(new Event('load'));
    const first = await firstPromise;
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(document.head.querySelector('link[href*="document.css"]')).toBeNull();
    first.destroy();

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
  });

  it('supports live density updates and returning to automatic media-query density', async () => {
    const setMedia = mockMatchMedia({ '(max-width: 767.98px)': false, '(pointer: coarse)': false });
    const loadLanguage = vi.fn().mockResolvedValue(undefined);
    const loadStylesheet = vi.fn().mockResolvedValue(undefined);
    const app = { setUser: vi.fn(), destroy: vi.fn() };
    const start = vi.fn().mockResolvedValue(app);
    const mount = createMountDeckbuilder({ loadLanguage, loadStylesheet, start });

    const handle = await mount(hostParent, mockOptions({ density: 'touch' }));
    const host = hostParent.querySelector('ac-deckbuilder') as HTMLElement;
    expect(host.getAttribute('data-density')).toBe('touch');

    // Explicit override updates data-density live and ignores media queries while fixed.
    handle.update({ density: 'pointer' });
    expect(host.getAttribute('data-density')).toBe('pointer');
    setMedia('(max-width: 767.98px)', true);
    expect(host.getAttribute('data-density')).toBe('pointer');

    // Returning to null resumes following media queries immediately.
    handle.update({ density: null });
    expect(host.getAttribute('data-density')).toBe('touch');
    setMedia('(max-width: 767.98px)', false);
    expect(host.getAttribute('data-density')).toBe('pointer');

    // Unrelated updates do not disturb density.
    handle.update({ user: { username: 'alice' }, uniquesFrontierFormat: 'season-2' });
    expect(app.setUser).toHaveBeenCalledWith({ username: 'alice' });
    expect(hostConfig().uniquesFrontierFormat).toBe('season-2');
    expect(host.getAttribute('data-density')).toBe('pointer');

    // Destroyed handle ignores late updates cleanly.
    handle.destroy();
    handle.destroy();
    expect(app.destroy).toHaveBeenCalledTimes(1);
    handle.update({ user: null, density: 'touch', uniquesFrontierFormat: 'season-3' });
    expect(app.setUser).toHaveBeenCalledTimes(1);
    expect(hostConfig().uniquesFrontierFormat).toBe('season-2');
  });
});
