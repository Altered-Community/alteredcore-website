import { DEFAULT_HOST_CONFIG, setHostConfig } from './host-config';
import { onPageScroll, pageScrollTop, scrollPageTo, scrollerHeight, scrollerTop } from './scroller';

describe('scroller', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setHostConfig(DEFAULT_HOST_CONFIG);
  });

  it('is the window by default', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const heard = vi.fn();
    const stop = onPageScroll(heard);
    window.dispatchEvent(new Event('scroll'));
    stop();
    window.dispatchEvent(new Event('scroll'));
    scrollPageTo(40);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 40, behavior: 'instant' });
    expect([pageScrollTop(), scrollerTop(), scrollerHeight()]).toEqual([window.scrollY, 0, window.innerHeight]);
  });

  it('is the element of the page that scrolls, when it has one', () => {
    const element = document.createElement('main');
    const scrollTo = vi.fn();
    Object.assign(element, { scrollTo, scrollTop: 120, getBoundingClientRect: () => ({ top: 56 }) });
    Object.defineProperty(element, 'clientHeight', { value: 700 });
    setHostConfig({ ...DEFAULT_HOST_CONFIG, scroller: element });
    const heard = vi.fn();
    onPageScroll(heard);
    window.dispatchEvent(new Event('scroll'));
    expect(heard).not.toHaveBeenCalled();
    element.dispatchEvent(new Event('scroll'));
    expect(heard).toHaveBeenCalledTimes(1);
    scrollPageTo(0, 'smooth');
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect([pageScrollTop(), scrollerTop(), scrollerHeight()]).toEqual([120, 56, 700]);
  });
});
