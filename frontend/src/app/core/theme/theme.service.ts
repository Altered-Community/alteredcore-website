import { DOCUMENT } from '@angular/common';
import { Service, inject, signal } from '@angular/core';

export type SiteTheme = 'light' | 'dark';

@Service()
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  private readonly current = signal<SiteTheme>(this.readInitial());

  readonly theme = this.current.asReadonly();

  setTheme(dark: boolean): void {
    const next: SiteTheme = dark ? 'dark' : 'light';
    const root = this.doc.documentElement;
    if (dark) root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
    try {
      this.doc.defaultView?.localStorage.setItem('acTheme', next);
    } catch {
      // Storage unavailable (private mode or tests).
    }
    this.current.set(next);
    this.syncThemeColor();
  }

  toggle(): void {
    this.setTheme(this.current() !== 'dark');
  }

  private readInitial(): SiteTheme {
    return this.doc.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  private syncThemeColor(): void {
    const meta = this.doc.querySelector('meta[name="theme-color"][data-ac-auto]');
    const win = this.doc.defaultView;
    if (!meta || typeof win?.getComputedStyle !== 'function') return;
    const bg = win.getComputedStyle(this.doc.documentElement).getPropertyValue('--ac-header-bg').trim();
    if (bg) meta.setAttribute('content', bg);
  }
}
