"""Draws the one-off artwork: the painted sky, the quilt, the rug, the motto, book spines and papers.

Run:  uv run --with numpy --with scipy --with pillow art/pictures.py [name ...]
"""
import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).parent))
from noise import blur, fractal, grid, mix, norm, normal_from_height, smooth  # noqa: E402
from textures import OUT, rgb  # noqa: E402

FONTS = "/System/Library/Fonts/Supplemental/"


#: The keeper's hand, the same one that writes in the logbook on the page.
HAND = Path(__file__).parents[1] / "node_modules/@fontsource/la-belle-aurore/files/la-belle-aurore-latin-400-normal.woff"


def font(name, size, index=0):
    return ImageFont.truetype(FONTS + name, size, index=index)


def write(img, xy, text, size, fill, weight=1):
    """One line in the keeper's hand, starting at xy and centred on its height. Drawn large first, so that the pen can be fine."""
    k = 3
    f = ImageFont.truetype(str(HAND), size * k)
    pad = size * k
    mask = Image.new("L", (int(f.getlength(text)) + 2 * pad, 3 * pad), 0)
    ImageDraw.Draw(mask).text((pad, 1.5 * pad), text, font=f, fill=255, stroke_width=weight, stroke_fill=255, anchor="lm")
    mask = mask.resize((mask.width // k, mask.height // k), Image.LANCZOS)
    img.paste(Image.new("RGB", mask.size, fill), (int(xy[0] - size), int(xy[1] - 1.5 * size)), mask)


def store(name, img, quality=92):
    if isinstance(img, np.ndarray):
        img = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
    img.convert("RGB").save(OUT / f"{name}.jpg", quality=quality, subsampling=0, optimize=True)
    print(name, img.size)


def pack(name, height, rough, bump, quality=90):
    n = normal_from_height(height, bump)
    store(name, np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.clip(rough, 0, 1)], -1), quality)


def array(img):
    return np.asarray(img.convert("RGB"), dtype=np.float32) / 255


def spaced(draw, xy, text, fnt, fill, tracking=0.0, anchor="lm"):
    """Text with letter spacing. Returns its width."""
    widths = [draw.textlength(c, font=fnt) + tracking for c in text]
    total = sum(widths) - tracking
    x = xy[0] - (total / 2 if anchor[0] == "m" else 0)
    for c, w in zip(text, widths):
        draw.text((x, xy[1]), c, font=fnt, fill=fill, anchor="l" + anchor[1])
        x += w
    return total


# ---------------------------------------------------------------- the painted sky

