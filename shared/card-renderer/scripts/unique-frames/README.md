# Unique frames: how the header settings were found

`../calibrate-frames.mjs` recolours the header (rows 0-199) of the 24 Unique frames. Its settings are not
picked by eye: `fit.py` computes them by reducing the difference with nine official cards.

## The problem

In the raw Equinox frames, the glow around the orbs and the gem is yellow and the subtype bar is cream.
On the official cards the glow is white and the bar is silver, fading out towards the flag. A plain PNG
layered over the artwork cannot reproduce that, so colours and opacities have to be corrected.

## What is in this folder

| Path | Content |
|---|---|
| `raw/` | The 24 raw Equinox frames (Adobe RGB, no colour profile) |
| `cards/` | Nine official card images, the target. At least one per faction |
| `artworks/` | The artwork of each of these cards, without frame |
| `fit.py` | Computes the settings from the three folders above, and nothing else |

The cards come from set 2 (`TBF`) and set 3 (`WFM`). Set 1 cards are left out on purpose: their glow is
warmer and their bar is different. Set 5 cards look like sets 2 and 3.

The raw frames are unmodified copies of the `Frames/` files published by Equinox in
[AlteredEquinox/cardbuilder-assets](https://github.com/AlteredEquinox/cardbuilder-assets/tree/2a20122040619afd170b844aedc3fd39003dc07a/Frames)
(commit `2a201220`).

Cards, artworks and frames are © Equinox and their artists.

## Method

1. Convert frames and artworks from Adobe RGB to sRGB.
2. Align each artwork with its card, using only the illustration area, where there is no frame.
3. The artwork, the raw frame and the final card are now known for every pixel. Look for the settings
   that bring "artwork + corrected frame" closest to the card, in four zones:

| Zone | What is fitted |
|---|---|
| Banner gold | A gain and an offset per channel |
| Orb halo | One colour and an opacity curve `s * a^p + (1 - s) * a^8`, `a` being the raw opacity |
| Gem halo | Same |
| Subtype bar | Opacity of the bar, opacity of the glow over it, tint of the bar |

Card name and subtype text are masked out. Each fit is also repeated nine times, leaving one card out and
measuring the error on that card, to check that the settings hold on a card they have not seen.

No outline is redrawn: each output pixel only depends on the same raw pixel and its position.

The limits between zones (coordinates, and the green/red ratio that tells the yellow halo from the gold)
are not fitted. They were read on the raw frames.

## Results

Mean difference with the nine cards, out of 255 (lower is better):

| Zone | Previous frames | New frames | Fit, on a card left out |
|---|---|---|---|
| Orb halo | 20.4 | 6.8 | 7.3 |
| Gem halo | 16.5 | 10.2 | 10.9 |
| Subtype bar | 22.8 | 8.2 | 8.4 |
| Banner gold | 9.7 | 2.0 | 2.1 |

Remaining differences, visible when zoomed in: slight steps along the banner edges, and a gem a little
more yellow than on the cards. Sets 4 and later than 5 were not checked.

## Reproduce

From the repository root, in a POSIX shell:

```sh
pip install numpy pillow
cd shared/card-renderer/scripts/unique-frames

# 1. Compute the settings (they are the UNIQUE_* constants and opacity curves of calibrate-frames.mjs)
python fit.py

# 2. Rebuild the 24 frames from the raw ones
for f in raw/*.png; do
  name=$(basename "$f")
  cp "$f" "../../../../assets/card-renderer/frames/OFFICIAL/${name:4:2}/$name"
done
node ../calibrate-frames.mjs

# 3. Measure the difference with the cards
python fit.py --score ../../../../assets/card-renderer/frames/OFFICIAL
```
