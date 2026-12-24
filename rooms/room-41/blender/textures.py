"""Every texture in the room, synthesised from noise with numpy. Tiles are seamless.

Run:  python blender/textures.py [name ...]
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "room", "tex")
N = 1024
rng = np.random.default_rng(1897)
V, U = np.mgrid[0:N, 0:N] / N


def spectral(beta=2.0, sx=1.0, sy=1.0, n=N, lo=0.0, hi=1e9):
    """Seamless noise: random phases under a 1/f^beta spectrum. sx/sy stretch it along u/v."""
    fx = np.fft.fftfreq(n) * n * sx
    fy = np.fft.fftfreq(n) * n * sy
    f = np.sqrt(fx[None, :] ** 2 + fy[:, None] ** 2)
    f[0, 0] = 1
    amp = f ** (-beta / 2) * ((f >= lo) & (f <= hi))
    amp[0, 0] = 0
    out = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * amp).real
    return (out - out.mean()) / out.std()


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ramp(x, stops):
    xs = [s[0] for s in stops]
    return np.stack([np.interp(x, xs, [s[1][c] for s in stops]) for c in range(3)], -1)


def normal_map(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(height)], -1)  # +Y up, image rows run downwards
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5


def save(name, img, quality=88):
    a = np.clip(img, 0, 1)
    a = (a * 255 + 0.5).astype(np.uint8)
    if a.ndim == 2:
        a = np.stack([a] * 3, -1)
    path = os.path.join(OUT, name + ".webp")
    Image.fromarray(a).save(path, quality=quality, method=6)
    print(f"{name:16s} {a.shape[1]}x{a.shape[0]} {os.path.getsize(path) // 1024} KB")


def roll2(a, du, dv):
    return np.roll(np.roll(a, int(du * N), 1), int(dv * N), 0)


def wood_fields():
    """Grain runs along u."""
    warp = spectral(3.2, sx=5.0, sy=1.0) * 0.16 + spectral(2.4, sx=9.0, sy=1.0) * 0.03
    rings = (V * 7 + warp * 7) % 1.0
    rings = np.where(rings < 0.82, rings / 0.82, (1 - rings) / 0.18)  # slow build, quick fall: early/late wood
    fibre = spectral(1.0, sx=26.0, sy=1.0, lo=20)
    pores = smooth(1.35, 2.3, spectral(0.7, sx=16.0, sy=1.0, lo=60))
    figure = spectral(2.6, sx=1.0, sy=2.2, hi=24)
    return rings, fibre, pores, figure


def walnut():
    rings, fibre, pores, figure = wood_fields()
    t = 0.42 * rings + 0.07 * fibre + 0.11 * figure + 0.22
    col = ramp(t, [(0.0, (0.40, 0.255, 0.155)), (0.35, (0.315, 0.185, 0.108)), (0.65, (0.225, 0.125, 0.072)), (1.0, (0.12, 0.066, 0.04))])
    col *= (1 - 0.55 * pores)[..., None]
    save("walnut_c", col)
    height = -rings * 0.25 - pores * 1.1 + fibre * 0.16
    save("walnut_n", normal_map(height, 0.55))
    save("walnut_r", 0.40 + 0.10 * rings + 0.25 * pores + 0.05 * figure)


def floor():
    """Eight boards to the tile (tile = 1.6 m, boards 20 cm), joints staggered."""
    rings, fibre, pores, figure = wood_fields()
    col = np.zeros((N, N, 3)); hgt = np.zeros((N, N)); rgh = np.zeros((N, N))
    boards = 8
    for b in range(boards):
        rows = slice(b * N // boards, (b + 1) * N // boards)
        joint = [0.12, 0.62, 0.37, 0.87, 0.24, 0.74, 0.49, 0.99][b]
        for half in range(2):
            du, dv = rng.random(2)
            r, f, p, g = (roll2(x, du, dv)[rows] for x in (rings, fibre, pores, figure))
            tone = rng.uniform(-0.13, 0.13)
            t = 0.40 * r + 0.06 * f + 0.12 * g + 0.26 + tone
            c = ramp(t, [(0.0, (0.355, 0.235, 0.15)), (0.4, (0.25, 0.155, 0.098)), (0.7, (0.165, 0.10, 0.066)), (1.0, (0.09, 0.056, 0.04))])
            c *= (1 - 0.5 * p)[..., None]
            span = ((U[rows] - joint - half * 0.5) % 1.0) < 0.5
            col[rows][span] = c[span]
            h = -r * 0.22 - p * 0.9 + f * 0.14 + rng.uniform(-0.5, 0.5)
            hgt[rows][span] = h[span]
            rgh[rows][span] = (0.30 + 0.08 * r + 0.25 * p + 0.06 * g)[span]
        v = (V[rows] * boards) % 1.0
        edge = np.minimum(v, 1 - v) * (1.6 / boards)
        ends = np.minimum((U[rows] - joint) % 0.5, 0.5 - (U[rows] - joint) % 0.5) * 1.6
        gap = 1 - smooth(0.0012, 0.0042, np.minimum(edge, ends))
        col[rows] *= (1 - 0.86 * gap)[..., None]
        hgt[rows] -= gap * 6
        rgh[rows] += gap * 0.4
        # Copper boat nails, two at each end of a board.
        for half in range(2):
            for side in (0.03, -0.03):
                for vv in (0.25, 0.75):
                    d = np.hypot((((U[rows] - joint - half * 0.5 - side / 1.6) + 0.5) % 1.0 - 0.5) * 1.6, (v - vv) * 1.6 / boards)
                    nail = 1 - smooth(0.0042, 0.0055, d)
                    col[rows] = col[rows] * (1 - nail[..., None]) + np.array([0.42, 0.24, 0.13]) * nail[..., None]
                    hgt[rows] -= (1 - smooth(0.0055, 0.0075, d)) * (1 - nail) * 2
    save("floor_c", col, 90)
    save("floor_n", normal_map(hgt, 0.5))
    save("floor_r", rgh)


def linen():
    k = 64
    irregular = spectral(1.6) * 0.18
    warp_t = np.sin(np.pi * 2 * k * U + irregular)
    weft_t = np.sin(np.pi * 2 * k * V + irregular)
    over = np.sign(np.sin(np.pi * k * U) * np.sin(np.pi * k * V))
    h = np.where(over > 0, np.abs(np.cos(np.pi * k * U)) * 0.6 + warp_t * 0.1, np.abs(np.cos(np.pi * k * V)) * 0.6 + weft_t * 0.1)
    h = h + spectral(0.8, lo=30) * 0.12
    save("linen_n", normal_map(h, 0.9))
    slub = spectral(1.0, sx=20, lo=10) * 0.02 + spectral(1.0, sy=20, lo=10) * 0.02
    save("linen_c", np.repeat((0.93 + slub + spectral(2.5) * 0.012)[..., None], 3, -1))


def knit():
    """Stocking stitch: columns of Vs."""
    cols, rows = 20, 28
    x = (U * cols) % 1.0
    side = np.abs(x - 0.5) * 2
    y = (V * rows + side * 0.9) % 1.0
    strand = np.sqrt(np.clip(1 - ((y - 0.5) / 0.5) ** 2, 0, 1))
    column = np.sqrt(np.clip(1 - ((np.abs(x - 0.5) - 0.25) / 0.27) ** 2, 0, 1))
    h = strand * 0.75 * column + column * 0.6
    fuzz = spectral(0.6, lo=40) * 0.10
    twist = np.sin((x * 6 + V * rows * 3) * np.pi * 2) * 0.05
    h = h + fuzz + twist
    save("knit_n", normal_map(h, 1.6))
    save("knit_c", np.repeat((0.62 + 0.36 * np.clip(h / 1.3, 0, 1) + fuzz * 0.25)[..., None], 3, -1))


def cells(count, jitter=0.9):
    """Seamless Worley noise: distance to the nearest and second nearest point."""
    pts = (np.stack(np.meshgrid(np.arange(count), np.arange(count)), -1).reshape(-1, 2) + 0.5 + (rng.random((count * count, 2)) - 0.5) * jitter) / count
    d1 = np.full((N, N), 9.0); d2 = np.full((N, N), 9.0)
    grid = {(int(p[0] * count), int(p[1] * count)): p for p in pts}
    cu, cv = np.floor(U * count).astype(int), np.floor(V * count).astype(int)
    px = np.zeros((count, count)); py = np.zeros((count, count))
    for i, p in enumerate(pts):
        px[i // count, i % count], py[i // count, i % count] = p
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            gx, gy = (cu + ox) % count, (cv + oy) % count
            dx = px[gy, gx] + np.floor((cu + ox) / count) - U
            dy = py[gy, gx] + np.floor((cv + oy) / count) - V
            d = np.hypot(dx, dy) * count
            nearer = d < d1
            d2 = np.where(nearer, d1, np.minimum(d2, d))
            d1 = np.where(nearer, d, d1)
    return d1, d2


def leather():
    d1, d2 = cells(56)
    e1, e2 = cells(17)
    h = smooth(0.0, 0.22, d2 - d1) * 0.7 + smooth(0.0, 0.10, e2 - e1) * 0.35 + spectral(2.0) * 0.08
    save("leather_n", normal_map(h, 0.75))
    wear = spectral(2.6)
    save("leather_c", np.repeat((0.80 + 0.10 * wear + 0.12 * smooth(0.0, 0.2, d2 - d1))[..., None], 3, -1))


def metal():
    cloud = spectral(2.6)
    wipe = spectral(1.4, sx=14, sy=1, lo=14)
    spots = smooth(1.7, 2.6, spectral(1.6, lo=8))
    save("metal_r", 0.50 + 0.12 * cloud + 0.05 * wipe + 0.25 * spots)
    d1, _ = cells(26)
    dents = -smooth(0.55, 0.0, d1) * 0.35
    save("cast_n", normal_map(spectral(1.5, lo=6) * 0.35 + dents + spectral(0.6, lo=90) * 0.10, 0.7))


def velvet():
    nap = spectral(1.8, sx=1.0, sy=2.4)
    save("velvet_c", np.repeat((0.80 + 0.075 * nap + 0.03 * spectral(0.4, lo=120))[..., None], 3, -1))


def plaster():
    h = spectral(2.8, sx=1.6) * 0.8 + spectral(1.4, lo=20) * 0.12
    save("plaster_n", normal_map(h, 1.1))


def rug():
    """A round-cornered runner of overlapping waves with a border of small stars, 2 : 3."""
    w, h = 1024, 1536
    y, x = np.mgrid[0:h, 0:w]
    x = (x + 0.5) / w * 2.0; y = (y + 0.5) / h * 3.0
    teal, deep, bone, ochre = (np.array(c) for c in ((0.075, 0.20, 0.215), (0.035, 0.10, 0.12), (0.66, 0.60, 0.47), (0.60, 0.37, 0.11)))
    img = np.broadcast_to(deep, (h, w, 3)).copy()
    r = 0.125
    best = np.full((h, w), -1.0)
    for row in range(-2, 52):  # fish-scale waves; lower rows overlap upper ones
        cy = row * r * 0.5
        shift = (row % 2) * r
        cx = np.round((x - shift) / (2 * r)) * 2 * r + shift
        d = np.hypot(x - cx, y - cy)
        inside = d < r
        t = d / r
        band = np.where(t > 0.90, 0, np.where(t > 0.70, 1, np.where(t > 0.60, 0, np.where(t > 0.40, 1, np.where(t > 0.30, 0, 1)))))
        crest = np.sin(cx * 9.1 + row * 2.3) > 0.72
        c = np.where(band[..., None] == 0, np.where(crest[..., None], ochre, bone * 0.86), np.where((t > 0.60)[..., None], teal, deep))
        upper = y <= cy + 1e-6
        m = inside & upper & (row > best)
        img[m] = c[m]
        best[m] = row
    edge = np.minimum(np.minimum(x, 2 - x), np.minimum(y, 3 - y))
    img[edge < 0.27] = deep
    along = np.where(np.minimum(x, 2 - x) < np.minimum(y, 3 - y), y, x)
    a = ((along + 0.0625) % 0.125) - 0.0625
    b = edge - 0.155
    star = (np.abs(a) + np.abs(b) < 0.034) | ((np.abs(a) < 0.0085) & (np.abs(b) < 0.05)) | ((np.abs(b) < 0.0085) & (np.abs(a) < 0.05))
    img[star & (edge < 0.27)] = bone * 0.9
    for lo, hi, c in ((0.255, 0.27, ochre), (0.235, 0.245, bone), (0.055, 0.065, bone), (0.03, 0.045, ochre)):
        img[(edge > lo) & (edge < hi)] = c * 0.9
    knots = 0.86 + 0.14 * np.abs(np.sin(x * np.pi * 150) * np.sin(y * np.pi * 150))
    fade = np.kron(spectral(2.4, n=128), np.ones((12, 8)))[:h, :w]
    streak = rng.standard_normal((h, 1)) * 0.025
    img = img * (knots + fade * 0.035 + streak)[..., None]
    save("rug_c", img, 90)


TEXTURES = (walnut, floor, linen, knit, leather, metal, velvet, plaster, rug)


def make(i):
    global rng
    rng = np.random.default_rng(1897 + i)  # each texture has its own seed, so they can be made in any order
    TEXTURES[i]()


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    wanted = [i for i, t in enumerate(TEXTURES) if len(sys.argv) < 2 or t.__name__ in sys.argv[1:]]
    with ProcessPoolExecutor(6) as pool:
        list(pool.map(make, wanted))
