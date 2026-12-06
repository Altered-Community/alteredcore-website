# Working on the interface with Claude

How to design a screen or adjust an existing UI pattern, and get it into the code, with the tools
the project uses: Claude Code, its design mode (`/design`) and the Anthropic *design* plugin.

## The tools

| Tool | What it is | Use it for |
|---|---|---|
| **Claude Code** in this repo | Reads and edits the code. Loads `CLAUDE.md` and `design-system/CLAUDE.md`, which import the `AGENTS.md` files next to them (the same rules other agents read). | Implementing screens and components, migrating pages. |
| **`/design`** in Claude Code | Built-in command: drafts a design as a design artifact (canvas, editable artboards) from a brief, with the repo in context. | Designing a screen: it sees the existing `ac-*` components and the feature/SPA code, and the same session can implement right after. |
| **Design plugin** (`design:design-handoff`, `design:design-system`, `design:design-critique`, `design:accessibility-review`, `design:ux-copy`) | Skills for Claude Code. | Handoff specs, design system audits, critiques, WCAG checks, UI copy. |

## Source of truth

**This folder is the source of truth**, because the code uses it. `/design` reads it from the repo
on every run, so there is no copy to keep in sync. A design that is not implemented here does not
exist for the code.

## Designing a new screen (most common case)

1. **Brief.** In Claude Code, at the repo root: `/design <the screen, who uses it, what it shows>`.
   Say which feature it belongs to. Add to the brief: « Load `design-system/tokens/tokens.css`,
   `design-system/css/base.css` and `design-system/css/components/*.css` as the artboard's
   stylesheets, use only `ac-*` classes and `var(--ac-*)` tokens, and list what the design system
   does not have yet. » The artboards then render with the real CSS instead of an imitation of it.
2. **Iterate** on the artboards (edit texts, move elements) until the screen is right. Check both
   themes and a phone width.
3. **Handoff.** Ask for a handoff (`design:design-handoff` skill): layout, components used,
   states, responsive behaviour. Any new or modified design-system token or component follows
   [AGENTS.md](AGENTS.md) first.
4. **Implement** in the same session: the page uses `ac-*` classes (PHP) or the Angular UI
   components (`frontend/src/app/ui/`). No new hex colour, no new pixel height.
5. **Check**: `/pages/design-system` for the components, the page itself in light, dark, and at
   375 px wide; `design:accessibility-review` on the result if the screen is new. Then compare the
   implemented screen with the artboard: a scenario in `tests/e2e/variants/` (next section) with
   one variant `''` gives the real screen at the artboard's widths; differences are fixed in the
   code, or the artboard was wrong and the decision is noted in the PR.

## Adjusting an existing pattern (variants in the real app)

For a change to something that already exists (spacing, order of the buttons, a mobile state, which
action is shown), compare variants on the real screens rather than on artboards: they render with the
real components, data and CSS.

1. **Scenario.** A module in `tests/e2e/variants/` (e.g. `tests/e2e/variants/<scenario>.mjs`): the scenes
   (URL + steps up to the state to show), the variants (CSS added to the page, `''` for the current
   state), the user and the viewports.
2. **Boards.** With the stack up (`README.md` § Full stack):
   `cd tests/e2e && node preview-variants.mjs variants/<scenario>.mjs` writes one image per scene and
   viewport, the variants side by side, in `tests/e2e/evidence/variants/<scenario>/`.
3. **Choose**, then write the rule where it belongs: the component CSS (`css/components/` or the
   SPA overlay styles), its doc (`docs/components/`), and the reference page. Keep the scenario:
   it shows why the rule is what it is, and re-running it checks the screens later.

## Adding or changing components and tokens

Design new states in `/design` (hover, focus, disabled, error, selected, dark theme, touch
density), then follow the mandatory update checklist and verification steps in
**[AGENTS.md](AGENTS.md)** (and contrast/role rules in **[docs/tokens.md](docs/tokens.md)**).

## Reviewing a pull request that touches the interface

- No hex colour or pixel height outside `tokens/` (`php tests/run.php` catches raw colours and off-scale font sizes across `design-system/`, `css/`, `features/`, and `frontend/`).
- New or changed components are documented in `docs/components/` and shown on `/pages/design-system`.
- Screenshots in light and dark, desktop and phone, in the PR description: the e2e evidence
  (`E2E_EVIDENCE_DIR`) composed and pushed by `node tests/e2e/pr-screenshots.mjs <pr>`.
