import { TestBed } from '@angular/core/testing';
import { cardBackUrl } from '../card-art-urls';
import { DEFAULT_HOST_CONFIG, setHostConfig, type LocalArt } from '../../../core/host/host-config';
import { AcCardArt, AcViewportLoader, resetMissingSourcesForTests } from './card-art';

describe('AcCardArt', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    setHostConfig(DEFAULT_HOST_CONFIG);
    resetMissingSourcesForTests();
  });

  function showWith(localArt: LocalArt) {
    setHostConfig({ ...DEFAULT_HOST_CONFIG, localArt });
    const fixture = TestBed.createComponent(AcCardArt);
    fixture.componentRef.setInput('reference', 'ALT_CORE_B_AX_04_C');
    fixture.componentRef.setInput('sources', ['https://cdn.example.test/a.webp', cardBackUrl()]);
    fixture.componentRef.setInput('eager', true);
    fixture.detectChanges();
    return { fixture, img: () => (fixture.nativeElement as HTMLElement).querySelector('img') };
  }

  it('shows the image of the device, and does not ask to keep it', async () => {
    const keep = vi.fn();
    const { fixture, img } = showWith({ get: () => null, lookup: async () => 'blob:kept', keep });
    // Nothing downloads before the device has answered.
    expect(img()).toBeNull();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    expect(img()?.getAttribute('src')).toBe('blob:kept');
    img()?.dispatchEvent(new Event('load'));
    expect(keep).not.toHaveBeenCalled();
  });

  it.each([
    ['has none', async () => null],
    ['fails', () => Promise.reject(new Error('disk'))],
  ])('downloads the image when the device %s, then gives it to keep', async (_name, lookup) => {
    const keep = vi.fn();
    const { fixture, img } = showWith({ get: () => null, lookup, keep });
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    expect(img()?.getAttribute('src')).toBe('https://cdn.example.test/a.webp');
    img()?.dispatchEvent(new Event('load'));
    expect(keep).toHaveBeenCalledExactlyOnceWith('https://cdn.example.test/a.webp');
  });

  describe('a source the CDN does not have', () => {
    const SOURCES = ['https://cdn.example.test/frameless.webp', 'https://cdn.example.test/card.webp', cardBackUrl()];
    function portrait() {
      const fixture = TestBed.createComponent(AcCardArt);
      fixture.componentRef.setInput('reference', 'ALT_CORE_P_AX_01_C');
      fixture.componentRef.setInput('sources', SOURCES);
      fixture.componentRef.setInput('eager', true);
      fixture.detectChanges();
      const img = () => fixture.nativeElement.querySelector('img') as HTMLImageElement;
      const answer = (type: 'load' | 'error') => {
        img().dispatchEvent(new Event(type));
        fixture.detectChanges();
      };
      return { src: () => img().getAttribute('src'), answer };
    }

    it('is not asked for again by the next portrait once the source after it loaded', () => {
      const first = portrait();
      expect(first.src()).toBe(SOURCES[0]);
      first.answer('error');
      expect(first.src()).toBe(SOURCES[1]);
      first.answer('load');
      expect(portrait().src()).toBe(SOURCES[1]);
    });

    it('is asked for again when nothing loaded but the card back (offline)', () => {
      const first = portrait();
      first.answer('error');
      first.answer('error');
      expect(first.src()).toBe(cardBackUrl());
      first.answer('load');
      expect(portrait().src()).toBe(SOURCES[0]);
    });
  });

  it('emits imageLoaded and sets hasImage() when a real image URL loads', () => {
    const fixture = TestBed.createComponent(AcCardArt);
    const comp = fixture.componentInstance;
    const loadedSpy = vi.fn();
    const missingSpy = vi.fn();
    comp.imageLoaded.subscribe(loadedSpy);
    comp.imageMissing.subscribe(missingSpy);

    fixture.componentRef.setInput('reference', 'ALT_CORE_B_AX_04_C');
    fixture.componentRef.setInput('sources', ['https://cdn.example.test/real.webp', cardBackUrl()]);
    fixture.componentRef.setInput('eager', true);
    fixture.detectChanges();

    const img = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    expect(img).not.toBeNull();
    img.dispatchEvent(new Event('load'));
    fixture.detectChanges();

    expect(loadedSpy).toHaveBeenCalledTimes(1);
    expect(missingSpy).not.toHaveBeenCalled();
    expect(comp.hasImage()).toBe(true);
  });

  it('emits imageMissing once and keeps hasImage() false when falling back to cardBackUrl()', () => {
    const fixture = TestBed.createComponent(AcCardArt);
    const comp = fixture.componentInstance;
    const loadedSpy = vi.fn();
    const missingSpy = vi.fn();
    comp.imageLoaded.subscribe(loadedSpy);
    comp.imageMissing.subscribe(missingSpy);

    fixture.componentRef.setInput('reference', 'ALT_ALIZE_B_LY_39_E');
    fixture.componentRef.setInput('sources', ['https://cdn.example.test/missing.webp', cardBackUrl()]);
    fixture.componentRef.setInput('eager', true);
    fixture.detectChanges();

    const img = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(missingSpy).toHaveBeenCalledTimes(1);
    expect(loadedSpy).not.toHaveBeenCalled();
    expect(comp.hasImage()).toBe(false);

    // Loading the cardback fallback itself must NOT report a real image as loaded.
    img.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(loadedSpy).not.toHaveBeenCalled();
    expect(comp.hasImage()).toBe(false);

    // Further errors at the end of the chain must not emit imageMissing again.
    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(missingSpy).toHaveBeenCalledTimes(1);
  });
});

