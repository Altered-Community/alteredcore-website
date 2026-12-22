/** Labels shared across alt-art pickers, zoom strip, and preferences page. */
export const printLabel = (n: number) => $localize`:@@altArt.tile:Illustration ${n}:n:`;
export const saveFailed = () => $localize`:@@altArt.saveError:Impossible d’enregistrer votre choix.`;
export const notEnoughCopies = () => $localize`:@@altArt.notEnoughCopies:Vous n’avez pas assez d’exemplaires de cet art alternatif.`;

/** Localized owned-quantity caption reusing existing `editor.altArtPicker.*` translation IDs. */
export function altArtOwnedLabel(qty: number | null, unlimitedText: string): string {
  if (qty === null) return unlimitedText;
  if (qty === 0) return $localize`:@@editor.altArtPicker.notOwned:Non possédée`;
  if (qty === 1) return $localize`:@@editor.altArtPicker.ownedOne:1 possédée`;
  return $localize`:@@editor.altArtPicker.ownedMany:${qty}:n: possédées`;
}
