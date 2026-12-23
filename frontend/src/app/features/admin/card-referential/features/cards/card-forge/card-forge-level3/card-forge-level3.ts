import { Component, inject, input, model, output } from '@angular/core';
import type { ArtConfig, CardPrint } from '../../../../core/models';
import { ReferentialStore } from '../../../../core/referential.store';
import { checkboxChecked, inputValue, selectValue } from '../../../../core/utils';
import { AcIcon } from '@ac/ui/icon';
import { CardForgeImpactBar } from '../card-forge-impact-bar/card-forge-impact-bar';
import { CardForgeSaveFooter } from '../card-forge-save-footer/card-forge-save-footer';

@Component({
  selector: 'ac-card-forge-level3',
  imports: [AcIcon, CardForgeImpactBar, CardForgeSaveFooter],
  templateUrl: './card-forge-level3.html',
  styleUrl: './card-forge-level3.scss',
})
export class CardForgeLevel3 {
  protected readonly store = inject(ReferentialStore);
  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;
  protected readonly checkboxChecked = checkboxChecked;

  readonly activePrint = input.required<CardPrint>();
  readonly impactedPrints = input.required<readonly CardPrint[]>();
  readonly reprintCandidates = input.required<readonly CardPrint[]>();
  readonly artConfig = input.required<ArtConfig>();
  readonly selectedFile = input<File | null>(null);
  readonly canEdit = input(false);
  readonly canPublish = input(false);
  readonly canViewHistory = input(false);
  readonly historyHref = input('');
  readonly saving = input(false);
  readonly saveDisabled = input(false);

  readonly reprintOf = input('');
  readonly artistId = model('');
  readonly collectorNum = model('');
  readonly isPublic = model(false);
  readonly isOwnerless = model(false);
  readonly isErrated = model(false);
  readonly reason = model('');

  readonly openHistory = output<MouseEvent>();
  readonly reprintChange = output<string>();
  readonly fileSelected = output<Event>();
  readonly zoomChange = output<string>();
  readonly toggleFlipX = output<void>();
  readonly resetCrop = output<void>();
  readonly save = output<void>();
}
