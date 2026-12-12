import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, of } from 'rxjs';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../core/features/feature-access.service';
import { hasControlOrBackslash, isSafeRelativePath } from '../../core/http/safe-url';
import type { Card } from '../metier/card-models';
import { AcButton, AcIconButton } from '../buttons';
import { AcCardTile } from '../metier';
import { AcOverlayRef, AcOverlayService } from '../overlay';
import { RICH_CARD_LOADER } from './rich-card-loader';
import { resolveRichLinkRoute } from './rich-links';

const ALLOWED_EXTERNAL_DETAIL_HOSTS: ReadonlySet<string> = new Set(['altered.gg', 'www.altered.gg']);

export interface RichCardLightboxData {
  ref: string;
  unique: boolean;
  lang: string;
  imgSrc: string;
  imgAlt?: string;
  detailUrl: string;
}

@Component({
  selector: 'ac-rich-card-lightbox',
  imports: [AcButton, AcIconButton, AcCardTile],
  host: { class: 'ac-overlay-content' },
  templateUrl: './rich-card-lightbox.html',
  styleUrl: './rich-card-lightbox.scss',
})
export class RichCardLightboxOverlay {
  private readonly ref = inject<AcOverlayRef<void, RichCardLightboxData>>(AcOverlayRef);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly loadCard = inject(RICH_CARD_LOADER, { optional: true });
  private readonly features = inject(FeatureAccess, { optional: true });
  private readonly overlay = inject(AcOverlayService, { optional: true });
  private readonly bootstrap = inject(SiteBootstrapService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  protected readonly data = this.ref.data;
  protected readonly imgAlt = this.data.imgAlt?.trim() || this.data.ref;
  protected readonly showDetail = computed(
    () => !!this.data.detailUrl && (this.features?.isUrlVisible(this.data.detailUrl) ?? true),
  );
  protected readonly uniqueCard = signal<Card | null>(null);

  constructor() {
    if (this.data.unique && this.data.ref) {
      if (this.loadCard) {
        this.loadCard(this.data.ref, this.data.lang)
          .pipe(
            catchError(() => of<Card>({ reference: this.data.ref, name: this.data.ref })),
            takeUntilDestroyed(this.destroyRef),
          )
          .subscribe((card) => this.uniqueCard.set(card));
      } else {
        this.uniqueCard.set({ reference: this.data.ref, name: this.data.ref });
      }
    }
  }

  protected close(): void {
    this.ref.dismiss();
  }

  protected openDetail(): void {
    const url = this.data.detailUrl.trim();
    if (!url || hasControlOrBackslash(url) || url.startsWith('//')) {
      this.ref.close();
      return;
    }
    const spaPath = resolveRichLinkRoute(url, this.bootstrap?.baseUrl() ?? '', this.bootstrap?.codePageSlugs());
    if (spaPath) {
      this.overlay?.yieldHistoryToNavigation();
      this.ref.close();
      void this.router.navigateByUrl(spaPath, { replaceUrl: true });
      return;
    }
    const win = this.doc.defaultView;
    if (isSafeRelativePath(url)) {
      this.overlay?.yieldHistoryToNavigation();
      this.ref.close();
      win?.location.assign(url);
      return;
    }
    try {
      const parsed = new URL(url, this.doc.baseURI);
      const origin = win?.location?.origin ?? '';
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        origin !== '' &&
        origin !== 'null' &&
        parsed.origin === origin
      ) {
        this.overlay?.yieldHistoryToNavigation();
        this.ref.close();
        win?.location.assign(parsed.href);
        return;
      }
      if (
        parsed.protocol === 'https:' &&
        !parsed.port &&
        !parsed.username &&
        !parsed.password &&
        ALLOWED_EXTERNAL_DETAIL_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        this.ref.close();
        win?.open(parsed.href, '_blank', 'noopener,noreferrer');
        return;
      }
    } catch {
      // Ignore malformed URLs.
    }
    this.ref.close();
  }
}