#: right ascension in hours, declination in degrees, magnitude; then the lines between them
SKY = {
    "Ursa Major": ([(11.06, 61.75, 1.8), (11.03, 56.38, 2.4), (11.90, 53.69, 2.4), (12.26, 57.03, 3.3), (12.90, 55.96, 1.8), (13.40, 54.93, 2.2), (13.79, 49.31, 1.9)], [(0, 1), (1, 2), (2, 3), (3, 0), (3, 4), (4, 5), (5, 6)]),
    "Ursa Minor": ([(2.53, 89.26, 1.6), (17.54, 86.59, 4.4), (16.77, 82.04, 4.2), (15.73, 77.79, 4.3), (14.85, 74.16, 2.1), (15.35, 71.83, 3.0), (16.29, 75.76, 4.9)], [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (6, 3)]),
    "Cassiopeia": ([(0.15, 59.15, 2.3), (0.675, 56.54, 2.2), (0.945, 60.72, 2.4), (1.43, 60.24, 2.7), (1.906, 63.67, 3.4)], [(0, 1), (1, 2), (2, 3), (3, 4)]),
    "Cepheus": ([(21.31, 62.59, 2.5), (21.48, 70.56, 3.2), (23.66, 77.63, 3.2), (22.83, 66.2, 3.5), (22.18, 58.2, 3.4)], [(0, 1), (1, 2), (2, 3), (3, 4), (4, 0), (1, 3)]),
    "Cygnus": ([(20.69, 45.28, 1.25), (20.37, 40.26, 2.2), (20.77, 33.97, 2.5), (19.75, 45.13, 2.9), (19.51, 27.96, 3.1)], [(0, 1), (1, 4), (2, 1), (1, 3)]),
    "Lyra": ([(18.62, 38.78, 0.0), (18.75, 37.6, 4.4), (18.83, 33.36, 3.5), (18.98, 32.69, 3.3), (18.9, 36.9, 4.3)], [(0, 1), (1, 2), (2, 3), (3, 4), (4, 1)]),
    "Aquila": ([(19.85, 8.87, 0.8), (19.77, 10.61, 2.7), (19.92, 6.41, 3.7), (19.09, 13.86, 3.0), (19.42, 3.11, 3.4), (19.10, -4.88, 3.4), (20.19, -0.82, 3.2)], [(1, 0), (0, 2), (1, 3), (3, 4), (4, 5), (4, 0), (2, 6)]),
    "Bootes": ([(14.26, 19.18, -0.05), (14.75, 27.07, 2.4), (15.26, 33.31, 3.5), (15.03, 40.39, 3.5), (14.53, 38.31, 3.0), (14.53, 30.37, 3.6), (13.91, 18.4, 2.7)], [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0), (0, 6)]),
    "Corona": ([(15.55, 31.36, 4.1), (15.46, 29.11, 3.7), (15.58, 26.71, 2.2), (15.71, 26.3, 3.8), (15.83, 26.07, 4.6), (15.96, 26.88, 4.1), (16.02, 29.85, 5.0)], [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6)]),
    "Hercules": ([(16.71, 38.92, 3.5), (16.69, 31.6, 2.8), (17.0, 30.93, 3.9), (17.25, 36.81, 3.2), (16.5, 21.49, 2.8), (17.25, 24.84, 3.1), (17.24, 14.39, 3.0)], [(0, 1), (1, 2), (2, 3), (3, 0), (1, 4), (2, 5), (4, 6)]),
    "Pegasus": ([(23.08, 15.21, 2.5), (23.06, 28.08, 2.4), (0.14, 29.09, 2.1), (0.22, 15.18, 2.8), (22.69, 10.83, 3.4), (22.17, 6.2, 3.5), (21.74, 9.88, 2.4), (22.72, 30.22, 2.9)], [(0, 1), (1, 2), (2, 3), (3, 0), (0, 4), (4, 5), (5, 6), (1, 7)]),
    "Andromeda": ([(0.14, 29.09, 2.1), (0.655, 30.86, 3.3), (1.16, 35.62, 2.1), (2.065, 42.33, 2.1), (0.95, 38.5, 3.9)], [(0, 1), (1, 2), (2, 3), (2, 4)]),
    "Perseus": ([(3.41, 49.86, 1.8), (3.14, 40.96, 2.1), (3.08, 53.51, 2.9), (3.72, 47.79, 3.0), (3.96, 40.01, 2.9), (3.9, 31.88, 2.9)], [(2, 0), (0, 3), (3, 4), (4, 5), (0, 1)]),
    "Auriga": ([(5.28, 46.0, 0.1), (5.99, 44.95, 1.9), (5.995, 37.21, 2.6), (5.44, 28.61, 1.7), (4.95, 33.17, 2.7), (5.03, 43.82, 3.0)], [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0)]),
    "Taurus": ([(4.6, 16.51, 0.85), (5.63, 21.14, 3.0), (4.48, 19.18, 3.5), (4.33, 15.63, 3.6), (4.01, 12.49, 3.5), (5.44, 28.61, 1.7), (3.79, 24.1, 2.4), (3.82, 24.6, 4.0), (3.75, 24.5, 4.0), (3.77, 23.6, 4.2)], [(0, 1), (0, 3), (3, 2), (2, 5), (3, 4)]),
    "Orion": ([(5.92, 7.41, 0.5), (5.24, -8.2, 0.1), (5.42, 6.35, 1.6), (5.8, -9.67, 2.1), (5.68, -1.94, 1.8), (5.6, -1.2, 1.7), (5.53, -0.3, 2.2), (5.585, 9.93, 3.4)], [(0, 4), (4, 3), (3, 1), (1, 6), (6, 2), (2, 0), (4, 5), (5, 6), (0, 7), (7, 2)]),
    "Gemini": ([(7.58, 31.89, 1.6), (7.76, 28.03, 1.1), (6.63, 16.4, 1.9), (6.73, 25.13, 3.0), (6.38, 22.51, 2.9), (7.34, 21.98, 3.5), (7.07, 20.57, 3.9), (6.75, 12.9, 3.4)], [(0, 1), (0, 3), (3, 4), (1, 5), (5, 6), (6, 2), (5, 7)]),
    "Canis Major": ([(6.75, -16.72, -1.46), (6.98, -28.97, 1.5), (7.14, -26.39, 1.8), (6.38, -17.96, 2.0), (7.4, -29.3, 2.4)], [(0, 3), (0, 2), (2, 1), (2, 4)]),
    "Canis Minor": ([(7.66, 5.22, 0.4), (7.45, 8.29, 2.9)], [(0, 1)]),
    "Leo": ([(10.14, 11.97, 1.4), (10.12, 16.76, 3.5), (10.33, 19.84, 2.0), (10.28, 23.42, 3.4), (9.88, 26.01, 3.9), (9.76, 23.77, 3.0), (11.24, 20.52, 2.6), (11.82, 14.57, 2.1), (11.24, 15.43, 3.3)], [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (2, 6), (6, 7), (7, 8), (8, 0), (8, 6)]),
    "Virgo": ([(13.42, -11.16, 1.0), (12.69, -1.45, 2.7), (13.04, 10.96, 2.8), (12.93, 3.4, 3.4), (13.58, -0.6, 3.4), (11.84, 1.76, 3.6)], [(0, 1), (1, 3), (3, 2), (3, 4), (1, 5)]),
    "Draco": ([(17.94, 51.49, 2.2), (17.51, 52.3, 2.8), (17.54, 55.17, 4.9), (17.89, 56.87, 3.7), (19.21, 67.66, 3.1), (19.8, 70.27, 3.8), (18.35, 72.73, 3.6), (17.15, 65.71, 3.2), (16.4, 61.51, 2.7), (16.03, 58.57, 4.0), (15.42, 58.97, 3.3), (14.07, 64.38, 3.7), (12.56, 69.79, 3.9), (11.52, 69.33, 3.8)], [(0, 1), (1, 2), (2, 3), (3, 0), (3, 4), (4, 5), (5, 6), (6, 7), (7, 8), (8, 9), (9, 10), (10, 11), (11, 12), (12, 13)]),
    "Aries": ([(2.12, 23.46, 2.0), (1.91, 20.81, 2.6), (1.89, 19.29, 3.9), (2.83, 27.26, 3.6)], [(3, 0), (0, 1), (1, 2)]),
    "Cetus": ([(3.04, 4.09, 2.5), (2.72, 3.24, 3.5), (2.66, 0.33, 4.1), (2.32, -2.98, 3.0), (1.86, -10.33, 3.7), (1.4, -8.18, 3.6), (1.14, -10.18, 3.4), (0.32, -8.82, 3.6), (0.73, -17.99, 2.0), (1.73, -15.94, 3.5), (2.5, 5.6, 4.3), (2.47, 8.46, 4.3), (2.74, 10.11, 4.3)], [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (6, 7), (7, 8), (8, 9), (9, 4), (1, 10), (10, 11), (11, 12), (12, 0)]),
}


