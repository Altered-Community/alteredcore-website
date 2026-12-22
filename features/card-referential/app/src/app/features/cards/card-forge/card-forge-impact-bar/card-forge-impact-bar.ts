import { Component, inject, input } from '@angular/core';
import { AdminNavService } from '../../../../core/admin-nav.service';
import { printShortLabel, type CardPrint } from '../../../../core/models';
import { AcIcon } from '../../../../ui/icon/icon';

@Component({
  selector: 'ac-card-forge-impact-bar',
  imports: [AcIcon],
  templateUrl: './card-forge-impact-bar.html',
  styleUrl: './card-forge-impact-bar.scss',
})
export class CardForgeImpactBar {
  private readonly nav = inject(AdminNavService);

  readonly prints = input.required<readonly CardPrint[]>();
  readonly activePrintRef = input<string | null>(null);
  readonly reprintSourceRef = input<string | null>(null);

  protected shortLabel(p: CardPrint): string {
    return printShortLabel(p);
  }

  protected adminPrintUrl(p: CardPrint): string {
    return this.nav.phpSectionUrl('cardref-cards', { family: p.cardFamilyId, print: p.reference });
  }
}
