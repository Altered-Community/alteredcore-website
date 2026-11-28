import { BREAKPOINTS } from '../../../../design-system/tokens/breakpoints';

export { BREAKPOINTS };

export type WindowSize = 'compact' | 'medium' | 'expanded';

export function minWidthQuery(px: number): string {
  return `(min-width: ${px}px)`;
}

export function belowQuery(px: number): string {
  return `(max-width: ${px - 1}px)`;
}

export function windowSizeFor(width: number): WindowSize {
  if (width >= BREAKPOINTS.expanded) return 'expanded';
  if (width >= BREAKPOINTS.medium) return 'medium';
  return 'compact';
}
