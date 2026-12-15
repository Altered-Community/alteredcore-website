# Components

One page per component family. Each page matches one file of `css/components/` (or
`css/base.css` for the text styles); the class names listed are the only ones that exist.

| Page | CSS | Contents |
|---|---|---|
| [layout.md](layout.md) | `layout.css`, `base.css` | Page column, page header, section title, stack, row, grid, divider, text styles, prose, `ac-sr-only`, SPA root |
| [icon.md](icon.md) | `icon.css` | Lucide icons, brand logos, sizes, spin; `ac_icon()`, `acIcon()`, legacy Font Awesome markup, Altered glyphs |
| [button.md](button.md) | `button.css` | Button (primary, secondary, danger, ghost, add), icon button |
| [field.md](field.md) | `field.css` | Field wrapper, label, hint, error, input, textarea, input with icon, select, checkbox / radio, radio card, file input, switch |
| [listbox.md](listbox.md) | `listbox.css`, `js/ac.js` | Select drawn by the design system: search, groups, colour dots |
| [segmented.md](segmented.md) | `segmented.css` | Segmented control |
| [key.md](key.md) | `key.css` | Keys: toggle buttons raised when off, pressed down when on (alt-art cards) |
| [chips.md](chips.md) | `chips.css` | Chip, badge, tag, count, avatar |
| [card.md](card.md) | `card.css` | Card, list, empty state, collapsible |
| [drawer.md](drawer.md) | `drawer.css` | Drawer handle and tab: hide and show a side panel |
| [navigation.md](navigation.md) | `navigation.css` | Tabs, breadcrumb, pagination, menu, contents (`ac-toc`) |
| [feedback.md](feedback.md) | `feedback.css` | Notice, toast, scrim, dialog, spinner, blocking loader, progress bar, table |
| [tooltip.md](tooltip.md) | `tooltip.css` | Tooltip, masked value (e-mail address shown partly hidden); `ac_masked_email()` |
| [bootstrap-bridge.md](bootstrap-bridge.md) | `bridges/bootstrap.css` | Which Bootstrap classes are restyled, and when to use them |

Tokens (colours, type scale, spacing, radii, shadows, density, layout, z-index):
[../tokens.md](../tokens.md).

## Conventions used on every page

- **Class names**: `ac-<component>`, `ac-<component>__<part>`, `ac-<component>--<variant>`.
- **States** use ARIA attributes or native pseudo-classes when one exists (`aria-pressed`,
  `aria-current`, `aria-selected`, `aria-invalid`, `:disabled`). A few components also accept a
  class (`.is-active`, `.is-on`) for markup that cannot carry the attribute; prefer the attribute.
- **Density**: heights come from `--ac-control-sm | md | lg`, which grow in the touch density
  (`<html data-density="touch">`). A component never tests `data-density` or `data-theme`.
- **Themes**: every colour is a token with a light and a dark value, so the markup is the same in
  both themes.
- **Examples** are PHP (`h()` escapes, `t()` translates, `ac_icon()` draws an icon). The same
  markup and `ac-*` classes apply directly in the unified Angular SPA (`frontend/`), since `spa-entry.php` loads the component CSS at document level.

## Frameworks

- **Angular SPA (`frontend/`, `frontend/src/app/ui/`)**: shared UI primitives set the `ac-*`
  classes (`<button acButton>`, `<ac-segmented>`, `<ac-icon>`…). Each page lists the matching
  component.
  Some `frontend/src/app/ui/` components have no design-system class, on purpose: they belong to
  tool shells or card search (`ac-combobox` — PHP pages have the [listbox](listbox.md) —,
  `ac-back-button`, `ac-filter-bar`, `ac-icon-toggle-group`, `ac-stepper` on card tiles, and the
  game components in `ui/metier/`). They are built from `--ac-*` tokens; one that server-rendered
  pages also need moves here first.
- **PHP pages (`/admin/*` and legacy code pages)**: write the `ac-*` classes directly, icons with `ac_icon()`.
- **Site scripts** building HTML: the same classes, icons with `acIcon(name)`.
