import { DOCUMENT } from '@angular/common';
import { Service, inject, signal } from '@angular/core';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

@Service()
export class PwaService {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private initialized = false;

  readonly installAvailable = signal(false);
  readonly iosInstallHint = signal(false);

  init(): void {
    if (this.initialized) return;
    const win = this.doc.defaultView;
    if (!win) return;
    this.initialized = true;

    if ('serviceWorker' in win.navigator) {
      const swUrl = this.bootstrap.siteUrl('/sw.php');
      const scope = this.bootstrap.baseUrl() ? `${this.bootstrap.baseUrl().replace(/\/+$/, '')}/` : '/';
      win.navigator.serviceWorker.register(swUrl, { scope }).catch(() => undefined);
    }

    const ua = win.navigator.userAgent ?? '';
    const isIpadOs = /Macintosh/i.test(ua) && (win.navigator.maxTouchPoints ?? 0) > 1;
    const isIos = /iPhone|iPad|iPod/i.test(ua) || isIpadOs;
    const isStandalone =
      win.matchMedia?.('(display-mode: standalone)').matches === true ||
      Boolean((win.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isIos && !isStandalone && !this.isDismissed()) {
      this.iosInstallHint.set(true);
    }

    win.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      if (!this.isDismissed()) {
        this.installAvailable.set(true);
      }
    });

    win.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.installAvailable.set(false);
      this.iosInstallHint.set(false);
    });
  }

  async promptInstall(): Promise<void> {
    if (!this.deferredPrompt) return;
    await this.deferredPrompt.prompt();
    await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;
    this.installAvailable.set(false);
  }

  dismiss(): void {
    this.installAvailable.set(false);
    this.iosInstallHint.set(false);
    try {
      this.doc.defaultView?.localStorage.setItem('acPwaDismissed', String(Date.now()));
    } catch {
      // Ignore storage errors.
    }
  }

  private isDismissed(): boolean {
    try {
      const ts = Number(this.doc.defaultView?.localStorage.getItem('acPwaDismissed') ?? 0);
      return ts > 0 && Date.now() - ts < 14 * 86400 * 1000;
    } catch {
      return false;
    }
  }
}
