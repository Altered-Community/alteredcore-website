import { DOCUMENT } from '@angular/common';
import { CUSTOM_ELEMENTS_SCHEMA, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AcButton } from '../buttons';
import { AcOverlayRef } from '../overlay';

const RENDERER_SRC = 'https://cdn.jsdelivr.net/gh/PolluxTroy0/Altered-Card-Renderer@main/altered-card-renderer-minified.js';
let rendererPromise: Promise<void> | null = null;

function ensureCardRendererLoaded(doc: Document): Promise<void> {
  if (typeof customElements !== 'undefined' && customElements.get('altered-card')) {
    return Promise.resolve();
  }
  if (!rendererPromise) {
    rendererPromise = new Promise<void>((resolve) => {
      const s = doc.createElement('script');
      s.src = RENDERER_SRC;
      s.crossOrigin = 'anonymous';
      s.onload = () => resolve();
      s.onerror = () => {
        rendererPromise = null;
        resolve();
      };
      doc.head.appendChild(s);
    });
  }
  return rendererPromise;
}

export interface RichCardLightboxData {
  ref: string;
  unique: boolean;
  lang: string;
  imgSrc: string;
  detailUrl: string;
}

@Component({
  selector: 'ac-rich-card-lightbox',
  imports: [AcButton],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  host: { class: 'ac-overlay-content' },
  templateUrl: './rich-card-lightbox.html',
  styleUrl: './rich-card-lightbox.scss',
})
export class RichCardLightboxOverlay {
  private readonly ref = inject<AcOverlayRef<void, RichCardLightboxData>>(AcOverlayRef);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  protected readonly data = this.ref.data;
  private readonly rendererLoaded = signal(false);
  protected readonly ready = computed(() => !this.data.unique || this.rendererLoaded());

  constructor() {
    if (this.data.unique) {
      void ensureCardRendererLoaded(this.doc).then(() => {
        this.rendererLoaded.set(true);
      });
    }
  }

  protected openDetail(): void {
    const url = this.data.detailUrl.trim();
    this.ref.close();
    if (url.startsWith('/') && !url.startsWith('//')) {
      void this.router.navigateByUrl(url);
    } else if (/^https?:\/\//i.test(url)) {
      this.doc.defaultView?.location.assign(url);
    }
  }
}
