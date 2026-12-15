import { runDeckImageAction } from './deck-image-actions';

describe('runDeckImageAction', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns unavailable (not copyFailed) when save or open throws a non-DeckImageUnavailable error (WND-051)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ 'content-type': 'image/jpeg' }),
        blob: () => Promise.resolve(new Blob(['x'], { type: 'image/jpeg' })),
      }),
    );
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      throw new Error('boom');
    });

    const saveMsg = await runDeckImageAction('save', { url: '/api/cards/deck-image?id=1' }, 'Test');
    expect(saveMsg).toContain('indisponible');
    expect(saveMsg).not.toContain('Enregistrez-la');

    vi.spyOn(window, 'open').mockReturnValue({ close: vi.fn(), location: { href: '' } } as unknown as Window);
    const openMsg = await runDeckImageAction('open', { url: '/api/cards/deck-image?id=1' }, 'Test');
    expect(openMsg).toContain('indisponible');
    expect(openMsg).not.toContain('Enregistrez-la');
  });

  it('returns copyFailed when clipboard API is unavailable during copy (WND-051)', async () => {
    vi.stubGlobal('ClipboardItem', undefined);
    const msg = await runDeckImageAction('copy', { url: '/api/cards/deck-image?id=1' }, 'Test');
    expect(msg).toContain('Enregistrez-la');
  });

  it('awaits prepare() inside ClipboardItem promise synchronously on dirty server deck copy (WND-031)', async () => {
    const writes: unknown[] = [];
    class FakeClipboardItem {
      constructor(readonly items: Record<string, Promise<Blob>>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: vi.fn((items: FakeClipboardItem[]) => {
          writes.push(items);
          return items[0].items['image/png'].then(() => undefined);
        }),
      },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'image/jpeg' }),
      blob: () => Promise.resolve(new Blob(['img'], { type: 'image/jpeg' })),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 10, height: 10, close: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(new Blob(['png'], { type: 'image/png' })));

    let resolveSave!: (ok: boolean) => void;
    const prepare = vi.fn(() => new Promise<boolean>((r) => (resolveSave = r)));

    const pending = runDeckImageAction('copy', { url: '/api/cards/deck-image?id=42' }, 'Deck', prepare);
    // navigator.clipboard.write MUST be invoked synchronously before prepare() settles (Safari gesture rule).
    expect(writes).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();

    resolveSave(true);
    const msg = await pending;
    expect(fetchMock).toHaveBeenCalledWith('/api/cards/deck-image?id=42', { credentials: 'same-origin', cache: 'no-store' });
    expect(msg).toContain('copiée');
  });

  it('returns unavailable when prepare() returns false on save or copy (WND-031)', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const msg = await runDeckImageAction('save', { url: '/api/cards/deck-image?id=42' }, 'Deck', async () => false);
    expect(msg).toContain('indisponible');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-image Content-Type and isolates opener even when prepare() is provided (NDK-001)', async () => {
    const close = vi.fn();
    const fakeTab = { opener: window as Window | null, location: { href: '' }, close };
    vi.spyOn(window, 'open').mockReturnValue(fakeTab as unknown as Window);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ 'content-type': 'text/html' }),
        blob: () => Promise.resolve(new Blob(['<script>'], { type: 'text/html' })),
      }),
    );
    const msg = await runDeckImageAction('open', { url: '/api/cards/deck-image?id=1' }, 'Deck', async () => true);
    expect(msg).toContain('indisponible');
    expect(fakeTab.opener).toBeNull();
    expect(fakeTab.location.href).toBe('');
    expect(close).toHaveBeenCalledTimes(1);
  });
});
