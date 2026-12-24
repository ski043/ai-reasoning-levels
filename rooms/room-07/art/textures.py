"""Paints every tiling surface of the room from noise and arithmetic.

Run:  uv run --with numpy --with scipy --with pillow art/textures.py [name ...]

Each surface becomes two files in public/room/tex:
  <name>_c.jpg   base colour (sRGB)
  <name>_n.jpg   normal x, normal y, roughness
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
from noise import blur, cells, fractal, grid, mix, norm, normal_from_height, smooth, warp  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "public" / "room" / "tex"
OUT.mkdir(parents=True, exist_ok=True)


def rgb(text):
    return np.array([int(text[i : i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)


def save(name, colour, height, rough, bump, quality=90):
    if colour.ndim == 2:
        colour = np.repeat(colour[..., None], 3, -1)
    n = normal_from_height(height, bump)
    packed = np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.clip(rough, 0, 1)], -1)
    for suffix, img in (("c", colour), ("n", packed)):
        data = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
        Image.fromarray(data).save(OUT / f"{name}_{suffix}.jpg", quality=quality, subsampling=0, optimize=True)
    print(name, colour.shape)


def wood(name, seed, dark, mid, light, rings, pores, gloss, n=1024):
    """Grain runs along u. Annual rings are contour lines of a long, slow hill."""
    u, v = grid(n)
    hill = fractal(n, seed, 2.6, 1, 6, stretch=(5, 1))
    sway = fractal(n, seed + 1, 2.2, 1, 20, stretch=(4, 1))
    phase = v * rings + hill * rings * 0.9 + sway * 0.7
    saw = phase % 1.0
    ring = smooth(0.0, 0.75, saw) * (1 - smooth(0.88, 1.0, saw))
    fibre = fractal(n, seed + 2, 0.9, 8, 512, stretch=(26, 1))
    fine = fractal(n, seed + 3, 0.4, 40, 512, stretch=(18, 1))
    pore = smooth(0.70, 0.82, fractal(n, seed + 4, 0.5, 30, 420, stretch=(22, 1))) * (0.35 + 0.65 * (1 - ring))
    broad = fractal(n, seed + 5, 2.4, 1, 8, stretch=(2.5, 1))
    tone = np.clip(0.18 + 0.42 * ring + 0.34 * (fibre - 0.5) + 0.42 * (broad - 0.5) + 0.12, 0, 1)
    c = mix(mix(rgb(dark), rgb(mid), smooth(0, 0.55, tone)), rgb(light), smooth(0.45, 1.0, tone))
    c = c * (1 - 0.55 * pores * pore)[..., None] * (0.92 + 0.16 * fine)[..., None]
    h = 0.35 * ring + 0.35 * fibre + 0.3 * fine - 1.1 * pores * pore
    r = gloss + 0.16 * (1 - ring) + 0.12 * (fine - 0.5) + 0.25 * pores * pore
    save(name, c, h, r, 1.6)


def oak():
    wood("oak", 11, "#1d1009", "#46291a", "#7a5130", 7, 1.0, 0.42)


def mahogany():
    wood("mahogany", 23, "#1c0805", "#4b1a0f", "#84391e", 5, 0.55, 0.26)


def metal(n=1024):
    """Shared by brass, bronze, copper and iron. Colour is a tint-free wear map:
    red = polish, green = where patina gathers, blue = dirt."""
    img = Image.new("F", (n * 2, n * 2), 0)
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(5)
    for _ in range(1500):
        x, y = rng.random(2) * n
        a = rng.normal(0.35, 0.8)
        length = rng.exponential(60) + 12
        dx, dy = np.cos(a) * length, np.sin(a) * length
        for ox in (0, n):
            for oy in (0, n):
                draw.line((x + ox, y + oy, x + ox + dx, y + oy + dy), fill=float(rng.random() ** 2), width=1)
    scratch = np.array(img)[: 2 * n, : 2 * n]
    scratch = np.maximum.reduce([scratch[:n, :n], scratch[n:, :n], scratch[:n, n:], scratch[n:, n:]])
    scratch = blur(scratch, 0.6)
    cloud = fractal(n, 31, 2.0, 2, 200)
    spots = fractal(n, 32, 1.2, 10, 400)
    d, _ = cells(n, 420, 33, 1)
    dents = smooth(0.35, 0.0, d[..., 0]) * smooth(0.45, 0.8, fractal(n, 34, 1.5, 3, 30))
    patina = smooth(0.52, 0.86, 0.62 * cloud + 0.38 * spots)
    dirt = smooth(0.45, 1.0, 0.5 * fractal(n, 35, 1.8, 3, 300) + 0.5 * spots)
    polish = np.clip(0.80 + 0.2 * (cloud - 0.5) + 0.25 * scratch - 0.18 * dirt, 0, 1)
    rough = 0.24 + 0.20 * cloud + 0.16 * spots + 0.2 * scratch + 0.35 * patina
    save("metal", np.stack([polish, patina, dirt], -1), 0.5 * scratch - 0.9 * dents + 0.35 * spots, rough, 0.9)


def paint(n=1024):
    """Old gloss paint on boards: brush marks along v, a few chips down to grey primer."""
    brush = fractal(n, 41, 0.9, 6, 300, stretch=(1, 14))
    orange = fractal(n, 42, 1.0, 20, 300)
    cloud = fractal(n, 43, 2.2, 1, 12)
    chip_noise = 0.6 * fractal(n, 44, 1.6, 6, 220) + 0.4 * fractal(n, 45, 2.0, 2, 20)
    chip = smooth(0.80, 0.815, chip_noise)
    edge = smooth(0.77, 0.80, chip_noise) * (1 - chip)
    c = 0.86 + 0.12 * (cloud - 0.5) + 0.05 * (brush - 0.5) + 0.08 * edge
    c = c * (1 - 0.45 * chip)
    h = 0.45 * brush + 0.25 * orange - 1.4 * chip
    save("paint", c, h, 0.36 + 0.16 * brush + 0.12 * cloud + 0.35 * chip, 0.9)


def linen(n=512):
    u, v = grid(n)
    k = 64
    wob = (fractal(n, 51, 1.6, 2, 40) - 0.5) * 0.25
    wob2 = (fractal(n, 52, 1.6, 2, 40) - 0.5) * 0.25
    x, y = (u * k + wob), (v * k + wob2)
    thick_x = 0.75 + 0.5 * fractal(n, 53, 0.8, 2, 64, stretch=(1, 20))
    thick_y = 0.75 + 0.5 * fractal(n, 54, 0.8, 2, 64, stretch=(20, 1))
    over = ((np.floor(x) + np.floor(y)) % 2) * 2 - 1
    warp_t = np.abs(np.sin(np.pi * x)) ** 0.7 * thick_x * (0.75 + 0.25 * over * np.abs(np.sin(np.pi * y)))
    weft_t = np.abs(np.sin(np.pi * y)) ** 0.7 * thick_y * (0.75 - 0.25 * over * np.abs(np.sin(np.pi * x)))
    h = norm(np.maximum(warp_t, weft_t))
    c = 0.80 + 0.2 * h + 0.06 * (fractal(n, 55, 1.4, 2, 120) - 0.5)
    save("linen", c, h, 0.82 + 0.1 * (1 - h), 2.0)


def wool(n=512):
    """A heavy twill, brushed until it is fuzzy."""
    u, v = grid(n)
    k = 40
    fuzz = fractal(n, 61, 0.7, 10, 256)
    x = u * k + v * k + (fractal(n, 62, 1.6, 2, 60) - 0.5) * 0.7
    rib = np.abs(np.sin(np.pi * x)) ** 0.8
    thread = np.abs(np.sin(np.pi * (v * k * 2 - u * k * 0.0) + np.pi * np.floor(x) * 0.5)) ** 0.8
    h = 0.55 * rib + 0.2 * rib * thread + 0.45 * fuzz
    c = 0.62 + 0.42 * h + 0.10 * (fractal(n, 63, 2.0, 1, 12) - 0.5)
    save("wool", c, h, np.full_like(h, 0.93), 2.6)


def leather(n=1024):
    a, _ = cells(n, 2600, 71, 2)
    b, _ = cells(n, 420, 72, 2)
    jitter = (fractal(n, 73, 1.6, 4, 200) - 0.5) * 0.02
    crease1 = smooth(0.0, 0.42, warp(a[..., 1] - a[..., 0], jitter, -jitter))
    crease2 = smooth(0.0, 0.20, warp(b[..., 1] - b[..., 0], jitter, jitter))
    wear = fractal(n, 74, 2.2, 1, 24)
    h = 0.55 * crease1 + 0.45 * crease2 + 0.12 * fractal(n, 75, 1.0, 30, 400)
    c = (0.55 + 0.25 * crease1 + 0.2 * crease2) * (0.75 + 0.5 * wear)
    save("leather", c, h, 0.34 + 0.22 * (1 - crease1) + 0.25 * wear, 1.5)


def paper(n=512):
    fibres = fractal(n, 81, 1.0, 20, 256, stretch=(3, 1))
    cloud = fractal(n, 82, 2.0, 1, 30)
    fox = smooth(0.80, 0.97, fractal(n, 83, 1.4, 4, 80))
    c = mix(rgb("#e9dcbc"), rgb("#d2bd92"), 0.75 * cloud)
    c = mix(c, rgb("#a87b45"), 0.35 * fox) * (0.95 + 0.08 * fibres)[..., None]
    save("paper", c, fibres, 0.9 + 0 * fibres, 0.6)


def rock(n=1024):
    """Basalt from the shelf: fractured, silted on its upper faces."""
    jx = (fractal(n, 91, 2.0, 2, 120) - 0.5) * 0.10
    jy = (fractal(n, 92, 2.0, 2, 120) - 0.5) * 0.10
    big, bi = cells(n, 34, 93, 2)
    small, _ = cells(n, 420, 94, 2)
    crack = smooth(0.0, 0.16, warp(big[..., 1] - big[..., 0], jx, jy))
    crack2 = smooth(0.0, 0.22, warp(small[..., 1] - small[..., 0], jx, jy))
    rng = np.random.default_rng(95)
    slab = warp(rng.random(34)[bi[..., 0]].astype(np.float32), jx, jy)
    rough_n = fractal(n, 96, 1.7, 3, 500)
    h = 0.9 * slab + 0.5 * crack + 0.25 * crack2 + 0.9 * rough_n
    silt = smooth(0.45, 0.9, fractal(n, 97, 1.8, 2, 90))
    base = mix(rgb("#2f3438"), rgb("#59615f"), rough_n)
    c = mix(base, rgb("#8c8a78"), 0.55 * silt) * (0.45 + 0.35 * crack + 0.2 * crack2)[..., None]
    save("rock", c, h, 0.85 + 0.1 * silt, 7.0, 88)


def masonry(n=1024):
    """Dovetailed granite courses under a century of lime wash."""
    u, v = grid(n)
    rows, cols = 8, 4
    y = v * rows
    row = np.floor(y)
    x = u * cols + 0.5 * (row % 2)
    jit = (fractal(n, 101, 1.8, 4, 200) - 0.5) * 0.05
    fx, fy = np.abs((x + jit) % 1 - 0.5) * 2, np.abs((y + jit) % 1 - 0.5) * 2
    joint = smooth(1.0, 0.972, fx) * smooth(1.0, 0.945, fy)
    rng = np.random.default_rng(102)
    tone = rng.random((rows, cols))[row.astype(int) % rows, np.floor(x).astype(int) % cols]
    grain = fractal(n, 103, 1.3, 4, 500)
    stain = fractal(n, 104, 1.7, 1, 60, stretch=(1, 5))
    h = joint * (0.8 + 0.15 * tone) + 0.45 * grain
    c = (0.62 + 0.18 * tone + 0.2 * grain) * (0.55 + 0.45 * joint) * (1.05 - 0.45 * smooth(0.45, 0.95, stain))
    save("masonry", c, h, 0.86 + 0.1 * grain, 5.0, 88)


def skin(n=1024):
    """Hide of something very old: fine folds, pocks, and long pale scars."""
    jx = (fractal(n, 111, 1.8, 2, 90) - 0.5) * 0.05
    fold, _ = cells(n, 900, 112, 2, aspect=0.35)
    folds = smooth(0.0, 0.5, warp(fold[..., 1] - fold[..., 0], jx, jx))
    fine = fractal(n, 113, 1.1, 24, 500, stretch=(3, 1))
    cloud = fractal(n, 114, 2.0, 1, 40)
    img = Image.new("F", (n * 2, n * 2), 0)
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(115)
    for _ in range(70):
        x, y = rng.random(2) * n
        a, bend, length = rng.normal(0.1, 0.5), rng.normal(0, 0.9), rng.exponential(170) + 40
        t = np.linspace(0, 1, 24)
        px = x + length * t * np.cos(a + bend * t)
        py = y + length * t * np.sin(a + bend * t)
        s = float(0.3 + 0.7 * rng.random())
        w = int(rng.integers(1, 5))
        for ox in (0, n):
            for oy in (0, n):
                draw.line([(p + ox, q + oy) for p, q in zip(px, py)], fill=s, width=w, joint="curve")
    scar = np.array(img)
    scar = blur(np.maximum.reduce([scar[:n, :n], scar[n:, :n], scar[:n, n:], scar[n:, n:]]), 1.1)
    p, _ = cells(n, 700, 116, 1)
    pock = smooth(0.28, 0.0, p[..., 0]) * smooth(0.5, 0.75, fractal(n, 117, 1.5, 2, 20))
    h = 0.55 * folds + 0.35 * fine - 0.8 * pock + 0.35 * scar
    c = 0.40 + 0.22 * folds + 0.16 * fine + 0.26 * (cloud - 0.5) + 0.55 * scar + 0.18 * pock
    save("skin", c, h, 0.42 + 0.25 * (1 - folds) + 0.15 * cloud, 3.0, 88)


ALL = [oak, mahogany, metal, paint, linen, wool, leather, paper, rock, masonry, skin]

if __name__ == "__main__":
    wanted = sys.argv[1:]
    for paint_surface in ALL:
        if not wanted or paint_surface.__name__ in wanted:
            paint_surface()
