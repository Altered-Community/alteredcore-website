import { KeyboardInsetTracker, keyboardInset } from './keyboard-inset';

describe('keyboardInset', () => {
  it('gives the height the keyboard hides and the height left above it', () => {
    expect(keyboardInset({ layoutHeight: 844, height: 508, offsetTop: 0, scale: 1 })).toEqual({ inset: 336, height: 508 });
  });

  it('counts the visible area scrolled down to the focused field (iOS)', () => {
    expect(keyboardInset({ layoutHeight: 844, height: 508, offsetTop: 120, scale: 1 })).toEqual({ inset: 216, height: 508 });
  });

  it('ignores the browser bars moving and pinch-zoom', () => {
    expect(keyboardInset({ layoutHeight: 844, height: 790, offsetTop: 0, scale: 1 })).toBeNull();
    expect(keyboardInset({ layoutHeight: 844, height: 422, offsetTop: 0, scale: 2 })).toBeNull();
  });
});

describe('KeyboardInsetTracker', () => {
  it('sets the variables on the container while the keyboard shows, and clears them at the end', () => {
    const el = document.createElement('div');
    const vv = new EventTarget() as EventTarget & { height: number; offsetTop: number; scale: number };
    Object.assign(vv, { height: 500, offsetTop: 0, scale: 1 });
    // jsdom has no visual viewport.
    const before = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    const tracker = new KeyboardInsetTracker(() => el);

    expect(tracker.visible).toBe(false);
    tracker.start();
    expect(tracker.visible).toBe(true);
    expect(el.style.getPropertyValue('--ac-keyboard-inset')).toBe('300px');
    expect(el.style.getPropertyValue('--ac-visible-height')).toBe('500px');
    expect(el.hasAttribute('data-ac-keyboard')).toBe(true);

    tracker.end();
    expect(tracker.visible).toBe(false);
    expect(el.style.getPropertyValue('--ac-keyboard-inset')).toBe('');
    expect(el.hasAttribute('data-ac-keyboard')).toBe(false);
    if (before) Object.defineProperty(window, 'visualViewport', before);
    else delete (window as { visualViewport?: unknown }).visualViewport;
    vi.restoreAllMocks();
  });
});
