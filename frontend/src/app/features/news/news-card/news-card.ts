import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import type { SiteNewsItem } from '../../../core/site-api/site-api.service';
import { toSafeYoutubeUrl } from '../../../core/youtube';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-news-card',
  imports: [NgTemplateOutlet, RouterLink, AcIcon],
  templateUrl: './news-card.html',
  styleUrl: './news-card.scss',
})
export class NewsCardComponent {
  private readonly sanitizer = inject(DomSanitizer);

  readonly item = input.required<SiteNewsItem>();
  readonly headingLevel = input<2 | 3>(3);
  readonly categoryMode = input<'link' | 'button'>('link');
  readonly categorySelect = output<number>();

  protected readonly safeYoutube = computed(() => toSafeYoutubeUrl(this.sanitizer, this.item().youtubeEmbedUrl));
  protected readonly routeQuery = computed(() => {
    const it = this.item();
    return it.slug ? { slug: it.slug } : { id: it.id };
  });
}
