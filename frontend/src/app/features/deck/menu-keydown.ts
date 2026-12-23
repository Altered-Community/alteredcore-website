import { _getFocusedElementPierceShadowDom } from '@angular/cdk/platform';

/** Moves keyboard focus across enabled `[role="menuitem"]` buttons inside a `[role="menu"]` container. */
export function handleMenuKeydown(event: KeyboardEvent): void {
  const { key } = event;
  if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
  const menu = event.currentTarget as HTMLElement | null;
  if (!menu) return;
  const items = Array.from(
    menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled):not([aria-disabled="true"])'),
  );
  if (!items.length) return;
  event.preventDefault();
  const index = items.indexOf(_getFocusedElementPierceShadowDom() as HTMLButtonElement);
  const next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? items.length - 1
        : key === 'ArrowDown'
          ? (index + 1) % items.length
          : index <= 0
            ? items.length - 1
            : index - 1;
  items[next].focus();
}
