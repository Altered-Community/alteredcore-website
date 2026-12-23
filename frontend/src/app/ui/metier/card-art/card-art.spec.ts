import { TestBed } from '@angular/core/testing';
import { cardBackUrl } from '../card-art-urls';
import { DEFAULT_HOST_CONFIG, setHostConfig, type LocalArt } from '../../../core/host/host-config';
import { AcCardArt } from './card-art';

describe('AcCardArt', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    setHostConfig(DEFAULT_HOST_CONFIG);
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
