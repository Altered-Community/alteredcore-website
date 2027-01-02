import { Component, computed, input, model, signal } from '@angular/core';
import { AcButton, AcIconButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AC_ICONS, AcIcon, type AcIconName } from '../../../../ui/icon';

const ALL_ICON_NAMES = Object.keys(AC_ICONS).sort() as AcIconName[];

@Component({
  selector: 'app-admin-icon-picker',
  imports: [AcIcon, AcButton, AcIconButton, AcTextValue],
  templateUrl: './admin-icon-picker.html',
  styleUrl: './admin-icon-picker.scss',
})
export class AdminIconPicker {
  readonly value = model<string>('');
  readonly inputId = input<string>('');
  readonly placeholder = input<string>($localize`:@@admin.iconPicker.placeholder:ex. house, newspaper, fa-solid fa-star`);
  readonly disabled = input<boolean>(false);

  protected readonly open = signal(false);
  protected readonly search = signal('');

  protected readonly clearLabel = $localize`:@@admin.iconPicker.clear:Effacer l’icône`;
  protected readonly toggleLabel = $localize`:@@admin.iconPicker.browse:Choisir`;
  protected readonly searchPlaceholder = $localize`:@@admin.iconPicker.searchPlaceholder:Filtrer les icônes…`;

  protected readonly filteredIcons = computed<AcIconName[]>(() => {
    const q = this.search().trim().toLowerCase();
    if (!q) return ALL_ICON_NAMES;
    return ALL_ICON_NAMES.filter((name) => name.includes(q));
  });

  protected onInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    this.value.set(el.value);
  }

  protected onSearch(event: Event): void {
    const el = event.target as HTMLInputElement;
    this.search.set(el.value);
  }

  protected toggle(): void {
    if (this.disabled()) return;
    this.open.update((v) => !v);
  }

  protected pick(name: AcIconName): void {
    this.value.set(name);
    this.open.set(false);
  }

  protected clear(): void {
    if (this.disabled()) return;
    this.value.set('');
  }
}
