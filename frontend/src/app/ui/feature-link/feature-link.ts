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
  readonly fallbackTag = input<'span' | 'div'>('span');
  readonly linkClick = output<void>();

  protected readonly visible = computed(() => this.features?.isUrlVisible(this.path()) ?? true);
}
