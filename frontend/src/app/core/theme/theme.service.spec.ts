import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    TestBed.configureTestingModule({});
  });

  it('initializes from DOM attribute and toggles dark/light via DOCUMENT', () => {
    const doc = TestBed.inject(DOCUMENT);
    doc.documentElement.setAttribute('data-theme', 'dark');

    const svc = TestBed.inject(ThemeService);
    expect(svc.theme()).toBe('dark');

    svc.toggle();
    expect(svc.theme()).toBe('light');
    expect(doc.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('acTheme')).toBe('light');

    svc.setTheme(true);
    expect(svc.theme()).toBe('dark');
    expect(doc.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('acTheme')).toBe('dark');
  });

  it('invokes getComputedStyle with defaultView as receiver when syncing theme-color meta', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.setAttribute('data-ac-auto', '');
    meta.content = '#ffffff';
    document.head.appendChild(meta);
    let sawWindowReceiver = false;
    const orig = window.getComputedStyle;
    window.getComputedStyle = function (this: unknown, el: Element) {
      sawWindowReceiver = this === window;
      return orig.call(window, el);
    };
    try {
      const svc = TestBed.inject(ThemeService);
      svc.setTheme(true);
      expect(sawWindowReceiver).toBe(true);
    } finally {
      window.getComputedStyle = orig;
      meta.remove();
    }
  });
});
