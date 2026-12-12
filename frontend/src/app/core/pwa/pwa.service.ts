import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject, signal } from '@angular/core';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

@Service()
export class PwaService {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly destroyRef = inject(DestroyRef);
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private initialized = false;

  readonly installAvailable = signal(false);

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

    const onBeforeInstall = (e: Event): void => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      if (!this.isDismissed()) {
        this.installAvailable.set(true);
      }
    };
    const onAppInstalled = (): void => {
      this.deferredPrompt = null;
      this.installAvailable.set(false);
    };

    win.addEventListener('beforeinstallprompt', onBeforeInstall);
    win.addEventListener('appinstalled', onAppInstalled);
    this.destroyRef.onDestroy(() => {
      win.removeEventListener('beforeinstallprompt', onBeforeInstall);
      win.removeEventListener('appinstalled', onAppInstalled);
    });
  }

  async promptInstall(): Promise<void> {
    const prompt = this.deferredPrompt;
    if (!prompt) return;
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      // Ignore rejected or expired browser install prompts.
    } finally {
      this.deferredPrompt = null;
      this.installAvailable.set(false);
    }
  }

  dismiss(): void {
    this.installAvailable.set(false);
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