describe('AcViewportLoader', () => {
  interface FakeIOInstance {
    readonly root: Element | Document | null;
    readonly observed: Set<Element>;
    readonly disconnected: boolean;
    trigger(target: Element, isIntersecting: boolean): void;
  }

  let instances: FakeIOInstance[];

  beforeEach(() => {
    vi.useFakeTimers();
    instances = [];
    class FakeIntersectionObserver {
      readonly root: Element | Document | null;
      readonly observed = new Set<Element>();
      disconnected = false;
      private readonly cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.cb = cb;
        this.root = options?.root ?? null;
        instances.push(this as unknown as FakeIOInstance);
      }
      observe(el: Element): void {
        this.observed.add(el);
      }
      unobserve(el: Element): void {
        this.observed.delete(el);
      }
      disconnect(): void {
        this.disconnected = true;
        this.observed.clear();
      }
      trigger(target: Element, isIntersecting: boolean): void {
        this.cb(
          [{ target, isIntersecting } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
    }
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
    setHostConfig(DEFAULT_HOST_CONFIG);
    document.body.innerHTML = '';
  });

  it('uses viewport observer (root: null) for elements outside scroller() while keeping scroller() for descendants', () => {
    const main = document.createElement('main');
    const inside = document.createElement('div');
    main.appendChild(inside);
    const overlay = document.createElement('div');
    document.body.append(main, overlay);

    setHostConfig({ ...DEFAULT_HOST_CONFIG, scroller: main });
    const loader = TestBed.inject(AcViewportLoader);

    const onInside = vi.fn();
    const onOutside = vi.fn();
    loader.observe(inside, onInside);
    loader.observe(overlay, onOutside);

    expect(instances).toHaveLength(2);
    const scrollerObs = instances.find((io) => io.root === main);
    const viewportObs = instances.find((io) => io.root === null);
    expect(scrollerObs?.observed.has(inside)).toBe(true);
    expect(viewportObs?.observed.has(overlay)).toBe(true);

    viewportObs!.trigger(overlay, true);
    vi.advanceTimersByTime(150);
    expect(onOutside).toHaveBeenCalledTimes(1);
    expect(viewportObs!.observed.has(overlay)).toBe(false);

    scrollerObs!.trigger(inside, true);
    vi.advanceTimersByTime(150);
    expect(onInside).toHaveBeenCalledTimes(1);
    expect(scrollerObs!.observed.has(inside)).toBe(false);
  });

  it('uses viewport observer for .cdk-overlay-container elements inside a ShadowRoot hosted under scroller()', () => {
    const main = document.createElement('main');
    const host = document.createElement('div');
    main.appendChild(host);
    document.body.appendChild(main);

    const shadow = host.attachShadow({ mode: 'open' });
    const gridTile = document.createElement('div');
    const cdkOverlay = document.createElement('div');
    cdkOverlay.className = 'cdk-overlay-container';
    const heroTile = document.createElement('div');
    cdkOverlay.appendChild(heroTile);
    shadow.append(gridTile, cdkOverlay);

    setHostConfig({ ...DEFAULT_HOST_CONFIG, scroller: main });
    const loader = TestBed.inject(AcViewportLoader);

    const onGrid = vi.fn();
    const onHero = vi.fn();
    loader.observe(gridTile, onGrid);
    loader.observe(heroTile, onHero);

    const scrollerObs = instances.find((io) => io.root === main);
    const viewportObs = instances.find((io) => io.root === null);
    expect(scrollerObs?.observed.has(gridTile)).toBe(true);
    expect(viewportObs?.observed.has(heroTile)).toBe(true);

    viewportObs!.trigger(heroTile, true);
    vi.advanceTimersByTime(150);
    expect(onHero).toHaveBeenCalledTimes(1);

    loader.unobserve(gridTile);
    expect(scrollerObs!.observed.has(gridTile)).toBe(false);
    expect(onGrid).not.toHaveBeenCalled();
  });
});
