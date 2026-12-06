import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink, type Params } from '@angular/router';
import { FeatureAccess } from '../../core/features/feature-access.service';

/**
 * Feature-aware internal link seam.
 *
 * Renders a normal `<a [routerLink]>` when the target feature page is visible to the current
 * visitor, and degrades cleanly to a non-interactive wrapper (`<span>` or `<div>`) when hidden,
 * eliminating per-template `@if / @else` duplication across features.
 */
@Component({
  selector: 'ac-feature-link',
  imports: [NgTemplateOutlet, RouterLink],
  templateUrl: './feature-link.html',
  styleUrl: './feature-link.scss',
})
export class AcFeatureLink {
  private readonly features = inject(FeatureAccess, { optional: true });

  readonly path = input.required<string>();
  readonly queryParams = input<Params | null>(null);
  readonly linkClass = input('');
  /** Optional class used on the non-interactive fallback element when hidden; defaults to `linkClass`. */
  readonly fallbackClass = input<string | null>(null);
  readonly fallbackTag = input<'span' | 'div'>('span');
  readonly linkClick = output<void>();

  protected readonly visible = computed(() => this.features?.isUrlVisible(this.path()) ?? true);
  protected readonly inactiveClass = computed(() => this.fallbackClass() ?? this.linkClass());
}
