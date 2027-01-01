#!/usr/bin/env python3
"""Recomputes the Unique header settings used by ../calibrate-frames.mjs. See README.md.

    pip install numpy pillow
    python fit.py                     fit the settings and print them
    python fit.py --score <folder>    mean error of the frames of <folder> against the printed cards
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
W, H, HEADER = 744, 1039, 200
CARDS = {  # printed card -> faction of its frame
    'TBF-026-U-18000': 'MU', 'TBF-027-U-8522': 'BR', 'TBF-011-U-5775': 'AX',
    'TBF-021-U-17539': 'LY', 'TBF-041-U-3245': 'YZ', 'WFM-010-U-378': 'YZ',
    'WFM-010-U-7086': 'AX', 'WFM-079-U-1013': 'OR', 'WFM-024-U-2295': 'BR',
}
yy, xx = np.mgrid[0:HEADER, 0:W]


def adobe_to_srgb(rgb):
    lin = (rgb / 255) ** 2.19921875
    lin = np.stack([1.3983 * lin[..., 0] - 0.3983 * lin[..., 1], lin[..., 1],
                    -0.0429 * lin[..., 1] + 1.0429 * lin[..., 2]], -1).clip(0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055) * 255


def load(path, mode='RGB'):
    img = Image.open(path).convert(mode)
    return np.asarray(img if img.size == (W, H) else img.resize((W, H), Image.LANCZOS), float)


def align(card, art):
    """Shifts the artwork under the card, comparing only the illustration area (no frame there)."""
    zone = (slice(200, 480), slice(220, 700))
    def error(shift):
        return abs(card[zone] - np.roll(art, shift, (0, 1))[zone]).mean()
    dy = min(range(-10, 11), key=lambda y: error((y, 0)))
    best = min(((y, x) for y in (dy - 1, dy, dy + 1) for x in (-2, -1, 0, 1, 2)), key=error)
    return np.roll(art, best, (0, 1))


def grow(mask, n=3):
    for _ in range(n):
        padded = np.pad(mask, 1)
        mask = padded[1:-1, 1:-1] | padded[:-2, 1:-1] | padded[2:, 1:-1] | padded[1:-1, :-2] | padded[1:-1, 2:]
    return mask


class Sample:
    """One printed card with its artwork and the raw frame of its faction (rows 0-199)."""
    def __init__(self, card_id, faction):
        card, art = load(HERE / f'cards/{card_id}.png'), adobe_to_srgb(load(HERE / f'artworks/{card_id}.webp'))
        self.card, self.art, self.faction = card[:HEADER], align(card, art)[:HEADER], faction
        raw = load(HERE / f'raw/ALT_{faction}_U_FRAME_CHARACTER_T1.png', 'RGBA')[:HEADER]
        c = self.rgb = adobe_to_srgb(raw[..., :3])
        a = self.alpha = raw[..., 3] / 255
        hue = c[..., 1] / np.maximum(c[..., 0], 1)
        orb1, orb2 = np.hypot(xx - 75.5, yy - 80.5), np.hypot(xx - 128, yy - 119)
        translucent = (a > 0) & (a < 0.98)
        name = grow(self.card.min(2) > 150)
        text = grow((self.card.min(2) < self.art.min(2) - 25) | (self.card.max(2) < 105))
        self.zones = {
            'orb halo': translucent & (xx < 165) & (orb1 > 48) & (orb2 > 42),
            'gem halo': (a > 0) & (hue > 0.9) & (c[..., 2] < 150) & (xx >= 190) & (xx < 622) & (yy < 48),
            'subtype bar': translucent & (xx >= 187) & (xx < 622) & (yy >= 106) & (yy <= 143) & ~text,
            'banner gold': (a >= 0.99) & (xx > 175) & (xx < 615) & (yy > 60) & (yy < 102) & ~name,
        }
        self.px = {z: (self.art[m], self.card[m], a[m]) for z, m in self.zones.items()}
        self.bar = np.median(c[112:137, 330:461].reshape(-1, 3), 0)
        below = (yy > 147) & (yy < 170) & (xx > 220) & (xx < 560) & (a > 30 / 255)
        self.glow = np.median(c[below], 0).round()
        axis = self.glow - self.bar
        self.u = ((c - self.bar) @ axis / (axis @ axis)).clip(0, 1) * a  # share of glow
        self.v = a - self.u                                              # share of bar


def fit_gold(samples):
    zone = 'banner gold'
    x = np.concatenate([s.rgb[s.zones[zone]] for s in samples])
    y = np.concatenate([s.card[s.zones[zone]] for s in samples])
    return np.array([np.polyfit(x[:, c], y[:, c], 1) for c in range(3)])


def gold_error(s, gold):
    m = s.zones['banner gold']
    return abs((s.rgb[m] * gold[:, 0] + gold[:, 1]).clip(0, 255) - s.card[m]).mean()


def halo_alpha(a, p):
    return p[0] * a ** p[1] + (1 - p[0]) * a ** 8


GRID = [(s, e) for s in (0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1) for e in (0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2)]


def halo_error(s, zone, p, colour):
    art, card, a = s.px[zone]
    o = halo_alpha(a, p)[:, None]
    return abs(art * (1 - o) + colour * o - card).mean()


def fit_halo(samples, zone):
    """Opacity curve by grid search; for each curve the best single colour is a least-squares solution."""
    best = None
    for p in GRID:
        num = den = 0
        for s in samples:
            art, card, a = s.px[zone]
            o = halo_alpha(a, p)[:, None]
            num, den = num + (o * (card - art * (1 - o))).sum(0), den + (o * o).sum()
        colour = (num / den).clip(0, 255)
        e = np.mean([halo_error(s, zone, p, colour) for s in samples])
        if best is None or e < best[0]:
            best = e, p, colour
    return best[1:]


def fit_bar(samples, glow_colour, power):
    """card = art * (1 - g v^power - h u) + bar * tint * g v^power + glow_colour * h u, least squares."""
    A, B = np.zeros((5, 5)), np.zeros(5)
    for s in samples:
        m = s.zones['subtype bar']
        u, v = s.u[m], s.v[m].clip(0) ** power
        for c in range(3):
            X = np.zeros((len(u), 5))
            X[:, 0], X[:, 1], X[:, 2 + c] = -v * s.art[m][:, c], u * (glow_colour[c] - s.art[m][:, c]), v * s.bar[c]
            A, B = A + X.T @ X, B + X.T @ (s.card[m] - s.art[m])[:, c]
    return np.linalg.solve(A, B)


def bar_error(s, q, glow_colour, power):
    m = s.zones['subtype bar']
    u, v = s.u[m][:, None], s.v[m][:, None].clip(0) ** power
    return abs(s.art[m] * (1 - q[0] * v - q[1] * u) + s.bar * q[2:] * v + glow_colour * q[1] * u - s.card[m]).mean()


def held_out(samples, fit, error):
    """Error on each card with settings fitted on the eight others."""
    return np.mean([error(s, fit([o for o in samples if o is not s])) for s in samples])


def main():
    samples = [Sample(*item) for item in CARDS.items()]
    if len(sys.argv) == 3 and sys.argv[1] == '--score':
        folder = Path(sys.argv[2])
        frames = {f: load(next(folder.rglob(f'ALT_{f}_U_FRAME_CHARACTER_T1.png')), 'RGBA')[:HEADER] for f in set(CARDS.values())}
        for zone in samples[0].zones:
            e = []
            for s in samples:
                f, m = frames[s.faction], s.zones[zone]
                o = f[..., 3:] / 255
                e.append(abs(f[..., :3] * o + s.art * (1 - o) - s.card)[m].mean())
            print(f'{zone:12s} {np.mean(e):5.1f}')
        return
    print('raw glow colour', sorted({tuple(s.glow.astype(int).tolist()) for s in samples}))
    gold = fit_gold(samples)
    print('banner gold  [gain, offset] r, g, b', gold.round(4).tolist(), '| error held out %.1f' % held_out(samples, fit_gold, gold_error))
    halos = {}
    for zone in ('orb halo', 'gem halo'):
        fit = lambda some: fit_halo(some, zone)
        halos[zone] = p, colour = fit(samples)
        print(zone, '    opacity %.2f a^%.2f + %.2f a^8' % (p[0], p[1], 1 - p[0]), 'colour', colour.round().astype(int).tolist(),
              '| error held out %.1f' % held_out(samples, fit, lambda s, q: halo_error(s, zone, *q)))
    glow = halos['orb halo'][1].round()
    score = lambda power: held_out(samples, lambda some: fit_bar(some, glow, power), lambda s, q: bar_error(s, q, glow, power))
    power = min((0.8, 1, 1.2, 1.5), key=score)
    q = fit_bar(samples, glow, power)
    print('subtype bar  opacity %.3f v^%.1f, glow %.3f u, tint' % (q[0], power, q[1]), (q[2:] / q[0]).round(4).tolist(),
          '| error held out %.1f' % score(power))


if __name__ == '__main__':
    main()
