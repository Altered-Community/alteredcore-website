import { Component, input, model, output } from '@angular/core';
import type { CardPrint, ChangeCategory, ErrataMode } from '../../../../core/models';
import { checkboxChecked, inputValue } from '../../../../core/utils';
import { AcIcon } from '@ac/ui/icon';
import {
  EffectLinesEditor,
  type EditableEffectLine,
  type FragmentChangeEvent,
  type GoldChangeEvent,
  type GoldLineView,
  type MoveLineEvent,
  type ReminderChangeEvent,
} from '../../effect-lines-editor/effect-lines-editor';
import { CardForgeImpactBar } from '../card-forge-impact-bar/card-forge-impact-bar';
import { CardForgeSaveFooter } from '../card-forge-save-footer/card-forge-save-footer';
import type { VariantGroup } from '../card-forge.models';

@Component({
  selector: 'ac-card-forge-level2',
  imports: [AcIcon, CardForgeImpactBar, CardForgeSaveFooter, EffectLinesEditor],
  templateUrl: './card-forge-level2.html',
  styleUrl: './card-forge-level2.scss',
})
export class CardForgeLevel2 {
  protected readonly inputValue = inputValue;
  protected readonly checkboxChecked = checkboxChecked;

  readonly activePrint = input.required<CardPrint>();
  readonly activeRaritySegment = input.required<string>();
  readonly impactedPrints = input.required<readonly CardPrint[]>();
  readonly siblingGroups = input.required<readonly VariantGroup[]>();
  readonly siblingChecked = input.required<Record<string, boolean>>();
  readonly isHero = input(false);
  readonly isSpell = input(false);
  readonly canEdit = input(false);
  readonly canPublish = input(false);
  readonly canViewHistory = input(false);
  readonly historyHref = input('');
  readonly saving = input(false);
  readonly saveDisabled = input(false);

  readonly mainCost = model('');
  readonly recallCost = model('');
  readonly forest = model('');
  readonly mountain = model('');
  readonly ocean = model('');
  readonly reserve = model('');
  readonly permanent = model('');
  readonly lines = input.required<readonly EditableEffectLine[]>();
  readonly goldViews = input<ReadonlyMap<number, GoldLineView>>(new Map());
  readonly category = model<ChangeCategory>('correction');
  readonly errataMode = model<ErrataMode>('auto');
  readonly reason = model('');

  readonly openHistory = output<MouseEvent>();
  readonly addLine = output<'MAIN_EFFECT' | 'ECHO_EFFECT'>();
  readonly fragmentChange = output<FragmentChangeEvent>();
  readonly moveLine = output<MoveLineEvent>();
  readonly removeLine = output<number>();
  readonly addReminder = output<ReminderChangeEvent>();
  readonly removeReminder = output<ReminderChangeEvent>();
  readonly goldChange = output<GoldChangeEvent>();
  readonly toggleSibling = output<{ key: string; checked: boolean }>();
  readonly save = output<void>();

  protected groupHasPublicPrint(group: VariantGroup): boolean {
    return group.prints.some((p) => p.isPublic);
  }
}
