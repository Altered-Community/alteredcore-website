import { Component, inject } from '@angular/core';
import { biomeIconSrc } from '../../../core/assets';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-rules-en',
  imports: [AcIcon],
  templateUrl: './rules-en.content.html',
  styleUrls: [
    '../styles/rules-article.scss',
    '../styles/rules-board.scss',
    '../styles/rules-turns.scss',
  ],
})
export class RulesEnContent {
  private readonly bootstrap = inject(SiteBootstrapService);

  protected cdn(path: string): string {
    return `${this.bootstrap.cdnUrl()}${path}`;
  }

  protected asset(file: string): string {
    return this.bootstrap.siteUrl(`/assets/rules/${file}`);
  }

  protected biome(code: 'F' | 'M' | 'O'): string {
    return biomeIconSrc(code);
  }
}