def sky(n=2048):
    """The northern sky as he remembered it, in gold leaf. Only the Whale has been given a body."""
    s = 2
    N = n * s
    edge = 122.0  # degrees from the pole at the rim

    def at(ra, dec):
        rho = (90 - dec) / edge * N / 2
        a = -rad(ra * 15) + rad(38)
        return N / 2 + rho * math.cos(a), N / 2 + rho * math.sin(a)

    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    dx, dy = (x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1
    rho = np.sqrt(dx**2 + dy**2)
    dec = np.radians(90 - rho * edge)
    ra = -(np.arctan2(dy, dx) - rad(38))
    b = np.degrees(np.arcsin(np.clip(np.sin(dec) * math.sin(rad(27.13)) + np.cos(dec) * math.cos(rad(27.13)) * np.cos(ra - rad(192.86)), -1, 1)))
    cloud = fractal(n, 201, 1.9, 2, 200)
    lane = fractal(n, 202, 2.0, 3, 90)
    brush = fractal(n, 203, 1.0, 10, 400, stretch=(1, 5))
    milky = np.exp(-((b / (7 + 6 * cloud)) ** 2)) * smooth(0.18, 0.75, cloud) * (0.4 + 0.6 * smooth(0.35, 0.6, lane))
    c = mix(rgb("#0a1730"), rgb("#122a4c"), 0.65 * cloud + 0.35 * brush)
    c = mix(c, rgb("#081022"), smooth(0.55, 1.0, rho) * 0.6)
    c = mix(c, rgb("#5f7f9c"), 0.52 * milky)
    speck = np.random.default_rng(204).random((n, n))
    c = mix(c, rgb("#c3cfd6"), blur((speck < 0.004 * (0.25 + 5 * milky)).astype(np.float32), 0.7) * 1.1)

    ink = Image.new("L", (N, N), 0)
    d = ImageDraw.Draw(ink)
    for deg in (60, 30, 0):
        r = (90 - deg) / edge * N / 2
        d.ellipse((N / 2 - r, N / 2 - r, N / 2 + r, N / 2 + r), outline=52 if deg else 84, width=3)
    for h in range(24):
        a, q = at(h, 80), at(h, -28)
        d.line((*a, *q), fill=30 if h % 6 else 60, width=2)
    for k in range(180):  # the ecliptic, dashed
        def ecl(t):
            lam = rad(t)
            return at(math.degrees(math.atan2(math.sin(lam) * math.cos(rad(23.44)), math.cos(lam))) / 15 % 24, math.degrees(math.asin(math.sin(lam) * math.sin(rad(23.44)))))
        d.line((*ecl(k * 2), *ecl(k * 2 + 1.1)), fill=78, width=3)

    # The Whale. He drew her from life.
    whale = Image.new("L", (N, N), 0)
    w = ImageDraw.Draw(whale)
    head, tail = at(3.12, 3.0), at(0.02, -13.5)
    ax = math.atan2(tail[1] - head[1], tail[0] - head[0])
    length = math.hypot(tail[0] - head[0], tail[1] - head[1]) * 1.06

    def body(u, v):
        bend = 0.075 * math.sin(u * math.pi) * length
        px, py = u * length, v * length + bend
        return head[0] + px * math.cos(ax) - py * math.sin(ax), head[1] + px * math.sin(ax) + py * math.cos(ax)

    def stroke(points, width, value):
        w.line([body(*p) for p in points], fill=value, width=width, joint="curve")

    def smoothline(points, m=14):
        p = [np.array(q, float) for q in points]
        p = [2 * p[0] - p[1]] + p + [2 * p[-1] - p[-2]]
        out = []
        for i in range(1, len(p) - 2):
            for t in np.linspace(0, 1, m, endpoint=False):
                a, b_, c_, d_ = p[i - 1], p[i], p[i + 1], p[i + 2]
                out.append(tuple(0.5 * (2 * b_ + (c_ - a) * t + (2 * a - 5 * b_ + 4 * c_ - d_) * t * t + (3 * b_ - a - 3 * c_ + d_) * t**3)))
        return out + [tuple(p[-2])]

    # v < 0 is her back or her belly depending on which way the pole lies; the belly faces the horizon.
    flip = 1 if (lambda q: math.hypot(q[0] - N / 2, q[1] - N / 2))(body(0.4, 0.2)) > math.hypot(body(0.4, 0)[0] - N / 2, body(0.4, 0)[1] - N / 2) else -1
    f = flip
    back = [(-0.055, 0.02 * f), (0.03, -0.055 * f), (0.18, -0.105 * f), (0.38, -0.115 * f), (0.58, -0.085 * f), (0.70, -0.066 * f), (0.74, -0.088 * f), (0.765, -0.055 * f), (0.88, -0.026 * f), (0.965, -0.012 * f)]
    belly = [(-0.055, 0.02 * f), (-0.02, 0.075 * f), (0.10, 0.135 * f), (0.27, 0.140 * f), (0.45, 0.098 * f), (0.62, 0.048 * f), (0.80, 0.014 * f), (0.965, 0.006 * f)]
    fluke = [(0.965, -0.012 * f), (1.01, -0.055 * f), (1.085, -0.095 * f), (1.055, -0.030 * f), (1.035, -0.002 * f), (1.065, 0.035 * f), (1.09, 0.085 * f), (1.01, 0.040 * f), (0.965, 0.006 * f)]
    fin = [(0.215, 0.085 * f), (0.27, 0.165 * f), (0.375, 0.235 * f), (0.435, 0.235 * f), (0.375, 0.165 * f), (0.305, 0.080 * f)]
    outline = smoothline(back) + smoothline(fluke) + list(reversed(smoothline(belly)))
    w.polygon([body(*p) for p in outline], fill=26)
    for line in (back, belly, fluke, fin):
        stroke(smoothline(line), 6, 190)
    stroke(smoothline([(-0.045, 0.045 * f), (0.02, 0.040 * f), (0.09, 0.022 * f), (0.125, 0.040 * f)]), 5, 160)
    for i in range(7):
        t = i / 6
        stroke(smoothline([(0.01 + 0.02 * t, (0.060 + 0.055 * t) * f), (0.14 + 0.02 * t, (0.070 + 0.060 * t) * f), (0.28, (0.082 + 0.050 * t) * f)]), 3, 105)
    ex, ey = body(0.118, 0.008 * f)
    w.ellipse((ex - 13, ey - 13, ex + 13, ey + 13), outline=230, width=5)
    w.ellipse((ex - 5, ey - 5, ex + 5, ey + 5), fill=255)

    for name, (stars, lines) in SKY.items():
        for a, q in lines:
            p, t = at(*stars[a][:2]), at(*stars[q][:2])
            gap = 26
            dd = math.hypot(t[0] - p[0], t[1] - p[1])
            if dd < gap * 2.4:
                continue
            ux, uy = (t[0] - p[0]) / dd, (t[1] - p[1]) / dd
            d.line((p[0] + ux * gap, p[1] + uy * gap, t[0] - ux * gap, t[1] - uy * gap), fill=130, width=4)
    ink = np.maximum(np.asarray(ink, np.float32), np.asarray(whale, np.float32)) / 255

    leaf = Image.new("L", (N, N), 0)
    g = ImageDraw.Draw(leaf)
    rnd = random.Random(12)

    def star(px, py, r, points, turn=0.0, waist=0.36):
        pts = []
        for i in range(points * 2):
            a = turn + math.pi * i / points
            rr = r if i % 2 == 0 else r * waist
            pts.append((px + rr * math.cos(a), py + rr * math.sin(a)))
        g.polygon(pts, fill=255)

    for stars, _ in SKY.values():
        for ra_, dec_, mag in stars:
            r = 9 + 6.4 * max(0, 4.6 - mag)
            px, py = at(ra_, dec_)
            star(px, py, r, 8 if mag < 1.3 else 6 if mag < 2.6 else 5, rnd.random() * 6, 0.40)
    for _ in range(1500):
        z = 1 - rnd.random() * (1 - math.cos(rad(edge)))
        px, py = at(rnd.random() * 24, 90 - math.degrees(math.acos(z)))
        r = 2.4 + 4.2 * rnd.random() ** 3
        g.ellipse((px - r, py - r, px + r, py + r), fill=int(120 + 135 * rnd.random()))
    leaf = np.asarray(leaf, np.float32) / 255

    down = lambda a: np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((n, n), Image.LANCZOS), np.float32) / 255
    ink, leaf = down(ink), down(leaf)
    wear = 0.72 + 0.28 * smooth(0.2, 0.55, fractal(n, 205, 1.3, 6, 400))
    gold = mix(rgb("#a87a34"), rgb("#f0cf86"), fractal(n, 206, 1.2, 8, 300))
    c = mix(c, gold * 0.80, np.clip(ink * wear, 0, 1) * 0.80)
    c = mix(c, gold, np.clip(leaf * wear, 0, 1))
    # Drawn as seen from below; the dome's coordinates look down from above.
    store("sky", c[:, ::-1], 93)


