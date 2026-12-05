import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, of } from 'rxjs';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../core/features/feature-access.service';
import { CardCatalogService } from '../../features/shared/domain/card-catalog.service';
import type { Card } from '../../features/shared/domain/models';
import { AcButton } from '../buttons';
import { AcCardTile } from '../metier';
import { AcOverlayRef, AcOverlayService } from '../overlay';
import { resolveRichLinkRoute } from './rich-links';

export interface RichCardLightboxData {
  ref: string;
  unique: boolean;
  lang: string;
  imgSrc: string;
  detailUrl: string;
}

@Component({
  selector: 'ac-rich-card-lightbox',
  imports: [AcButton, AcCardTile],
  host: { class: 'ac-overlay-content' },
  templateUrl: './rich-card-lightbox.html',
  styleUrl: './rich-card-lightbox.scss',
})
export class RichCardLightboxOverlay {
  private readonly ref = inject<AcOverlayRef<void, RichCardLightboxData>>(AcOverlayRef);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly catalog = inject(CardCatalogService);
  private readonly features = inject(FeatureAccess, { optional: true });
  private readonly overlay = inject(AcOverlayService, { optional: true });
  private readonly bootstrap = inject(SiteBootstrapService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  protected readonly data = this.ref.data;
  protected readonly showDetail = computed(
    () => !!this.data.detailUrl && (this.features?.isUrlVisible(this.data.detailUrl) ?? true),
  );
  protected readonly uniqueCard = signal<Card | null>(null);

  constructor() {
    if (this.data.unique && this.data.ref) {
      this.catalog
        .byReference(this.data.ref, this.data.lang)
        .pipe(
          catchError(() => of<Card>({ reference: this.data.ref, name: this.data.ref })),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((card) => this.uniqueCard.set(card));
    }
  }

  protected openDetail(): void {
    const url = this.data.detailUrl.trim();
    const spaPath = resolveRichLinkRoute(url, this.bootstrap?.baseUrl() ?? '', this.bootstrap?.codePageSlugs());
    if (spaPath) {
      this.overlay?.yieldHistoryToNavigation();
      this.ref.close();
      void this.router.navigateByUrl(spaPath, { replaceUrl: true });
    } else if (url.startsWith('/') && !url.startsWith('//')) {
      this.overlay?.yieldHistoryToNavigation();
      this.ref.close();
      void this.router.navigateByUrl(url, { replaceUrl: true });
    } else if (/^https?:\/\//i.test(url)) {
      this.overlay?.yieldHistoryToNavigation();
      this.ref.close();
      this.doc.defaultView?.location.assign(url);
    } else {
      this.ref.close();
    }
  }
}
