"""
Paints every texture in the room. Nothing is photographed or downloaded: wood
grain, knitting, glaze and gold leaf are all arithmetic.

    python blender/textures.py [name ...]
"""
import math
import os
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter, map_coordinates

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "room", "tex")
TAU = math.tau


# --------------------------------------------------------------------- tools

def col(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255


def mix(a, b, t):
    t = np.clip(t, 0, 1)
    if np.ndim(t) == 2:
        t = t[..., None]
    return a + (b - a) * t


def step(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def noise(h, w, fy, fx, seed):
    """Gradient noise that repeats at the edges, fx by fy cells."""
    g = np.random.default_rng(seed).random((fy, fx)) * TAU
    y = np.arange(h) * fy / h
    x = np.arange(w) * fx / w
    yi, xi = y.astype(int), x.astype(int)
    yf, xf = (y - yi)[:, None], (x - xi)[None, :]
    def corner(dy, dx):
        a = g[(yi + dy) % fy][:, (xi + dx) % fx]
        return np.cos(a) * (xf - dx) + np.sin(a) * (yf - dy)
    u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
    v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
    top = corner(0, 0) * (1 - u) + corner(0, 1) * u
    low = corner(1, 0) * (1 - u) + corner(1, 1) * u
    return (top * (1 - v) + low * v) * 1.42


def fbm(h, w, fy, fx, seed, octaves=5, gain=0.5):
    out, amp, total = np.zeros((h, w)), 1.0, 0.0
    for i in range(octaves):
        if fy * 2 ** i > h or fx * 2 ** i > w:
            break
        out += amp * noise(h, w, fy * 2 ** i, fx * 2 ** i, seed + i * 101)
        total += amp
        amp *= gain
    return out / total


def normals(height, strength):
    """A tangent-space normal map from a height map that repeats."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(height)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def save(name, a, quality=88):
    os.makedirs(OUT, exist_ok=True)
    a = np.clip(a, 0, 1)
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, 2)
    dither = np.random.default_rng(1).random(a.shape[:2] + (1,)) - 0.5
    im = Image.fromarray((a * 255 + 0.5 + dither * 0.9).clip(0, 255).astype(np.uint8))
    im.save(os.path.join(OUT, name + ".webp"), quality=quality, method=6)


def coverage(size, draw_fn, ss=4):
    """Runs `draw_fn(draw, scale)` on an enlarged canvas and returns smooth coverage."""
    im = Image.new("L", (size[0] * ss, size[1] * ss), 0)
    draw_fn(ImageDraw.Draw(im), ss)
    return np.asarray(im.resize(size, Image.BOX)) / 255


def curve(points, n=24, closed=False):
    """A smooth line through all points (Catmull-Rom)."""
    p = np.asarray(points, float)
    if len(p) < 3 and not closed:
        t = np.linspace(0, 1, n)[:, None]
        return p[0] + (p[-1] - p[0]) * t
    q = np.concatenate([p[-1:], p, p[:2]]) if closed else np.concatenate([2 * p[:1] - p[1:2], p, 2 * p[-1:] - p[-2:-1]])
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = []
    for i in range(1, len(q) - 2):
        a, b, c, d = q[i - 1:i + 3]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    if not closed:
        out.append(q[-2:-1])
    return np.concatenate(out)


# ---------------------------------------------------------------------- wood

def grain(h, w, seed, rings=5, wild=1.0):
    """Wood with the grain running along x. Returns tone, pores and fibre, each about 0..1."""
    v = np.arange(h)[:, None] / h
    warp = fbm(h, w, 2, 1, seed, 4) * 1.1 * wild + fbm(h, w, 7, 2, seed + 5, 3) * 0.28 * wild
    r = v * rings + warp
    ring = 0.5 + 0.5 * np.sin(TAU * r)
    ring = ring ** 1.7
    fibre = fbm(h, w, h // 12, max(2, w // 340), seed + 9, 3, 0.6) * 0.5 + 0.5
    streak = fbm(h, w, 24, 2, seed + 13, 4) * 0.5 + 0.5
    pore = noise(h, w, h // 5, w // 44, seed + 21)
    pore = step(0.42, 0.75, pore) * (0.35 + 0.65 * ring)
    return ring * 0.55 + streak * 0.45, pore, fibre


def wood(name, dark, mid, light, seed, size=(1024, 2048), rings=6, rough=(0.34, 0.5), quality=86):
    h, w = size
    tone, pore, fibre = grain(h, w, seed, rings)
    c = mix(col(dark), col(mid), step(0.05, 0.62, tone))
    c = mix(c, col(light), step(0.55, 1.05, tone) * 0.75)
    c = c * (0.86 + 0.28 * fibre)[..., None]
    c = mix(c, col(dark) * 0.45, pore * 0.7)
    save(name + "_c", c, quality)
    height = fibre * 0.25 - pore * 0.8 + tone * 0.15
    save(name + "_n", normals(gaussian_filter(height, 0.6, mode="wrap"), 0.55), 82)
    save(name + "_r", rough[0] + (rough[1] - rough[0]) * (0.5 * fibre + 0.5 * pore + 0.3 * (fbm(h, w, 3, 6, seed + 77, 4))), 70)


def walnut():
    wood("walnut", "#3b2213", "#5e3920", "#7e5230", 11, rings=11)


def floor():
    """Herringbone parquet. One tile holds 24 x 24 cells; a plank is 1 x 6 cells."""
    size, cells, n = 2048, 24, 6
    px = size / cells
    y, x = np.mgrid[0:size, 0:size] / px
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    k = (i - j) % (2 * n)
    flat = k < n
    along = np.where(flat, k + (x - i), (2 * n - 1 - k) + (y - j))
    across = np.where(flat, y - j, x - i)
    pi = np.where(flat, i - k, i) % cells
    pj = np.where(flat, j, j - (2 * n - 1 - k)) % cells
    plank = pi * cells + pj + np.where(flat, 0, cells * cells)
    r = np.random.default_rng(5)
    rand = r.random((2 * cells * cells, 5))

    tone, pore, fibre = grain(2048, 4096, 31, rings=16, wild=1.5)
    sy = (rand[plank, 0] * 2048 + across * px * 0.95) % 2048
    sx = (rand[plank, 1] * 4096 + along * px * 0.95) % 4096
    pick = lambda a: map_coordinates(a, [sy, sx], order=1, mode="grid-wrap")
    tone, pore, fibre = pick(tone), pick(pore), pick(fibre)

    shade = rand[plank, 2]
    base = mix(col("#3d2110"), col("#6b3f1f"), shade * 0.9)
    warm = mix(col("#8a5429"), col("#a86f3c"), rand[plank, 3])
    c = mix(base, warm, step(0.25, 1.0, tone) * 0.8)
    c = c * (0.84 + 0.3 * fibre)[..., None]
    c = mix(c, col("#1a0d06"), pore * 0.6)

    edge = np.minimum(np.minimum(across, 1 - across), np.minimum(along, n - along))
    gap = 1 - step(0.008, 0.03, edge)
    c = mix(c, col("#0c0604"), gap * 0.92)
    c = c * (0.93 + 0.07 * step(0.02, 0.12, edge))[..., None]
    save("floor_c", c, 88)

    tilt = (rand[plank, 4] - 0.5) * (across - 0.5) * 0.10
    height = tilt * px / 10 - (1 - step(0.0, 0.05, edge)) * 0.9 + fibre * 0.05 - pore * 0.13
    save("floor_n", normals(gaussian_filter(height, 0.8, mode="wrap"), 0.6), 84)
    scuff = fbm(size, size, 5, 5, 61, 5) * 0.5 + 0.5
    save("floor_r", 0.26 + 0.16 * scuff + 0.12 * pore + 0.10 * fibre + 0.35 * gap, 74)


# -------------------------------------------------------- ink, glaze and gold

class Ink:
    """
    A brush on a square of the given size. Coordinates run from -1 to 1 with y up,
    so that a motif can be drawn once and used at any size.
    """

    def __init__(self, size, ss=4):
        self.size, self.ss = size, ss
        self.im = Image.new("L", (size * ss, size * ss), 0)
        self.d = ImageDraw.Draw(self.im)

    def px(self, p):
        p = np.asarray(p, float)
        s = self.size * self.ss / 2
        return np.stack([(p[..., 0] + 1) * s, (1 - p[..., 1]) * s], -1)

    def line(self, points, width=0.03, taper=(0.35, 0.35), closed=False, tone=255, smooth=True):
        """A brush stroke that swells in the middle."""
        p = curve(points, 28, closed) if smooth else np.asarray(points, float)
        q = self.px(p)
        t = np.linspace(0, 1, len(q))
        w = np.ones(len(q))
        if not closed:
            w = np.minimum(taper[0] + (1 - taper[0]) * np.clip(t * 5, 0, 1), taper[1] + (1 - taper[1]) * np.clip((1 - t) * 5, 0, 1))
        r = w * width * self.size * self.ss / 4
        for i in range(len(q) - 1 + closed):
            a, b = q[i], q[(i + 1) % len(q)]
            m = max(1, int(np.hypot(*(b - a)) / max(1, min(r[i], r[(i + 1) % len(q)]) * 0.5)))
            for k in range(m):
                c = a + (b - a) * k / m
                rr = r[i] + (r[(i + 1) % len(q)] - r[i]) * k / m
                self.d.ellipse([c[0] - rr, c[1] - rr, c[0] + rr, c[1] + rr], fill=tone)

    def wash(self, points, tone=90, smooth=True):
        """A pale fill under the strokes."""
        p = curve(points, 28, True) if smooth else np.asarray(points, float)
        layer = Image.new("L", self.im.size, 0)
        ImageDraw.Draw(layer).polygon([tuple(q) for q in self.px(p)], fill=tone)
        self.im = Image.fromarray(np.maximum(np.asarray(self.im), np.asarray(layer)))
        self.d = ImageDraw.Draw(self.im)

    def solid(self, points, tone=255, smooth=False):
        p = curve(points, 28, True) if smooth else np.asarray(points, float)
        self.d.polygon([tuple(q) for q in self.px(p)], fill=tone)

    def dot(self, x, y, r, tone=255):
        c = self.px((x, y))
        r = r * self.size * self.ss / 2
        self.d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=tone)

    def ring(self, x, y, r, width=0.03, tone=255):
        a = np.linspace(0, TAU, 40, endpoint=False)
        self.line(np.stack([x + r * np.cos(a), y + r * np.sin(a)], 1), width, closed=True, tone=tone, smooth=False)

    def done(self):
        return np.asarray(self.im.resize((self.size, self.size), Image.BOX)) / 255


def _whale(k):
    body = [(-.78, .02), (-.72, .3), (-.4, .42), (0, .34), (.36, .12), (.62, .14), (.72, .02), (.5, -.12), (.2, -.26), (-.25, -.36), (-.62, -.26)]
    k.wash(body, 95)
    k.line(body, .035, closed=True)
    k.line([(.66, .08), (.74, .28), (.9, .42), (.78, .44), (.68, .34), (.6, .46), (.52, .42), (.62, .26), (.62, .12)], .03)
    k.line([(-.76, -.06), (-.5, -.1), (-.3, -.02)], .025)
    for i in range(4):
        k.line([(-.68 + i * .05, -.16 - i * .035), (-.4 + i * .08, -.2 - i * .035), (-.16 + i * .1, -.16 - i * .03)], .014)
    k.dot(-.36, .1, .035)
    k.line([(-.18, -.14), (-.06, -.42), (.12, -.5), (.06, -.26), (-.02, -.12)], .025)
    for s in (-1, 1):
        k.line([(-.42, .46), (-.42 + s * .06, .68), (-.42 + s * .2, .78), (-.42 + s * .27, .66)], .022)


def _fish(k):
    body = [(-.7, 0), (-.4, .26), (0, .32), (.36, .12), (.46, 0), (.36, -.12), (0, -.32), (-.4, -.26)]
    k.wash(body, 80)
    k.line(body, .035, closed=True)
    k.line([(.44, .02), (.6, .24), (.78, .34), (.7, .02), (.78, -.32), (.6, -.24), (.44, -.02)], .03)
    k.line([(-.36, .24), (-.28, 0), (-.36, -.24)], .025)
    k.dot(-.5, .07, .035)
    for i in range(4):
        for j in range(-1, 2):
            x, y = -.14 + i * .14, j * .13 + (i % 2) * .06
            if abs(y) < .26 - i * .04:
                k.line([(x, y + .06), (x + .06, y), (x, y - .06)], .015)
    k.line([(-.2, .3), (-.02, .48), (.22, .42), (.22, .22)], .024)
    k.line([(-.1, -.32), (.04, -.46), (.16, -.4), (.14, -.26)], .022)


def _octopus(k):
    head = [(-.02, .78), (.26, .68), (.34, .42), (.24, .14), (.0, .04), (-.26, .14), (-.36, .42), (-.28, .68)]
    k.wash(head, 85)
    k.line(head, .034, closed=True)
    for s in (-1, 1):
        k.dot(s * .11, .3, .035)
        k.line([(s * .2, .12), (s * .5, .16), (s * .74, -.02), (s * .76, -.26), (s * .6, -.34), (s * .54, -.22)], .038, (.9, .3))
        k.line([(s * .17, .06), (s * .4, -.1), (s * .46, -.4), (s * .32, -.6), (s * .2, -.5), (s * .28, -.42)], .038, (.9, .3))
        k.line([(s * .06, .03), (s * .16, -.2), (s * .1, -.5), (s * .22, -.74), (s * .4, -.74)], .036, (.9, .3))
        k.line([(s * .22, .16), (s * .52, .36), (s * .8, .34), (s * .84, .14)], .034, (.9, .3))
    k.line([(-.08, .19), (0, .15), (.08, .19)], .02)


def _anchor(k):
    k.ring(0, .66, .11, .035)
    k.line([(0, .55), (0, -.66)], .055, (1, 1))
    k.line([(-.3, .34), (.3, .34)], .045, (.8, .8))
    k.line([(-.6, -.16), (-.46, -.5), (0, -.7), (.46, -.5), (.6, -.16)], .05, (.4, .4))
    for s in (-1, 1):
        k.solid([(s * .62, -.02), (s * .74, -.28), (s * .47, -.24)])
    k.line([(.1, .66), (.34, .5), (.1, .2), (-.18, -.05), (.12, -.3), (.3, -.42)], .02)


def _ship(k):
    hull = [(-.66, -.2), (-.5, -.5), (0, -.56), (.5, -.5), (.7, -.12), (.3, -.24), (-.3, -.25)]
    k.wash(hull, 100)
    k.line(hull, .034, closed=True, smooth=False)
    k.line([(-.02, -.25), (-.02, .78)], .03, (1, 1))
    for s, top in ((-1, .62), (1, .7)):
        sail = [(s * .06, top), (s * .4, .3), (s * .5, -.08), (s * .06, -.1)]
        k.wash(sail, 60)
        k.line([sail[0], sail[1], sail[2]], .026)
        k.line([sail[2], sail[3]], .024)
    k.solid([(-.02, .78), (.24, .72), (-.02, .66)])
    for y in (-.66, -.78):
        k.line([(-.76, y), (-.55, y + .07), (-.35, y), (-.15, y + .07), (.05, y), (.25, y + .07), (.45, y), (.7, y + .06)], .02)


def _shell(k):
    rim = [(-.1, -.5), (-.5, -.1), (-.62, .24), (-.36, .52), (0, .62), (.36, .52), (.62, .24), (.5, -.1), (.1, -.5)]
    k.wash(rim, 70)
    k.line(rim, .034)
    for i in range(-3, 4):
        a = i * .27
        k.line([(i * .02, -.48), (math.sin(a) * .5, .02 + math.cos(a) * .1), (math.sin(a) * .72, -.1 + math.cos(a) * .7)], .02)
    k.line([(-.26, -.44), (-.22, -.64), (.22, -.64), (.26, -.44), (0, -.5), (-.26, -.44)], .03)


def _starfish(k):
    pts = []
    for i in range(10):
        a = TAU / 4 + i * TAU / 10
        r = .74 if i % 2 == 0 else .27
        pts.append((r * math.cos(a), r * math.sin(a) - .03))
    k.wash(pts, 85)
    k.line(pts, .036, closed=True)
    for i in range(5):
        a = TAU / 4 + i * TAU / 5
        for r in (.14, .27, .4, .52):
            k.dot(r * math.cos(a), r * math.sin(a) - .03, .022)


def _crab(k):
    body = [(-.42, .06), (-.24, .26), (.24, .26), (.42, .06), (.26, -.2), (-.26, -.2)]
    k.wash(body, 95)
    k.line(body, .034, closed=True)
    for s in (-1, 1):
        k.line([(s * .1, .25), (s * .12, .42)], .022)
        k.dot(s * .12, .45, .04)
        k.line([(s * .4, .1), (s * .62, .2), (s * .6, .44)], .034)
        k.line([(s * .6, .42), (s * .4, .58), (s * .5, .8), (s * .56, .6), (s * .74, .78), (s * .76, .54), (s * .6, .42)], .03)
        for i in range(3):
            k.line([(s * (.38 - i * .06), -.02 - i * .08), (s * (.66 - i * .08), -.06 - i * .16), (s * (.74 - i * .12), -.32 - i * .14)], .026, (.9, .2))
    k.line([(-.12, -.04), (0, -.1), (.12, -.04)], .02)


def _seahorse(k):
    k.line([(.3, .5), (.08, .64), (-.12, .6), (-.16, .4), (.02, .22), (.1, -.02), (-.02, -.28), (-.1, -.5), (.04, -.68), (.24, -.62), (.24, -.44), (.12, -.44)], .13, (.35, .12), tone=150)
    k.line([(.42, .44), (.24, .54), (.06, .7), (-.14, .64), (-.2, .42), (-.12, .22), (-.16, 0), (-.16, -.28), (-.18, -.5), (-.02, -.76), (.28, -.7), (.32, -.44)], .024)
    k.line([(.42, .44), (.4, .36), (.2, .38), (.06, .3), (.2, .08), (.2, -.12), (.08, -.32), (.04, -.5), (.12, -.56)], .024)
    k.dot(.08, .54, .03)
    k.line([(-.02, .7), (-.08, .84), (.04, .78), (.08, .88), (.14, .72)], .02)
    k.line([(-.15, .16), (-.36, .12), (-.4, -.08), (-.17, -.1)], .022)
    for i in range(6):
        y = .16 - i * .1
        k.line([(-.12 + (i > 2) * .02, y), (.04, y - .03), (.18 - i * .025, y)], .013)


def _jelly(k):
    bell = [(-.5, .1), (-.42, .5), (0, .74), (.42, .5), (.5, .1), (.3, .18), (.15, .08), (0, .17), (-.15, .08), (-.3, .18)]
    k.wash(bell, 75)
    k.line(bell, .034, closed=True)
    for i, x in enumerate((-.38, -.2, 0, .2, .38)):
        s = 1 if i % 2 else -1
        k.line([(x, .1), (x + s * .07, -.14), (x - s * .05, -.38), (x + s * .06, -.62), (x, -.8)], .028, (.9, .15))
    k.line([(-.24, .5), (0, .6), (.24, .5)], .018)


def _tree(k):
    for y, w in ((.3, .26), (.0, .4), (-.34, .54)):
        k.wash([(-w, y - .12), (0, y + .42), (w, y - .12), (0, y - .04)], 85, False)
        k.line([(0, y + .42), (-w * .5, y + .1), (-w, y - .12), (-w * .5, y - .06), (0, y - .05), (w * .5, y - .06), (w, y - .12), (w * .5, y + .1), (0, y + .42)], .028)
    k.line([(0, -.4), (0, -.66)], .06, (1, 1))
    k.line([(-.24, -.68), (.24, -.68)], .035)
    s = [(math.cos(TAU / 4 + i * TAU / 10) * (.12 if i % 2 == 0 else .05), .82 + math.sin(TAU / 4 + i * TAU / 10) * (.12 if i % 2 == 0 else .05)) for i in range(10)]
    k.solid(s)
    for x, y in ((-.14, .3), (.14, .22), (-.24, -.02), (.05, .04), (.28, -.06), (-.32, -.36), (-.05, -.3), (.24, -.34)):
        k.dot(x, y, .03)


def _bell(k):
    body = [(-.52, -.36), (-.34, -.14), (-.3, .24), (0, .56), (.3, .24), (.34, -.14), (.52, -.36), (0, -.44)]
    k.wash(body, 80)
    k.line(body, .034, closed=True)
    k.line([(-.36, -.2), (0, -.27), (.36, -.2)], .022)
    k.dot(0, -.54, .08)
    k.ring(0, .64, .08, .028)
    for s in (-1, 1):
        k.line([(s * .05, .7), (s * .26, .9), (s * .46, .8), (s * .24, .66), (s * .05, .7)], .024)


def _lighthouse(k):
    tower = [(-.24, -.58), (-.14, .34), (.14, .34), (.24, -.58)]
    k.wash(tower, 50, False)
    k.line(tower, .032, smooth=False)
    for i in range(3):
        y0, y1 = -.5 + i * .3, -.36 + i * .3
        w = lambda y: .24 - (y + .58) * .109
        k.solid([(-w(y0), y0), (w(y0), y0), (w(y1), y1), (-w(y1), y1)], 215)
    k.solid([(-.2, .34), (.2, .34), (.2, .39), (-.2, .39)])
    k.line([(-.11, .4), (-.11, .58), (.11, .58), (.11, .4)], .024, smooth=False)
    k.solid([(-.16, .58), (0, .74), (.16, .58)])
    for s in (-1, 1):
        for a in (-.12, .0, .12):
            k.line([(s * .2, .49 + a * .3), (s * .72, .49 + a * 1.9)], .02, (.9, .2))
    k.line([(-.7, -.62), (-.4, -.54), (0, -.62), (.4, -.54), (.7, -.62)], .03)
    k.line([(-.5, -.76), (-.2, -.7), (.1, -.77), (.5, -.7)], .022)


def _angler(k):
    body = [(-.5, -.02), (-.36, .3), (.0, .42), (.36, .26), (.52, .0), (.34, -.3), (.0, -.46), (-.34, -.4), (-.52, -.24), (-.3, -.12)]
    k.wash(body, 105)
    k.line(body, .034, closed=True)
    k.line([(.5, .02), (.66, .22), (.84, .26), (.76, .0), (.84, -.24), (.66, -.2), (.5, -.04)], .028)
    k.line([(-.14, .4), (-.3, .68), (-.56, .74), (-.7, .56)], .024, (.9, .6))
    k.dot(-.72, .48, .075)
    for a in np.arange(8) * TAU / 8:
        k.line([(-.72 + .11 * math.cos(a), .48 + .11 * math.sin(a)), (-.72 + .19 * math.cos(a), .48 + .19 * math.sin(a))], .014)
    for i in range(5):
        x = -.47 + i * .065
        k.solid([(x, -.03 - i * .02), (x + .05, -.05 - i * .02), (x + .02, -.15 - i * .005)])
        k.solid([(x, -.25 - i * .005), (x + .05, -.25), (x + .02, -.16)])
    k.dot(-.2, .16, .05)
    k.line([(-.32, .26), (-.18, .24), (-.1, .18)], .022)
    k.line([(.08, -.02), (.26, .06), (.28, -.12), (.1, -.14)], .022)


def _flake(k):
    for i in range(6):
        a = TAU / 4 + i * TAU / 6
        c, s = math.cos(a), math.sin(a)
        k.line([(0, 0), (.78 * c, .78 * s)], .034, (1, .5))
        for r, w in ((.34, .2), (.54, .17)):
            for t in (-1, 1):
                b = a + t * .75
                k.line([(r * c, r * s), (r * c + w * math.cos(b), r * s + w * math.sin(b))], .026)
        k.dot(.8 * c, .8 * s, .035)
    k.ring(0, 0, .13, .024)


def _nautilus(k):
    t = np.linspace(0, 2.6 * TAU, 90)
    r = .052 * np.exp(.158 * t)
    k.line(np.stack([r * np.cos(-t) - .06, r * np.sin(-t) + .1], 1)[::1], .036, (.5, .9), smooth=False)
    for i in range(24, 88, 5):
        a, b = t[i], t[i] - TAU
        ra, rb = .052 * math.exp(.158 * a), .052 * math.exp(.158 * b)
        m = (a + b) / 2 + TAU / 2 - .2
        mid = ((ra + rb) / 2 * math.cos(-(a - .18)) - .06, (ra + rb) / 2 * math.sin(-(a - .18)) + .1)
        if a > 1.3 * TAU:
            k.line([(ra * math.cos(-a) - .06, ra * math.sin(-a) + .1), mid, (rb * math.cos(-b) - .06, rb * math.sin(-b) + .1)], .018)


MOTIFS = [_whale, _fish, _octopus, _anchor, _ship, _shell, _starfish, _crab,
          _seahorse, _jelly, _tree, _bell, _lighthouse, _angler, _flake, _nautilus]


def delft():
    """Sixteen hand-painted stove tiles, 4 x 4."""
    s = 512
    c_out, h_out = np.zeros((4 * s, 4 * s, 3)), np.zeros((4 * s, 4 * s))
    r = np.random.default_rng(17)
    yy, xx = np.mgrid[0:s, 0:s] / s * 2 - 1
    edge = np.minimum(1 - np.abs(xx), 1 - np.abs(yy))
    for n, motif in enumerate(MOTIFS):
        k = Ink(s, 3)
        motif(k)
        art = k.done()
        art = map_coordinates(art, [(yy / .66 + 1) * s / 2, (xx / .66 + 1) * s / 2], order=1, cval=0)
        c = Ink(s, 3)
        for sx in (-1, 1):
            for sy in (-1, 1):  # the little ox-head in each corner
                c.line([(sx * .93, sy * .62), (sx * .8, sy * .74), (sx * .86, sy * .84), (sx * .74, sy * .8), (sx * .62, sy * .93)], .035)
                c.line([(sx * .93, sy * .8), (sx * .8, sy * .8), (sx * .8, sy * .93)], .03)
                c.dot(sx * .68, sy * .68, .03)
        ink = np.maximum(art, c.done())
        blot = fbm(s, s, 9, 9, 300 + n, 4) * .5 + .5
        ink = gaussian_filter(ink, 1.1) * (.72 + .5 * blot)
        ink = np.clip(ink + gaussian_filter(ink, 6) * .16, 0, 1)
        glaze = mix(col("#e9ece6"), col("#f5f4ee"), fbm(s, s, 3, 3, 500 + n, 4) + .5) * (0.97 + 0.04 * r.random())
        blue = mix(col("#5d82c4"), col("#173a86"), ink)
        t = mix(glaze, blue, step(.03, .8, ink) * .96)
        craze = np.abs(noise(s, s, 11, 11, 700 + n))
        t = mix(t, col("#b9b7a8"), (1 - step(0, .012, craze)) * .16)
        grout = 1 - step(.012, .03, edge)
        t = mix(t, col("#b7b0a0"), grout)
        i, j = divmod(n, 4)
        c_out[i * s:(i + 1) * s, j * s:(j + 1) * s] = t
        h_out[i * s:(i + 1) * s, j * s:(j + 1) * s] = step(.0, .1, edge) * 6 + fbm(s, s, 4, 4, 900 + n, 3) * 1.6
    save("delft_c", c_out, 90)
    save("delft_n", normals(gaussian_filter(h_out, 1.5), .35), 84)


def gold_on(name, paint, gold, ink, seed, rough, height=.35, quality=88):
    """Paint with gold leaf pressed into it. Blue of the _r map is the metal."""
    h, w = ink.shape
    cloud = fbm(h, w, 4, 4, seed, 5) * .5 + .5
    fine = fbm(h, w, 64, 64, seed + 3, 3) * .5 + .5
    base = mix(col(paint[0]), col(paint[1]), cloud * .8 + fine * .2)
    worn = np.clip(ink * step(.12, .34, fbm(h, w, 24, 24, seed + 8, 4) * .5 + .58), 0, 1)
    leaf = mix(col(gold[0]), col(gold[1]), fbm(h, w, 12, 12, seed + 9, 4) * .5 + .5)
    save(name + "_c", mix(base, leaf, worn), quality)
    dull, shiny = rough[0] + (fine - .5) * .12, rough[1] + (cloud - .5) * .2
    r = dull + (shiny - dull) * worn
    save(name + "_r", np.stack([np.zeros_like(r), r, worn * .85], -1), 80)
    save(name + "_n", normals(gaussian_filter(worn * height * 3 + fine * .5, .8, mode="wrap"), .5), 80)
    return worn


def wallpaper():
    """Two seahorses either side of a small tree, half-dropped like a damask."""
    s = 1024
    k = Ink(s, 3)

    def place(fn, x, y, size, flip=1):
        part = Ink(s, 1)
        line, wash, solid, dot, ring = Ink.line, Ink.wash, Ink.solid, Ink.dot, Ink.ring
        tf = lambda p: np.asarray(p, float) * (size * flip, size) + (x, y)

        class Placed:
            def line(self, pts, width=.03, *a, **kw): line(k, tf(pts), width * size * 1.25, *a, **kw)
            def wash(self, pts, tone=0, smooth=True): pass
            def solid(self, pts, tone=255, smooth=False): solid(k, tf(pts), 255, smooth)
            def dot(self, px, py, r, tone=255): dot(k, px * size * flip + x, py * size + y, r * size)
            def ring(self, px, py, r, width=.03, tone=255): ring(k, px * size * flip + x, py * size + y, r * size, width * size * 1.25)
        fn(Placed())

    for cx, cy in ((-.5, 0), (.5, 1), (.5, -1)):
        place(_tree, cx, cy + .06, .33)
        for f in (-1, 1):
            place(_seahorse, cx + f * .3, cy - .02, .3, -f)
            # Kelp scrolls that close the frame around each group.
            stem = np.array([(0, -.42), (.2, -.46), (.4, -.34), (.49, -.1), (.46, .14), (.33, .34), (.12, .44), (0, .56)]) * (f, 1) + (cx, cy)
            k.line(stem, .018, (.6, .6))
            c = curve(stem, 28)
            for i in range(14, len(c) - 14, 17):
                d = c[i + 1] - c[i - 1]
                d = d / np.hypot(*d)
                n = np.array([d[1], -d[0]]) * f
                for side in (-1, 1):
                    b = c[i] + d * .035 + n * side * .045
                    e = c[i] + d * .085 + n * side * .05
                    k.solid(curve([c[i], b, e, c[i] + d * .05 + n * side * .012], 8, True))
        place(_shell, cx, cy - .47, .085)
        k.dot(cx, cy + .6, .018)
    # What drifts through the gaps between the wreaths.
    for cx, cy in ((.5, .02), (-.5, 1.02), (-.5, -.98)):
        place(_flake, cx, cy, .15)
        for f in (-1, 1):
            place(_fish, cx + f * .27, cy + .02, .085, -f)
            k.dot(cx + f * .13, cy + .17, .012)
            k.dot(cx + f * .13, cy - .15, .012)
    im = k.done()
    # The half drop makes the pattern repeat; fold what crossed the edge back in.
    gold_on("wallpaper", ("#08262c", "#0d3339"), ("#a97f3c", "#dcb469"), im, 71, (.78, .36))


def vault():
    """Midnight-blue ceiling with sea stars in gold leaf."""
    s = 1024
    r = np.random.default_rng(9)
    pts = []
    while len(pts) < 34:
        p = r.random(2)
        if all(min(abs(p[0] - q[0]), 1 - abs(p[0] - q[0])) ** 2 + min(abs(p[1] - q[1]), 1 - abs(p[1] - q[1])) ** 2 > .105 ** 2 for q in pts):
            pts.append(p)

    def draw(d, ss):
        for x, y in pts:
            size = r.choice([.012, .016, .024, .032], p=[.4, .3, .2, .1])
            a0 = r.random() * TAU
            for ox in (-1, 0, 1):
                for oy in (-1, 0, 1):
                    star = []
                    for i in range(50):
                        a = i * TAU / 50
                        rad = .42 + .58 * (abs(math.cos(a * 2.5)) ** 2.2)
                        star.append(((x + ox + size * rad * math.cos(a + a0)) * s * ss, (y + oy + size * rad * math.sin(a + a0)) * s * ss))
                    d.polygon(star, fill=255)

    ink = coverage((s, s), draw, 4)
    worn = gold_on("vault", ("#0c1b45", "#142c63"), ("#c99a45", "#f0cd7c"), ink, 45, (.7, .3))
    save("vault_e", worn, 80)


# ------------------------------------------------------------------ textiles

def art(text):
    rows = [r.strip() for r in text.strip().splitlines()]
    w = max(map(len, rows))
    return np.array([[ch != "." for ch in r.ljust(w, ".")] for r in rows])


TREE = art("""
......#......
.....###.....
......#......
.....###.....
....#####....
...#######...
.....###.....
....#####....
...#######...
..#########..
....#####....
...#######...
..#########..
.###########.
......#......
......#......
....#####....""")
FISH = art("""
....#####......#
..#########...##
.##.########.###
.###############
.############.##
..#########...##
....#####......#""")
ANCHOR = art("""
.....###.....
.....#.#.....
.....###.....
......#......
..#########..
......#......
......#......
......#......
#.....#.....#
##....#....##
###...#...###
.###..#..###.
..#########..
....#####....
......#......""")
# Half reindeer, half fish. The hotel insists that they exist.
SEADEER = art("""
.#..#...#..#...............
.##.#...#.##...............
..#.##.##.#................
..#####.###..........#...#.
....##.##...........##..##.
.....###............###.##.
...######............####..
.########.............##...
##########............##...
.###.######..........###...
......######........###....
......#######......####....
......##################...
......#################....
.......###############.....
......##############.......
.....###.#######...........
....##...##..###...........
...##....#.....##..........
...#....##......#..........
..##....#.......##.........""")
ANGLER = art("""
.....###...........
...##...##.........
..#.......##.......
.##.........##.....
.##......######....
.......#########..#
......###.#######.##
.....#############.#
....#.#.#.#########.
....##############.#
....#.#.#########.##
......##########..#
.........#####.....""")


def rose(n=8):
    """The eight-petalled rose of Nordic knitting."""
    a = np.arange(-n + 1, n)
    x, y = np.abs(np.meshgrid(a, a))
    big, small = np.maximum(x, y), np.minimum(x, y)
    return (small >= 1) & (small <= big - 1) & (big + small <= n)


def stamp(grid, motif, cy, cx, flip=False):
    m = motif[:, ::-1] if flip else motif
    h, w = m.shape
    for i in range(h):
        for j in range(w):
            if m[i, j]:
                grid[(cy - h // 2 + i) % grid.shape[0], (cx - w // 2 + j) % grid.shape[1]] = True


def knit(name, pattern, colours, stitch=(8, 10), seed=3, quality=88):
    """Turns a pattern chart into stocking stitch, one V per square."""
    sx, sy = stitch
    gh, gw = pattern.shape
    h, w = gh * sy, gw * sx
    y, x = np.mgrid[0:h, 0:w].astype(float)
    fx = (x / sx) % 1 - .5
    slope = np.abs(fx) * 1.15
    row = y / sy + slope  # each stitch leans outwards from its centre
    gy = np.floor(row).astype(int) % gh
    gx = (x // sx).astype(int)
    fy = row % 1
    leg = np.abs(np.abs(fx) - .25) / .25
    bump = np.sqrt(np.clip(1 - leg ** 2, 0, 1)) * np.sqrt(np.clip(1 - (np.abs(fy - .5) / .56) ** 4, 0, 1))
    twist = .5 + .5 * np.sin((fy * 2.0 + np.abs(fx) * 2.4) * TAU)
    r = np.random.default_rng(seed)
    jitter = r.random((gh, gw))[gy, gx]
    fuzz = fbm(h, w, h // 6, w // 6, seed, 2) * .5 + .5
    base = np.array([col(c) for c in colours])[pattern[gy, gx].astype(int)]
    c = base * (.50 + .52 * bump + .07 * twist)[..., None] * (.93 + .1 * jitter + .08 * (fuzz - .5))[..., None]
    save(name + "_c", c, quality)
    save(name + "_n", normals(gaussian_filter(bump * 2.4 + twist * bump * .3 + fuzz * .2, .8, mode="wrap"), .55), 82)


def blanket():
    g = np.zeros((128, 128), int)
    red = np.zeros_like(g, bool)
    for cx in range(16, 128, 32):
        stamp(red, rose(8), 14, cx)
        stamp(red, art("..#..\n.###.\n##.##\n.###.\n..#.."), 14, cx + 16)
    for cx, flip in ((20, False), (84, False)):
        stamp(red, SEADEER, 45, cx, flip)
        stamp(red, TREE, 45, cx + 31)
    for cx in range(12, 128, 32):
        stamp(red, ANGLER, 78, cx + 4)
        stamp(red, art(".#.\n###\n.#."), 78, cx + 19)
    for cx in range(16, 128, 32):
        stamp(red, ANCHOR, 107, cx)
        stamp(red, FISH, 107, cx + 16, True)
    for y in (0, 1, 27, 28, 62, 63, 92, 93, 121, 122):
        red[y] = True
    for y in (3, 25, 30, 60, 65, 90, 95, 119, 124):
        red[y, ::2] = True
    g[red] = 1
    knit("blanket", g, ("#8e1b1c", "#efe3cc"), (8, 8))


def stocking():
    g = np.zeros((64, 48), int)
    m = np.zeros_like(g, bool)
    stamp(m, rose(7), 12, 12)
    stamp(m, rose(7), 12, 36)
    stamp(m, FISH, 34, 12)
    stamp(m, FISH, 34, 36, True)
    stamp(m, ANCHOR, 52, 12)
    stamp(m, TREE[:15], 52, 36)
    m[24, ::2] = m[26, ::2] = m[42, ::2] = m[62, ::2] = True
    m[25] = m[63] = True
    g[m] = 1
    knit("stocking", g, ("#174a44", "#efe3cc"), (10, 10), 8)


def rug():
    """A flat-woven rug, 1.9 x 3.2 m, one square per knot."""
    gw, gh = 192, 320
    g = np.zeros((gh, gw), int)  # palette index
    pal = ["#14233f", "#8f1f1d", "#e8d8b4", "#c08a3a", "#2f6a68", "#0d1629"]
    y, x = np.mgrid[0:gh, 0:gw]
    d = np.minimum(np.minimum(x, gw - 1 - x), np.minimum(y, gh - 1 - y))
    g[:] = 0
    g[d < 30] = 1
    for a, b, c in ((0, 3, 5), (3, 5, 3), (5, 6, 5), (24, 25, 5), (25, 28, 2), (28, 30, 5), (30, 31, 3)):
        g[(d >= a) & (d < b)] = c
    # A wave of teeth along the inner and outer edge of the border.
    along = np.where(np.minimum(x, gw - 1 - x) < np.minimum(y, gh - 1 - y), y, x)
    tooth = np.abs((along % 8) - 4)
    g[(d >= 6) & (d < 6 + tooth) & (d < 10)] = 5
    g[(d < 24) & (d >= 24 - tooth) & (d >= 20)] = 5

    def put(motif, cy, cx, colour, turn=0, flip=False):
        m = np.rot90(motif[:, ::-1] if flip else motif, turn)
        h, w = m.shape
        t, l = cy - h // 2, cx - w // 2
        g[t:t + h, l:l + w][m] = colour

    small = [FISH, ANCHOR, FISH, TREE]
    for i, cy in enumerate(range(48, gh - 40, 28)):
        put(small[i % 4][:, :], cy, 15, 2 if i % 2 else 3, 1)
        put(small[i % 4][:, :], cy, gw - 16, 2 if i % 2 else 3, 3)
    for i, cx in enumerate(range(42, gw - 36, 27)):
        put(small[i % 4], 15, cx, 2 if i % 2 else 3, 2)
        put(small[i % 4], gh - 16, cx, 2 if i % 2 else 3)
    for cy in (15, gh - 16):
        for cx in (15, gw - 16):
            put(rose(7), cy, cx, 2)

    # The field: a compass rose, with the shoal swimming around it.
    cy, cx = gh // 2, gw // 2
    dx, dy = np.abs(x - cx + .5), np.abs(y - cy + .5)
    ring = np.hypot(dx, dy)
    g[(ring > 47) & (ring < 50)] = 3
    g[(ring > 51) & (ring < 52)] = 2
    for r_out, r_in, diag, colour in ((44, 9, True, 4), (56, 8, False, 2)):
        ang = np.arctan2(dy, dx)
        if diag:
            ang = np.abs(ang - TAU / 8)
        else:
            ang = np.minimum(ang, TAU / 4 - ang)
        k = r_in / np.maximum(np.sin(np.arctan(r_in / (r_out - 0)) + ang), 1e-3)
        reach = 1 / (np.cos(ang) / r_out + np.sin(ang) / r_in)
        inside = ring < reach
        g[inside] = colour
        half = (x - cx + .5) * (1 if not diag else 1) * (y - cy + .5) > 0
        g[inside & half] = 3 if not diag else 0 if False else (1 if diag else 3)
    g[ring < 7] = 1
    g[ring < 4] = 2
    for s in (-1, 1):
        put(SEADEER, cy + s * 96, cx - 22, 2, 0, False)
        put(SEADEER, cy + s * 96, cx + 22, 2, 0, True)
        put(TREE, cy + s * 96, cx, 4)
        put(rose(8), cy + s * 72, cx - 44, 3)
        put(rose(8), cy + s * 72, cx + 44, 3)
        put(ANGLER, cy + s * 118, cx - 34, 3, 0, False)
        put(ANGLER, cy + s * 118, cx + 34, 3, 0, True)
        put(rose(6), cy + s * 118, cx, 2)
        for t in (-1, 1):
            put(FISH, cy + s * 44, cx + t * 52, 2, 0, t < 0)
            put(FISH, cy + s * 20, cx + t * 60, 4, 0, t < 0)
    k = 8
    c = np.array([col(p) for p in pal])[np.kron(g, np.ones((k, k), int))]
    h, w = c.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.random.default_rng(4)
    weft = np.sqrt(np.clip(1 - (((yy % 8) - 3.5) / 4.2) ** 2, 0, 1))
    warp = .5 + .5 * np.cos((xx / 8 + (yy // 8) * .5) * TAU)
    height = weft * (.6 + .4 * warp)
    abrash = np.repeat(gaussian_filter(r.random(gh), 2, mode="wrap"), k)[:, None]  # uneven dye, row by row
    wool = fbm(h, w, h // 8, w // 32, 12, 3) * .5 + .5
    c = c * (.62 + .36 * height + .12 * (wool - .5))[..., None] * (.86 + .3 * abrash)[..., None]
    save("rug_c", c, 88)
    save("rug_n", normals(gaussian_filter(height * 1.8 + wool * .5, .7, mode="wrap"), .5), 80)


def linen():
    s = 512
    y, x = np.mgrid[0:s, 0:s]
    a = np.sin(x / 8 * TAU) * .5 + .5
    b = np.sin(y / 8 * TAU) * .5 + .5
    over = ((x // 8 + y // 8) % 2) == 0
    t = np.where(over, a, b) * (.8 + .4 * np.where(over, fbm(s, s, 64, 4, 3, 2), fbm(s, s, 4, 64, 5, 2)))
    save("linen_n", normals(gaussian_filter(t + fbm(s, s, 32, 32, 8, 3) * .5, .8, mode="wrap"), .45), 82)


def velvet():
    s = 512
    n = fbm(s, s, 5, 5, 3, 6, .62)
    save("velvet_n", normals(gaussian_filter(n * 5 + fbm(s, s, 128, 128, 4, 2), .8, mode="wrap"), .35), 80)


def leather():
    s = 512
    r = np.random.default_rng(6)
    p = r.random((420, 2))
    from scipy.spatial import cKDTree
    q = np.concatenate([p + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
    y, x = np.mgrid[0:s, 0:s] / s
    d, _ = cKDTree(q).query(np.stack([y, x], -1).reshape(-1, 2), k=2)
    crease = (d[:, 1] - d[:, 0]).reshape(s, s) * s
    h = step(0, 5, crease) * 1.4 + fbm(s, s, 32, 32, 2, 3) * .8
    save("leather_n", normals(gaussian_filter(h, .8, mode="wrap"), .5), 82)


def smudge():
    """How fingerprints, polish and hairline scratches change a shiny surface (green)."""
    s = 1024
    cloud = fbm(s, s, 4, 4, 91, 6) * .5 + .5
    patch = step(.45, .75, fbm(s, s, 9, 9, 97, 4) * .5 + .5)

    r = np.random.default_rng(12)
    def draw(d, ss):
        for _ in range(520):
            x, y, a, l = r.random() * s, r.random() * s, r.random() * TAU, r.random() ** 2 * 130 + 14
            for ox in (-s, 0, s):
                for oy in (-s, 0, s):
                    d.line([((x + ox) * ss, (y + oy) * ss), ((x + ox + l * math.cos(a)) * ss, (y + oy + l * math.sin(a)) * ss)], fill=int(40 + 190 * r.random()), width=1)
    scratch = coverage((s, s), draw, 2)
    save("smudge_r", np.clip(.42 + .34 * (cloud - .5) + .18 * patch + .5 * scratch, 0, 1), 82)


def wrap_papers():
    s = 512
    y, x = np.mgrid[0:s, 0:s] / s
    fibre = fbm(s, s, 40, 40, 2, 3)[..., None] * .05 + 1
    # red with gold fish
    k = Ink(s, 3)
    for i in range(3):
        for j in range(3):
            ox, oy = -1 + (i + .5 + (j % 2) * .5) * 2 / 3, -1 + (j + .5) * 2 / 3
            for wrap in (0, -2, 2):
                f = curve(np.array([(-.7, 0), (-.4, .26), (0, .32), (.36, .12), (.5, 0), (.78, .3), (.72, 0), (.78, -.3), (.5, 0), (.36, -.12), (0, -.32), (-.4, -.26)]) * .2 * (1 if j % 2 else -1, 1) + (ox + wrap, oy), 10, True)
                k.solid(f)
    save("wrap_fish_c", mix(col("#9c1a1c"), col("#e3b661"), k.done()) * fibre, 86)
    # cream with green stripes
    d = ((x + y) * 6) % 1
    t = step(.0, .02, d) * (1 - step(.48, .5, d)) + step(.62, .64, d) * (1 - step(.70, .72, d))
    save("wrap_stripe_c", mix(col("#ece1c8"), col("#1f5a47"), t) * fibre, 86)
    # midnight blue with snow
    r = np.random.default_rng(8)
    def flakes(d, ss):
        for _ in range(26):
            cx, cy, rad = r.random() * s, r.random() * s, 8 + r.random() * 18
            for ox in (-s, 0, s):
                for oy in (-s, 0, s):
                    for a in range(6):
                        b = a * TAU / 6
                        p = ((cx + ox) * ss, (cy + oy) * ss)
                        q = ((cx + ox + rad * math.cos(b)) * ss, (cy + oy + rad * math.sin(b)) * ss)
                        d.line([p, q], fill=255, width=int(2.4 * ss))
                        for sgn in (-1, 1):
                            m = ((p[0] + 2 * q[0]) / 3, (p[1] + 2 * q[1]) / 3)
                            d.line([m, (m[0] + rad * .32 * ss * math.cos(b + sgn), m[1] + rad * .32 * ss * math.sin(b + sgn))], fill=255, width=int(1.8 * ss))
    save("wrap_snow_c", mix(col("#16294d"), col("#e8edf2"), coverage((s, s), flakes, 3)) * fibre, 86)


def flakes_and_glows():
    """Soft round sprites for snow, bulbs and bubbles, stored as four quarters."""
    s = 128
    y, x = np.mgrid[0:s, 0:s] / (s - 1) * 2 - 1
    r = np.hypot(x, y)
    a = np.arctan2(y, x)
    lump = .72 + .16 * np.sin(a * 3 + 1) + .1 * np.sin(a * 5 + 2) + .06 * np.sin(a * 9)
    flake = step(1, .0, r / lump) * (.75 + .5 * fbm(s, s, 5, 5, 4, 3))
    glow = np.clip(1 - r, 0, 1) ** 2.6
    rim = step(.62, .86, r) * (1 - step(.88, .96, r))
    spark = np.exp(-((x + .34) ** 2 + (y + .36) ** 2) / .018)
    bubble = np.clip(rim * (.55 + .45 * np.sin(a - .8) ** 2) + spark + .06 * (r < .92), 0, 1)
    core = np.clip(1 - r * 1.05, 0, 1) ** .8
    save("sprites", np.block([[flake, glow], [bubble, core]]), 92)


def caustics():
    """Light folded by waves. Rays through a tiling water surface are gathered on the floor."""
    s, over = 512, 5
    n = s * over
    h = np.zeros((s, s))
    r = np.random.default_rng(21)
    y, x = np.mgrid[0:s, 0:s] / s * TAU
    for _ in range(46):
        kx, ky = r.integers(-6, 7, 2)
        k = math.hypot(kx, ky)
        if k < 1.5:
            continue
        h += np.sin(kx * x + ky * y + r.random() * TAU) / k ** 1.35
    h /= h.std()
    fine = map_coordinates(h, np.mgrid[0:n, 0:n] / over, order=3, mode="grid-wrap")
    gy = (np.roll(fine, -1, 0) - np.roll(fine, 1, 0)) * n / 2
    gx = (np.roll(fine, -1, 1) - np.roll(fine, 1, 1)) * n / 2
    yy, xx = np.mgrid[0:n, 0:n]
    k = .0042
    ty = ((yy / n + gy * k / TAU) % 1 * s).astype(int) % s
    tx = ((xx / n + gx * k / TAU) % 1 * s).astype(int) % s
    light = np.bincount((ty * s + tx).ravel(), minlength=s * s).reshape(s, s) / over ** 2
    light = gaussian_filter(light, .9, mode="wrap")
    save("caustics", np.clip(light / 5.5, 0, 1) ** .62, 90)


ALL = dict(walnut=walnut, floor=floor, delft=delft, wallpaper=wallpaper, vault=vault, blanket=blanket,
           stocking=stocking, rug=rug, linen=linen, velvet=velvet, leather=leather, smudge=smudge,
           wrap_papers=wrap_papers, sprites=flakes_and_glows, caustics=caustics)


def _run(name):
    ALL[name]()
    return name


if __name__ == "__main__":
    names = sys.argv[1:] or list(ALL)
    with Pool(min(4, len(names))) as pool:
        for done in pool.imap_unordered(_run, names):
            print("painted", done, flush=True)
