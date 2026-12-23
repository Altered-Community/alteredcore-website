import { UpperCasePipe } from '@angular/common';
import { Component, inject, input, model, output } from '@angular/core';
import {
  CARD_LOCALES,
  localizedValue,
  type CardLocale,
  type CardPrint,
  type ChangeCategory,
  type ErrataMode,
} from '../../../../core/models';
import { ReferentialStore } from '../../../../core/referential.store';
import { inputValue, selectValue } from '../../../../core/utils';
import { AcIcon } from '@ac/ui/icon';
import { CardForgeImpactBar } from '../card-forge-impact-bar/card-forge-impact-bar';
import { CardForgeSaveFooter } from '../card-forge-save-footer/card-forge-save-footer';

@Component({
  selector: 'ac-card-forge-level1',
  imports: [AcIcon, CardForgeImpactBar, CardForgeSaveFooter, UpperCasePipe],
  templateUrl: './card-forge-level1.html',
  styleUrl: './card-forge-level1.scss',
})
export class CardForgeLevel1 {
  protected readonly store = inject(ReferentialStore);
  protected readonly locales = CARD_LOCALES;
  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;

  readonly impactedPrints = input.required<readonly CardPrint[]>();
  readonly activePrintRef = input<string | null>(null);
  readonly canEdit = input(false);
  readonly canViewHistory = input(false);
  readonly historyHref = input('');
  readonly saving = input(false);
  readonly saveDisabled = input(false);

  readonly locale = model<CardLocale>('en_US');
  readonly names = input.required<Record<string, string>>();
  readonly flavors = input.required<Record<string, string>>();
  readonly cardType = model('CHARACTER');
  readonly subTypes = input.required<readonly string[]>();
  readonly category = model<ChangeCategory>('correction');
  readonly errataMode = model<ErrataMode>('auto');
  readonly reason = model('');

  readonly openHistory = output<MouseEvent>();
  readonly nameChange = output<{ loc: CardLocale; value: string }>();
  readonly flavorChange = output<{ loc: CardLocale; value: string }>();
  readonly toggleSubType = output<string>();
  readonly save = output<void>();

  protected refLabel(entry: { reference: string; name?: Record<string, string> }): string {
    return localizedValue(entry.name, this.store.uiLang()) || entry.reference;
  }

  protected onTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const count = this.locales.length;
    let nextIndex: number;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % count;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + count) % count;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = count - 1;
    else return;

    event.preventDefault();
    const nextLoc = this.locales[nextIndex];
    this.locale.set(nextLoc);
    const list = (event.currentTarget as HTMLElement | null)?.parentElement;
    list?.querySelector<HTMLButtonElement>(`#cr-l1-tab-${nextLoc}`)?.focus();
  }
}