def rad(d):
    return d * math.pi / 180


# ---------------------------------------------------------------- the quilt

RED, BLUE, YELLOW, WHITE, BLACK = "#7d2b25", "#24405f", "#bd8d3c", "#d9cfb8", "#262422"
MESSAGE = ["SLEEP WELL", "THE LIGHT ", "  IS ON   ", "SLEEP WELL", "THE LIGHT ", "  IS ON   "]


def flag(letter, k=200):
    """The International Code of Signals, one flag to a letter."""
    img = Image.new("RGB", (k, k), WHITE)
    d = ImageDraw.Draw(img)
    box = lambda x0, y0, x1, y1, c: d.rectangle((x0 * k, y0 * k, x1 * k, y1 * k), fill=c)
    full = lambda c: box(0, 0, 1, 1, c)

    def saltire(c, w=0.16):
        for a, b in (((0, 0), (1, 1)), ((0, 1), (1, 0))):
            d.line((a[0] * k, a[1] * k, b[0] * k, b[1] * k), fill=c, width=int(w * k))

    def cross(c, w=0.22):
        box(0.5 - w / 2, 0, 0.5 + w / 2, 1, c)
        box(0, 0.5 - w / 2, 1, 0.5 + w / 2, c)

    if letter == "A":
        box(0.5, 0, 1, 1, BLUE)
    elif letter == "B":
        full(RED)
    elif letter == "C":
        for i, c in enumerate((BLUE, WHITE, RED, WHITE, BLUE)):
            box(0, i / 5, 1, (i + 1) / 5, c)
    elif letter == "D":
        full(YELLOW), box(0, 0.25, 1, 0.75, BLUE)
    elif letter == "E":
        full(RED), box(0, 0, 1, 0.5, BLUE)
    elif letter == "F":
        d.polygon([(0.5 * k, 0), (k, 0.5 * k), (0.5 * k, k), (0, 0.5 * k)], fill=RED)
    elif letter == "G":
        for i in range(6):
            box(i / 6, 0, (i + 1) / 6, 1, YELLOW if i % 2 == 0 else BLUE)
    elif letter == "H":
        box(0.5, 0, 1, 1, RED)
    elif letter == "I":
        full(YELLOW), d.ellipse((0.26 * k, 0.26 * k, 0.74 * k, 0.74 * k), fill=BLACK)
    elif letter == "L":
        full(YELLOW), box(0.5, 0, 1, 0.5, BLACK), box(0, 0.5, 0.5, 1, BLACK)
    elif letter == "N":
        for i in range(4):
            for j in range(4):
                box(i / 4, j / 4, (i + 1) / 4, (j + 1) / 4, BLUE if (i + j) % 2 == 0 else WHITE)
    elif letter == "O":
        full(YELLOW), d.polygon([(0, 0), (k, 0), (k, k)], fill=RED)
    elif letter == "P":
        full(BLUE), box(0.3, 0.3, 0.7, 0.7, WHITE)
    elif letter == "R":
        full(RED), cross(YELLOW)
    elif letter == "S":
        box(0.3, 0.3, 0.7, 0.7, BLUE)
    elif letter == "T":
        box(0, 0, 1 / 3, 1, RED), box(2 / 3, 0, 1, 1, BLUE)
    elif letter == "W":
        full(BLUE), box(0.2, 0.2, 0.8, 0.8, WHITE), box(0.4, 0.4, 0.6, 0.6, RED)
    elif letter == " ":
        full("#8b8a72")
    return img


