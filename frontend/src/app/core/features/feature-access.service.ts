import { DOCUMENT } from '@angular/common';
import { Service, inject } from '@angular/core';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import {
  extractPageSlug,
  isBootstrapSlugHidden,
  type FeatureId,
  type FeaturePageSlug,
} from './feature-manifest';

export type ProxiedServiceName = 'decks' | 'collection' | 'ownership';

/**
 * Deep client-side Feature Access module.
 *
 * Single Angular authority combining feature activation, per-page visibility, manifest-backed
 * alias expansion, URL slug extraction, and required Upstream Service readiness.
 */
@Service()
export class FeatureAccess {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly doc = inject(DOCUMENT);

  /** Whether a registered feature module is currently active site-wide. */
  isActive(featureId: FeatureId): boolean {
    const disabled = this.bootstrap.flags().disabledFeatures ?? [];
    return !disabled.includes(featureId);
  }

  /** Whether a proxied Upstream Service is configured and enabled for the current visitor. */
  isServiceReady(service: ProxiedServiceName): boolean {
    return !!this.bootstrap.services()[service];
  }

  /** Whether a feature is active AND (when specified) its required Upstream Service is available. */
  canUse(featureId: FeatureId, requiredService?: ProxiedServiceName): boolean {
    if (!this.isActive(featureId)) return false;
    return requiredService ? this.isServiceReady(requiredService) : true;
  }

  /**
   * Whether a feature page slug is visible to the current visitor.
   * Deactivated features are hidden for everyone; per-page hidden slugs stay previewable by admins.
   */
  isPageVisible(slug: FeaturePageSlug | (string & {})): boolean {
    return !isBootstrapSlugHidden(this.bootstrap.payload(), slug);
  }

  /** Whether a same-site URL points to a visible (non-disabled, non-hidden) target. */
  isUrlVisible(url: string): boolean {
    const origin = this.doc?.defaultView?.location?.origin;
    const slug = extractPageSlug(url, this.bootstrap.baseUrl(), origin);
    return slug === null || this.isPageVisible(slug);
  }
}
