import { vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { DEFAULT_HOST_CONFIG, setHostConfig } from '../../../core/host/host-config';
import { DeckImageUnavailable, deckImageFileName, deckImageSource, openDeckImage } from './deck-image';
import type { Deck } from './models';

describe('deckImageFileName', () => {
  it('keeps letters and digits of the name, in lower case, without accents', () => {
    expect(deckImageFileName('Fen & Crowbar · Frontier')).toBe('fen-crowbar-frontier.jpg');
    expect(deckImageFileName('Éclair d’été — v2')).toBe('eclair-d-ete-v2.jpg');
  });

  it('falls back to « deck » for a name without letters', () => {
    expect(deckImageFileName('')).toBe('deck.jpg');
    expect(deckImageFileName('· — ·')).toBe('deck.jpg');
  });

  it('keeps 80 characters at most', () => {
    expect(deckImageFileName('a '.repeat(100)).length).toBeLessThanOrEqual(84);
  });
});

describe('deckImageSource', () => {
  afterEach(() => resetRuntimeConfigForTests());

  it('is the cards endpoint of the site, by the deck id', () => {
    setRuntimeConfigForTests({ baseUrl: '/site/' });
    expect(deckImageSource('abc')).toEqual({ url: '/site/api/cards/deck-image?id=abc&lang=fr' });
  });

  it('sends a guest deck its hero and cards, without its id', () => {
    setRuntimeConfigForTests({ baseUrl: '/site/' });
    const guest: Deck = {
      id: 'guest-1',
      name: 'Mon deck',
      format: 'standard',
      guest: true,
      hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra', faction: 'AX' },
      deckCards: [{ cardReference: 'ALT_CORE_B_AX_04_C', quantity: 3 }],
    };
    const source = deckImageSource('guest-1', guest);
    expect(source?.url).toBe('/site/api/cards/deck-image?lang=fr');
    expect(JSON.parse(source?.body ?? '')).toEqual({
      name: 'Mon deck',
      format: 'standard',
      hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra', faction: 'AX' },
      cards: [{ cardReference: 'ALT_CORE_B_AX_04_C', quantity: 3 }],
    });
  });

  it('is null when the deck id is empty, and without the site', () => {
    expect(deckImageSource('')).toBeNull();
    setHostConfig({ ...DEFAULT_HOST_CONFIG, features: { ...DEFAULT_HOST_CONFIG.features, siteApi: false } });
    expect(deckImageSource('abc')).toBeNull();
  });
});

describe('openDeckImage security hardening', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetRuntimeConfigForTests();
  });

  it('rejects non-image Content-Type (e.g. text/html, image/svg+xml) and closes the pre-opened tab', async () => {
    const close = vi.fn();
    const fakeTab = { opener: window as Window | null, location: { href: '' }, close };
    vi.spyOn(window, 'open').mockReturnValue(fakeTab as unknown as Window);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<script>alert(1)</script>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    );

    await expect(openDeckImage({ url: '/api/cards/deck-image?id=1' })).rejects.toBeInstanceOf(DeckImageUnavailable);
    expect(close).toHaveBeenCalledTimes(1);
    expect(fakeTab.location.href).toBe('');
  });

  it('nulls tab.opener before navigating, re-wraps MIME type, and sends X-CSRF-Token only for same-origin paths', async () => {
    setRuntimeConfigForTests({ csrf: 'secret-token' });
    const events: string[] = [];
    let opener: Window | null = window;
    let href = '';
    const fakeTab = {
      get opener() {
        return opener;
      },
      set opener(val: Window | null) {
        opener = val;
        events.push(`opener:${String(val)}`);
      },
      location: {
        get href() {
          return href;
        },
        set href(val: string) {
          href = val;
          events.push(`href:${val}`);
        },
      },
      close: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(fakeTab as unknown as Window);
    const createdBlobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      createdBlobs.push(obj as Blob);
      return 'blob:safe-image';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response('img', { status: 200, headers: { 'Content-Type': 'image/png; charset=binary' } }));

    await openDeckImage({ url: '/api/cards/deck-image?lang=fr', body: '{}' });
    expect(events).toEqual(['opener:null', 'href:blob:safe-image']);
    expect(createdBlobs[0].type).toBe('image/png');
    expect((fetchSpy.mock.calls[0][1]?.headers as Record<string, string>)['X-CSRF-Token']).toBe('secret-token');

    await openDeckImage({ url: 'https://evil.example/api/cards/deck-image', body: '{}' });
    expect((fetchSpy.mock.calls[1][1]?.headers as Record<string, string>)['X-CSRF-Token']).toBeUndefined();

    await openDeckImage({ url: '//evil.example/api/cards/deck-image', body: '{}' });
    expect((fetchSpy.mock.calls[2][1]?.headers as Record<string, string>)['X-CSRF-Token']).toBeUndefined();
  });

  it('passes noopener,noreferrer on popup-blocked fallback window.open()', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fallback');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('jpg', { status: 200, headers: { 'Content-Type': 'image/jpeg' } }),
    );

    await openDeckImage({ url: '/api/cards/deck-image?id=1' });
    expect(openSpy).toHaveBeenLastCalledWith('blob:fallback', '_blank', 'noopener,noreferrer');
  });
});