def quilt():
    """Sewn from old signal flags. It says what every keeper wants to hear."""
    cols, rows, k = 10, 6, 204
    W, H = 2048, 1288
    img = Image.new("RGB", (W, H), "#5b2320")
    x0, y0 = (W - cols * k) // 2, (H - rows * k) // 2
    for r, line in enumerate(MESSAGE):
        for c, letter in enumerate(line):
            img.paste(flag(letter, k), (x0 + c * k, y0 + r * k))
    n = 2048
    cloth = np.asarray(Image.open(OUT / "linen_c.jpg").convert("L").resize((256, 256)), np.float32) / 255
    weave = np.tile(cloth, (n // 256, n // 256))[:H, :W]
    fade = fractal(n, 211, 2.0, 1, 40)[:H, :W]
    tone = np.random.default_rng(212).uniform(0.82, 1.08, (rows + 2, cols + 2))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    gx, gy = (xx - x0) / k, (yy - y0) / k
    patch = tone[np.clip(np.floor(gy).astype(int) + 1, 0, rows + 1), np.clip(np.floor(gx).astype(int) + 1, 0, cols + 1)]
    c = array(img) * (0.72 + 0.4 * weave)[..., None] * patch[..., None]
    c = mix(c, rgb("#9c8f78"), 0.05 + 0.22 * fade)
    # Puffed between the seams, with a line of quilting across every patch.
    fx, fy = gx % 1, gy % 1
    seam = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy))
    diag = np.minimum(np.abs((fx + fy) % 0.5 - 0.25), np.abs((fx - fy) % 0.5 - 0.25))
    puff = np.sqrt(np.clip(seam * 7, 0, 1)) * (0.55 + 0.45 * np.sqrt(np.clip(diag * 9, 0, 1)))
    stitch = ((np.floor((xx + yy) / 7) % 2) * smooth(0.030, 0.022, np.abs(seam - 0.045))) * 0.5
    c = c * (0.62 + 0.38 * smooth(0, 0.5, puff))[..., None]
    c = mix(c, rgb("#d8cba9"), 0.55 * stitch)
    wrinkle = fractal(n, 213, 1.8, 5, 120)[:H, :W]
    store("quilt_c", c, 90)
    pack("quilt_n", puff * 1.1 + 0.42 * wrinkle + 0.10 * weave + 0.1 * stitch, 0.86 + 0 * puff, 9.0, 88)


# ---------------------------------------------------------------- the rug


