# Static assets from AlteredCore

Rarity gems (`gems/C.png`, `R.png`, `U.png`, `E.png`) and faction marks
(`faction/AX.png` …) are copied from
[Yutsa/alteredcore-website](https://github.com/Yutsa/alteredcore-website)
`features/cards/assets/` (also served live at
`https://alteredcore.org/features/cards/assets/…`).

They are vendored here so Re:Builder does not depend on hotlinking the PHP
app. Do not modify the website repo from this project.

Set marks (`set-logos/{SET}.svg`) are the small monochrome glyphs from
[alteredicons](https://github.com/Altered-Community/alteredcore-website/blob/preprod/assets/font/alteredicons.css),
the same `icon` each set carries in `features/cards/data/altered.json`
(`fa-ext-coreset`, `fa-tbf`, `fa-wfm`, `fa-sky`, `fa-sdu`, `fa-roc`, `fa-nej`,
`fa-ks-set-icon`). They are not the set art in
`features/cards/assets/set/small_bg`.

Set art (`set-bg/{SET}.webp`, 192 × 108) is the site's `features/cards/assets/set/small_bg`: the
background of the extension tiles, as on the site's card search. `faction/64/{CODE}.webp` are the faction marks
above scaled down to 64 px (~3 KB each, for the faction chips), so a chip does not download the 1024 px PNG.
