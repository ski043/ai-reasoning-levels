"""Textures of the fixtures module: worn glaze (glossy things) and the braid of cloth-covered wire.

.dev/Blender.app/Contents/Resources/5.3/python/bin/python3.13 tools/textures/make_fixtures.py
"""
import os, types
import numpy as np

# The helpers of make_tiles.py, without running its main().
HERE = os.path.dirname(os.path.abspath(__file__))
t = types.ModuleType("tiles")
t.__file__ = os.path.join(HERE, "make_tiles.py")
exec(open(t.__file__).read().rsplit("main()", 1)[0], t.__dict__)


def scratches(n, seed, count, lmin, lmax, width):
    """Fine curved scratches on a tile, 0..1."""
    rng = np.random.default_rng(seed)
    out = np.zeros((n, n))
    for _ in range(count):
        length = rng.uniform(lmin, lmax) ** 1.5
        a, bend, x, y = rng.uniform(0, 2 * np.pi), rng.normal(0, 1.2), rng.uniform(0, n), rng.uniform(0, n)
        s = np.linspace(0, 1, int(length * n * 1.5) + 2)
        ang = a + bend * s
        px, py = x + np.cumsum(np.cos(ang)) / 1.5, y + np.cumsum(np.sin(ang)) / 1.5
        depth = rng.uniform(0.25, 1.0) * np.sin(np.pi * s) ** 0.5
        w = rng.uniform(0.5, width)
        for dx in range(-2, 3):
            for dy in range(-2, 3):
                ix, iy = np.floor(px).astype(int) + dx, np.floor(py).astype(int) + dy
                d = np.hypot(ix + 0.5 - px, iy + 0.5 - py)
                v = depth * np.clip(1.2 - d / w, 0, 1)
                np.maximum.at(out, (iy % n, ix % n), v)
    return out


def glaze():
    n = t.N
    s = scratches(n, 4, 150, 0.05, 0.42, 1.1)
    smudge = t.noise(71, 260, 260, 2) * 0.5 + 0.5
    haze = t.smooth(smudge, 0.4, 1.6)
    t.save("fixtures_glaze_r", 0.155 + haze * 0.10 + s * 0.26 + np.abs(t.noise(72, 6, 6, 1)) * 0.008)
    t.save("fixtures_glaze_n", t.normal(-s * 0.55 + t.noise(73, 240, 240, 2) * 0.9, 0.5))


def braid():
    """Diamond braid of a cloth-covered wire: x runs along the wire, y around it."""
    n = 512
    y, x = np.mgrid[0:n, 0:n] / n
    k = 6  # threads in each direction around the wire
    a, b = (x * k + y * k), (x * k - y * k)
    ia, ib = np.floor(a), np.floor(b)
    fa, fb = a - ia, b - ib
    over = (ia + ib) % 2 == 0
    across = np.where(over, fa, fb)       # position across the visible thread
    along = np.where(over, fb, fa)
    h = np.sqrt(np.clip(1 - (across * 2 - 1) ** 2, 0, 1)) * (0.55 + 0.45 * np.sin(np.pi * along))
    fibre = 0.5 + 0.5 * np.sin((across * 5 + along * 1.5) * 2 * np.pi)
    red = np.where(over, ia % k == 0, ib % k == 3)
    base = np.where(red[..., None], t.col("#8d1f1c"), t.col("#cfb68a"))
    c = base * (0.42 + 0.62 * h)[..., None] * (0.88 + 0.12 * fibre)[..., None]
    t.save("fixtures_braid_c", c)
    t.save("fixtures_braid_r", 0.86 + 0.1 * (1 - h))
    t.save("fixtures_braid_n", t.normal(h + fibre * 0.06, 7.0))


glaze()
braid()