def rug():
    """One twelfth of the ring, knotted. Bottom of the image is the edge next to the lens."""
    w, h = 144, 168  # knots
    navy, cream, ochre, ox, teal, ink = (rgb(c) for c in ("#17253a", "#b9a67e", "#96642d", "#5e211c", "#28504f", "#0d1522"))
    s = 8
    img = Image.new("RGB", (w * s, h * s), tuple(int(v * 255) for v in navy))
    d = ImageDraw.Draw(img)
    col = lambda c: tuple(int(v * 255) for v in c)
    band = lambda a, b, c: d.rectangle((0, (h - b) * s, w * s, (h - a) * s), fill=col(c))
    for a, b, c in ((0, 5, ochre), (5, 7, ink), (7, 24, ox), (24, 26, cream), (26, 28, ink), (136, 138, ink), (138, 140, cream), (140, 161, ox), (161, 163, ink), (163, 168, ochre)):
        band(a, b, c)

    def wave(y, amp, count, colour, flip=1):  # the running wave of every Greek floor
        for i in range(count):
            cx = (i + 0.5) * w / count
            pts = []
            for t in np.linspace(0, 1, 60):
                a = t * 1.55 * 2 * math.pi
                r = amp * (1 - 0.80 * t)
                pts.append(((cx + r * math.cos(a - 2.6) * 1.05 + 1.2) * s, (h - (y + flip * r * math.sin(a - 2.6))) * s))
            d.line(pts, fill=col(colour), width=int(2.0 * s), joint="curve")
            d.line(((cx - w / count * 0.5) * s, (h - (y - flip * amp * 0.92)) * s, (cx + w / count * 0.5) * s, (h - (y - flip * amp * 0.92)) * s), fill=col(colour), width=int(1.8 * s))

    wave(15.5, 6.8, 8, cream)
    wave(150.5, 8.2, 8, cream, 1)

    def rose(cx, cy, r, main, second):  # a compass rose, half dark, half light
        for k_, (rr, turn) in enumerate(((r * 0.62, 45), (r, 0))):
            for i in range(4):
                a = rad(turn + 90 * i)
                tip = (cx + rr * math.cos(a), cy + rr * math.sin(a))
                for side, c in ((1, main), (-1, second)):
                    q = a + side * rad(45)
                    b = (cx + rr * 0.24 * math.cos(q), cy + rr * 0.24 * math.sin(q))
                    d.polygon([(p[0] * s, (h - p[1]) * s) for p in ((cx, cy), tip, b)], fill=col(c))

    mid = 82
    d.ellipse(((w / 2 - 40) * s, (h - mid - 40) * s, (w / 2 + 40) * s, (h - mid + 40) * s), outline=col(teal), width=int(2.6 * s))
    d.ellipse(((w / 2 - 34) * s, (h - mid - 34) * s, (w / 2 + 34) * s, (h - mid + 34) * s), outline=col(ochre), width=int(1.2 * s))
    rose(w / 2, mid, 47, cream, ochre)
    for ox_ in (0, w):
        rose(ox_, mid, 25, ochre, ox)
        for dy in (-38, 38):
            rose(ox_, mid + dy, 11, cream, teal)
    for ex, ey in ((22, 0), (w - 22, 0)):
        for dy in (-44, 44):
            d.ellipse(((ex - 2.4) * s, (h - mid - dy - 2.4) * s, (ex + 2.4) * s, (h - mid - dy + 2.4) * s), fill=col(cream))
    small = array(img.resize((w, h), Image.BOX))
    rng = np.random.default_rng(221)
    small = small * rng.uniform(0.80, 1.10, (h, w, 1)) + rng.normal(0, 0.012, (h, w, 3))
    small *= (0.93 + 0.1 * rng.random((h, 1, 1)))  # abrash: every row was dyed on another day
    k = 7
    big = np.repeat(np.repeat(small, k, 0), k, 1)
    H, W = big.shape[:2]
    y, x = np.mgrid[0:H, 0:W]
    kx, ky = ((x + 0.5) / k + 0.5 * (y // k % 2)) % 1, (y + 0.5) / k % 1
    knot = np.clip(1.25 - 1.9 * ((kx - 0.5) ** 2 + (ky - 0.5) ** 2) ** 0.5, 0, 1)
    fuzz = np.random.default_rng(222).random((H, W)).astype(np.float32)
    height = blur(knot + 0.35 * fuzz, 0.7)
    c = blur_rgb(big, 0.9) * (0.50 + 0.52 * height)[..., None]
    store("rug_c", c, 90)
    pack("rug_n", height, 0.95 + 0 * height, 2.2, 86)


def blur_rgb(a, sigma):
    return np.stack([blur(a[..., i], sigma) for i in range(3)], -1)


# ---------------------------------------------------------------- the motto


def frieze():
    W, H = 8192, 192
    n = 2048
    base = fractal(n, 231, 2.0, 2, 300, m=192)
    base = np.concatenate([base] * 4, 1)
    c = mix(rgb("#0b2327"), rgb("#15383b"), base)
    s = 2
    img = Image.new("L", (W * s, H * s), 0)
    d = ImageDraw.Draw(img)
    for y in (22, 30, 162, 170):
        d.line((0, y * s, W * s, y * s), fill=235 if y in (22, 170) else 150, width=(4 if y in (22, 170) else 2) * s)
    f = font("Copperplate.ttc", 104 * s, 1)
    text = "WHOEVER YOU ARE    THIS LIGHT IS FOR YOU"
    # Measure first, so the words close the ring exactly.
    widths = [d.textlength(c_, font=f) for c_ in text]
    room = W * s - 420 * s
    gap = (room - sum(widths)) / (len(text) - 1)
    x = 210 * s
    marks = []
    for c_, w in zip(text, widths):
        d.text((x, 97 * s), c_, font=f, fill=255, anchor="lm")
        marks.append(x + w / 2)
        x += w + gap
    dot = (marks[15] + marks[18]) / 2

    def star(cx, cy, r, points=8):
        pts = [(cx + (r if i % 2 == 0 else r * 0.36) * math.cos(math.pi * i / points), cy + (r if i % 2 == 0 else r * 0.36) * math.sin(math.pi * i / points)) for i in range(points * 2)]
        d.polygon(pts, fill=255)

    for cx in (dot, 0, W * s):
        star(cx, 96 * s, 40 * s)
        for q in (-1, 1):
            star(cx + q * 74 * s, 96 * s, 14 * s, 4)
    mask = np.asarray(img.resize((W, H), Image.LANCZOS), np.float32) / 255
    drop = np.roll(np.roll(blur(mask, 2.0), 5, 0), 4, 1)
    wear = 0.62 + 0.38 * smooth(0.18, 0.5, np.concatenate([fractal(n, 232, 1.2, 6, 400, m=192)] * 4, 1))
    gold = mix(rgb("#9b6f2c"), rgb("#ecca80"), np.concatenate([fractal(n, 233, 1.3, 4, 200, m=192)] * 4, 1))
    c = c * (1 - 0.6 * drop)[..., None]
    c = mix(c, gold, np.clip(mask * wear, 0, 1))
    store("frieze", c, 90)


# ---------------------------------------------------------------- books


def books():
    W, H, k = 2048, 1024, 128
    titles = ["NAUTICAL ALMANAC", "TWENTY THOUSAND LEAGUES", "LIST OF LIGHTS", "WHALES", "TIDES", "KNOTS", "MOBY-DICK", "OLD SONGS", "METEORS & STORMS", "ON SOLITUDE", "THE ODYSSEY", "FERNS", "CLOCKS", "SOUNDINGS", "LETTERS HOME", "THE TEMPEST"]
    tones = ["#4d1a15", "#1c2f4a", "#1f3a2c", "#4a2f1b", "#7a5a30", "#181a1d", "#20414a", "#5a4a20", "#3a2332", "#6b3a22", "#13343a", "#36421f", "#5c1f1a", "#2a2a3e", "#8a6d42", "#2b1a14"]
    img = Image.new("RGB", (W, H), "#000")
    d = ImageDraw.Draw(img)
    rnd = random.Random(4)
    gold = "#c39a4a"
    for i, (t, tone) in enumerate(zip(titles, tones)):
        x = i * k
        d.rectangle((x, 0, x + k, H), fill=tone)
        top, low = int(H * 0.07), int(H * 0.88)
        bands = rnd.choice(([0.05, 0.17, 0.80, 0.93], [0.04, 0.24, 0.44, 0.64, 0.84, 0.95], [0.08, 0.90]))
        label = rnd.random() < 0.5
        for b in bands:
            if not label and 0.2 < b < 0.8:  # keeps the gilding out of the lettering
                continue
            y = top + b * (low - top)
            d.rectangle((x, y - 3, x + k, y + 3), fill=gold)
            d.line((x, y + 9, x + k, y + 9), fill=gold, width=1)
        strip = Image.new("RGBA", (620, 74), (0, 0, 0, 0))
        s = ImageDraw.Draw(strip)
        size = 46
        f = font("Bodoni 72.ttc", size, 0)
        while s.textlength(t, font=f) > 470:
            size -= 2
            f = font("Bodoni 72.ttc", size, 0)
        if label:
            w = s.textlength(t, font=f) + 40
            s.rectangle((310 - w / 2, 4, 310 + w / 2, 70), fill="#1b1512" if i % 3 else "#5b1712", outline=gold, width=2)
        s.text((310, 37), t, font=f, fill=gold, anchor="mm")
        strip = strip.rotate(-90, expand=True)
        img.paste(strip, (x + k // 2 - 37, int(top + 0.49 * (low - top)) - 310), strip)
    c = array(img)
    hide = np.asarray(Image.open(OUT / "leather_c.jpg").convert("L"), np.float32) / 255
    hide = np.concatenate([hide, hide], 1)
    wear = np.concatenate([fractal(1024, 241, 1.6, 2, 200)] * 2, 1)
    xx = (np.arange(W) % k) / k
    edge = np.abs(xx - 0.5) * 2
    c = c * (0.55 + 0.6 * hide)[..., None]
    c = mix(c, rgb("#a58a62"), np.clip(smooth(0.78, 1.0, edge)[None, :] * wear * 0.55 + 0.10 * smooth(0.6, 1, wear), 0, 1))
    # The top strip is the cut edge of the pages.
    lines = np.repeat(np.random.default_rng(242).uniform(0.60, 0.95, (H, 1)), W, 1)
    strip = np.arange(H) < H * 0.06
    c[strip] = (rgb("#cdb98c") * lines[strip][..., None])
    store("books", c, 90)


# ---------------------------------------------------------------- papers and plates

LETTER = """If you are reading this
you have the watch.

The rock went down on the
7th of November 1911, all in
one piece, like a man sitting
down. The lamp did not so
much as flicker.

I have kept it lit since. It is
not for me to say who may
be out there.

In thick water I sounded the
horn, from habit. Something
answered, in the same key.

She came right up to the glass.
I think she has been alone a
long while, and took the horn
for one of her own. I had not
the heart to correct her.

The bed is good. Mind the cat.

                     E. Marrow, keeper"""


def printed():
    n = 2048
    fibres = fractal(n, 251, 1.3, 4, 600)
    fox = smooth(0.80, 0.97, fractal(n, 252, 1.5, 3, 120))
    page = mix(mix(rgb("#e6d8b4"), rgb("#cdb685"), fibres), rgb("#99703c"), 0.35 * fox)
    img = Image.fromarray((page * 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    px = lambda u0, v0, u1, v1: (int(u0 * n), int((1 - v1) * n), int(u1 * n), int((1 - v0) * n))

    # Enamel plates.
    def plate(rect, lines, ground, ink):
        x0, y0, x1, y1 = px(*rect)
        d.rectangle((x0, y0, x1, y1), fill=ground)
        d.rectangle((x0 + 10, y0 + 10, x1 - 11, y1 - 11), outline=ink, width=5)
        for text, size, y, track in lines:
            spaced(d, ((x0 + x1) / 2, y0 + y * (y1 - y0)), text, font("Copperplate.ttc", size, 1), ink, track, "mm")
        for cx in (x0 + 34, x1 - 34):
            cy = (y0 + y1) / 2
            d.ellipse((cx - 11, cy - 11, cx + 11, cy + 11), fill="#8b6b35", outline="#3a2a12", width=2)

    plate((0.0, 0.875, 0.583, 1.0), [("FOG HORN", 118, 0.38, 16), ("DO NOT SOUND", 66, 0.77, 13)], "#dfd6bf", "#7a1712")
    plate((0.0, 0.7865, 0.4425, 0.875), [("GREAT LAMP", 92, 0.52, 12)], "#dfd6bf", "#16201f")

    # The clock.
    x0, y0, x1, y1 = px(0.60, 0.76, 0.84, 1.0)
    cx, cy, r = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2
    d.rectangle((x0, y0, x1, y1), fill="#3b2b17")
    d.ellipse((cx - r * 0.99, cy - r * 0.99, cx + r * 0.99, cy + r * 0.99), fill="#e4ddcb")
    for i in range(60):
        a = rad(i * 6)
        l = 0.045 if i % 5 else 0.085
        d.line((cx + r * 0.90 * math.sin(a), cy - r * 0.90 * math.cos(a), cx + r * (0.90 - l) * math.sin(a), cy - r * (0.90 - l) * math.cos(a)), fill="#1d1b18", width=3 if i % 5 else 7)
    f = font("Bodoni 72.ttc", 58, 2)
    for i, t in enumerate(["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"]):
        a = rad(i * 30)
        tile = Image.new("RGBA", (150, 90), (0, 0, 0, 0))
        ImageDraw.Draw(tile).text((75, 45), t, font=f, fill="#1d1b18", anchor="mm")
        tile = tile.rotate(-i * 30, expand=True, resample=Image.BICUBIC)
        img.paste(tile, (int(cx + r * 0.66 * math.sin(a) - tile.width / 2), int(cy - r * 0.66 * math.cos(a) - tile.height / 2)), tile)
    d.text((cx, cy - r * 0.30), "VESPER ROCK", font=font("Copperplate.ttc", 25), fill="#3c352b", anchor="mm")
    d.text((cx, cy + r * 0.30), "1871", font=font("Bodoni 72.ttc", 24), fill="#3c352b", anchor="mm")

    # The letter he left.
    x0, y0, x1, y1 = px(0.0, 0.0, 0.37, 0.50)
    rnd = random.Random(6)
    y = y0 + 58
    for line in LETTER.split("\n"):
        if not line.strip():
            y += 19
            continue
        write(img, (x0 + 62 + rnd.uniform(-4, 4) + (len(line) - len(line.lstrip())) * 11, y + rnd.uniform(-2, 2)), line.strip(), 49, "#1c2740")
        y += 41.5
    for t in (1 / 3, 2 / 3):  # folded twice
        yy = int(y0 + (y1 - y0) * t)
        d.line((x0, yy, x1, yy), fill="#b39a66", width=3)
        d.line((x0, yy + 4, x1, yy + 4), fill="#f0e4c4", width=2)

    chart(img, px(0.37, 0.0, 1.0, 0.46))
    store("printed", img, 93)


def chart(img, rect):
    """The approaches to Vesper Rock, corrected by hand after the event."""
    x0, y0, x1, y1 = rect
    w, h = x1 - x0, y1 - y0
    d = ImageDraw.Draw(img)
    n = 2048
    deep = fractal(n, 261, 2.6, 1, 14)[:h, :w]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    deep = 0.55 * deep + 0.75 * (xx / w) * 0.8 - 0.12 * np.exp(-(((xx - w * 0.44) / 90) ** 2 + ((yy - h * 0.52) / 80) ** 2)) * 5 + 0.1
    area = np.asarray(img.crop(rect), np.float32) / 255
    land = deep < 0.17
    area = np.where(land[..., None], area * rgb("#d9bf8c"), area)
    shallow = (deep >= 0.17) & (deep < 0.30)
    area = np.where(shallow[..., None], area * rgb("#a9c4bf"), area)
    gy, gx = np.gradient(deep)
    slope = np.hypot(gx, gy) + 1e-6
    for level, strong in ((0.17, 1.0), (0.30, 0.6), (0.44, 0.45), (0.58, 0.4), (0.72, 0.35), (0.86, 0.3)):
        line = np.clip(1.6 - np.abs(deep - level) / slope, 0, 1) * strong
        area = mix(area, rgb("#2a3438"), line * 0.8)
    img.paste(Image.fromarray((np.clip(area, 0, 1) * 255).astype(np.uint8)), (x0, y0))
    ink = "#27343a"
    f = font("Bodoni 72.ttc", 19, 1)
    rnd = random.Random(15)
    lx, ly = w * 0.44, h * 0.52
    # Nothing is sounded where the title, the rose or his own handwriting will go.
    kept = [(w * 0.79 - 205, h * 0.15 - 86, w * 0.79 + 205, h * 0.15 + 104), (w * 0.80 - 138, h * 0.70 - 138, w * 0.80 + 138, h * 0.70 + 138), (lx - 24, ly - 34, lx + 250, ly + 12), (lx + 14, ly + 6, lx + 420, ly + 74), (lx - 96, ly + 208, lx + 70, ly + 286)]
    for gx_ in range(46, w - 30, 58):
        for gy_ in range(48, h - 30, 50):
            px_, py_ = gx_ + rnd.uniform(-14, 14), gy_ + rnd.uniform(-12, 12)
            v = deep[int(min(h - 1, py_)), int(min(w - 1, px_))]
            if v > 0.20 and not any(a - 20 < px_ < c + 20 and b - 12 < py_ < e + 12 for a, b, c, e in kept):
                d.text((x0 + px_, y0 + py_), str(int((v - 0.17) ** 2.2 * 1500 + 3)), font=f, fill=ink, anchor="mm")
    for i in range(1, 6):
        d.line((x0 + w * i / 6, y0 + 14, x0 + w * i / 6, y1 - 14), fill="#75694f", width=1)
    for i in range(1, 4):
        d.line((x0 + 14, y0 + h * i / 4, x1 - 14, y0 + h * i / 4), fill="#75694f", width=1)
    d.rectangle((x0 + 12, y0 + 12, x1 - 12, y1 - 12), outline=ink, width=2)
    d.rectangle((x0 + 22, y0 + 22, x1 - 22, y1 - 22), outline=ink, width=5)
    # Compass rose.
    cx, cy, r = x0 + w * 0.80, y0 + h * 0.70, 120
    for q in range(360):
        if q % 5 == 0:
            a = rad(q)
            l = 14 if q % 30 == 0 else 7
            d.line((cx + r * math.sin(a), cy - r * math.cos(a), cx + (r - l) * math.sin(a), cy - (r - l) * math.cos(a)), fill="#6d1f1a", width=2)
    for i in range(8):
        a = rad(45 * i)
        rr = r * (0.80 if i % 2 == 0 else 0.45)
        for side, fill in ((1, "#6d1f1a"), (-1, "#e0d1aa")):
            b = a + side * rad(22)
            d.polygon([(cx, cy), (cx + rr * math.sin(a), cy - rr * math.cos(a)), (cx + rr * 0.24 * math.sin(b), cy - rr * 0.24 * math.cos(b))], fill=fill, outline="#6d1f1a")
    # Title.
    tx, ty = x0 + w * 0.79, y0 + h * 0.15
    d.rectangle((tx - 185, ty - 66, tx + 185, ty + 84), fill="#e2d3ad", outline=ink, width=2)
    spaced(d, (tx, ty - 34), "VESPER ROCK", font("Copperplate.ttc", 40, 1), ink, 4, "mm")
    d.text((tx, ty + 6), "and Approaches", font=font("Bodoni 72.ttc", 30, 1), fill=ink, anchor="mm")
    d.text((tx, ty + 46), "SOUNDINGS IN FATHOMS", font=font("Copperplate.ttc", 19), fill=ink, anchor="mm")
    # The light, as printed, and then as he had to correct it.
    lx, ly = x0 + w * 0.44, y0 + h * 0.52
    for i in range(5):
        a = rad(72 * i - 90)
        d.polygon([(lx + 15 * math.cos(a), ly + 15 * math.sin(a)), (lx + 5 * math.cos(a + 0.63), ly + 5 * math.sin(a + 0.63)), (lx, ly), (lx + 5 * math.cos(a - 0.63), ly + 5 * math.sin(a - 0.63))], fill="#5b1a6b")
    d.text((lx + 24, ly - 6), "Fl.W. 7s 41m 19M", font=font("Bodoni 72.ttc", 26, 1), fill="#5b1a6b", anchor="lm")
    red = "#8a1c14"
    d.line((lx + 22, ly - 2, lx + 214, ly - 9), fill=red, width=4)
    write(img, (lx + 34, ly + 40), "2,070 m down. Still lit.", 47, red)
    path = [(lx - 8, ly + 12), (lx - 44, ly + 74), (lx - 30, ly + 150), (lx - 62, ly + 226)]
    d.line(path, fill=red, width=4, joint="curve")
    ex, ey = path[-1]
    d.line((ex, ey, ex + 2, ey - 26), fill=red, width=4)
    d.line((ex, ey, ex + 24, ey - 12), fill=red, width=4)
    d.line((ex - 16, ey + 10, ex + 16, ey + 42), fill=red, width=6)
    d.line((ex + 16, ey + 10, ex - 16, ey + 42), fill=red, width=6)
    write(img, (ex + 34, ey + 28), "here", 47, red)


ALL = [sky, quilt, rug, frieze, books, printed]
if __name__ == "__main__":
    wanted = sys.argv[1:]
    for draw_ in ALL:
        if not wanted or draw_.__name__ in wanted:
            draw_()
