"""Paints every repeating surface of the room from noise and arithmetic.

usage: python art/textures.py <output folder>

Each surface becomes two square images that repeat without a seam:
  <name>.color.png   albedo (sRGB)
  <name>.relief.png  red, green = surface normal; blue = roughness
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree

N = 1024
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
Y, X = np.mgrid[0:N, 0:N] / N


def noise(seed, beta=1.8, stretch=(1, 1), low=1, high=N, size=N):
    """Random hills that repeat at the edges. `stretch` lengthens them along x or y."""
    rng = np.random.default_rng(seed)
    fy = np.fft.fftfreq(size)[:, None] * size * stretch[1]
    fx = np.fft.fftfreq(size)[None, :] * size * stretch[0]
    f = np.hypot(fx, fy)
    gain = np.where((f >= low) & (f <= high), np.maximum(f, 1e-6) ** -beta, 0)
    field = np.fft.ifft2(np.fft.fft2(rng.standard_normal((size, size))) * gain).real
    return (field - field.mean()) / field.std()


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.asarray(t, float)[..., None]
    return a * (1 - t) + b * t


def rgb(*color):
    return np.array(color, float) / 255


def bump(height, strength):
    """Normals of a repeating height field."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    return -dx, dy  # image rows run downwards, texture v runs upwards


def save(name, color, height=None, strength=1.0, rough=0.5, tilt=None):
    color = np.broadcast_to(np.asarray(color, float), (N, N, 3))
    nx, ny = bump(height, strength) if height is not None else (np.zeros((N, N)), np.zeros((N, N)))
    if tilt is not None:
        nx, ny = nx + tilt[0], ny + tilt[1]
    length = np.sqrt(nx * nx + ny * ny + 1)
    relief = np.stack([nx / length * 0.5 + 0.5, ny / length * 0.5 + 0.5, np.broadcast_to(rough, (N, N))], -1)
    dither = np.random.default_rng(1).random((N, N, 1))
    for kind, data in (("color", color), ("relief", relief)):
        Image.fromarray(np.clip(data * 255 + dither, 0, 255).astype(np.uint8)).save(OUT / f"{name}.{kind}.png")
    print("painted", name)


def wood_grain(seed, rings, u=X, v=Y):
    """Growth rings and pores of a board that runs along u. Returns 0..1 (dark lines) and fine fibre."""
    wander = 0.55 * noise(seed, 2.2, (5, 1), 1, 40) + 0.16 * noise(seed + 1, 1.6, (9, 1), 4, 160)
    phase = v * rings + wander
    ring = phase - np.floor(phase)
    line = step(0.35, 0.93, ring) * (1 - step(0.93, 1.0, ring))
    fibre = noise(seed + 2, 0.7, (34, 1), 20, 1000)
    pores = step(1.3, 2.4, noise(seed + 3, 0.45, (26, 1), 60, 1000))
    return line, fibre, pores


def plain():
    n = noise(1, 1.4)
    save("plain", mix(rgb(250, 250, 250), rgb(238, 238, 238), step(-2, 2, n)), noise(2, 1.0, low=8), 0.02, 0.42 + 0.05 * n)


def parquet():
    long, cells = 6, 12  # boards are six times as long as wide; the pattern repeats after 12 cells
    px, py = X * cells, Y * cells
    i, j = np.floor(px).astype(int), np.floor(py).astype(int)
    k = (i - j) % (2 * long)
    flat = k < long
    start = np.where(flat, i - k, i)
    other = np.where(flat, j, j - (2 * long - 1 - k))
    along = np.where(flat, px - start, py - other)
    across = np.where(flat, py - j, px - i)
    board = (start % cells) * 97 + (other % cells) * 13 + flat * 7
    rng = np.random.default_rng(5)
    table = rng.random((cells * 97 + cells * 13 + 8, 5))
    r = table[board]
    # Every board is cut from another place of one large plank.
    plank = np.stack(wood_grain(11, 9), -1)
    pu = ((along / long * 0.55 + r[..., 0]) % 1 * N).astype(int)
    pv = ((across * 0.11 + r[..., 1]) % 1 * N).astype(int)
    line, fibre, pores = np.moveaxis(plank[pv, pu], -1, 0)
    tone = r[..., 2]
    color = mix(rgb(112, 72, 43), rgb(158, 108, 66), tone)
    color = mix(color, color * rgb(196, 176, 160), 0.75 * line + 0.12 * fibre)
    color = mix(color, color * 0.52, 0.7 * pores)
    edge = np.minimum(np.minimum(across, 1 - across), np.minimum(along, long - along)) * (1.2 / cells) * 1000  # mm
    gap = 1 - step(0.3, 1.5, edge)
    color = mix(color, rgb(26, 16, 10), 0.85 * gap)
    height = step(0.0, 3.2, edge) * 1.6 - 0.12 * pores - 0.05 * line + 0.03 * fibre
    tilt = ((r[..., 3] - 0.5) * 0.028, (r[..., 4] - 0.5) * 0.028)
    save("parquet", color, height, 0.42, np.clip(0.34 + 0.16 * line + 0.1 * pores + 0.4 * gap + 0.05 * noise(9, 1.7), 0.1, 1), tilt)


def walnut():
    line, fibre, pores = wood_grain(21, 7)
    color = mix(rgb(118, 74, 46), rgb(70, 41, 25), np.clip(0.62 * line + 0.2 * step(-1.5, 2, noise(26, 2.0, (6, 1))), 0, 1))
    color = mix(color, color * 0.72, np.clip(0.3 + 0.16 * fibre, 0, 1))
    color = mix(color, color * 0.45, 0.7 * pores)
    save("walnut", color, -0.22 * pores - 0.08 * line + 0.05 * fibre, 0.45, np.clip(0.36 + 0.14 * line + 0.12 * pores, 0, 1))


def maple():
    line, fibre, pores = wood_grain(31, 11)
    color = mix(rgb(232, 200, 154), rgb(196, 146, 94), np.clip(0.7 * line + 0.1 * fibre, 0, 1))
    color = mix(color, rgb(168, 116, 70), 0.35 * pores)
    save("maple", color, -0.12 * pores - 0.16 * line + 0.05 * fibre, 0.5, np.clip(0.4 + 0.12 * line, 0, 1))


def paint():
    streaks = noise(41, 1.0, (22, 1), 6, 700)
    blotch = noise(42, 1.9)
    color = mix(rgb(247, 247, 247), rgb(222, 222, 222), np.clip(0.4 + 0.18 * streaks + 0.14 * blotch, 0, 1))
    save("paint", color, 0.2 * streaks + 0.1 * noise(43, 1.2, low=10), 0.16, np.clip(0.4 + 0.05 * streaks + 0.04 * blotch, 0, 1))


def weave(threads, seed, uneven):
    """Over-and-under threads. Returns height 0..1 and which thread is on top."""
    wobble_x, wobble_y = uneven * noise(seed, 1.6, (1, 6), 2, 200), uneven * noise(seed + 1, 1.6, (6, 1), 2, 200)
    u, v = X * threads + wobble_x, Y * threads + wobble_y
    a, b = np.abs(np.sin(np.pi * u)), np.abs(np.sin(np.pi * v))
    warp = a * (0.62 + 0.38 * np.sin(np.pi * v + np.pi * np.floor(u)))
    weft = b * (0.62 - 0.38 * np.sin(np.pi * v + np.pi * np.floor(u)) * np.sign(np.sin(np.pi * v)))
    return np.maximum(warp, weft), warp > weft


def linen():
    height, _ = weave(128, 51, 0.16)
    slub = noise(54, 1.0, (18, 1), 8, 300) + noise(55, 1.0, (1, 18), 8, 300)
    color = mix(rgb(226, 224, 220), rgb(252, 251, 249), np.clip(height + 0.05 * slub, 0, 1))
    save("linen", color, height + 0.08 * slub, 0.55, 0.88)


def velvet():
    crush = noise(61, 1.7, (1, 2.2), 2, 60)
    pile = noise(62, 0.4, low=120)
    color = mix(rgb(205, 205, 205), rgb(255, 255, 255), step(-2, 2, crush + 0.25 * pile))
    save("velvet", color, 0.5 * crush + 0.09 * pile, 0.5, np.clip(0.78 - 0.05 * crush, 0, 1))


def knit():
    """Stockinette: columns of V-shaped stitches."""
    columns = 12
    rows = 16
    u, v = X * columns, Y * rows
    side = u - np.floor(u)
    mirrored = np.minimum(side, 1 - side) * 2  # 0 at the column edge, 1 in its middle
    leg = v - 0.92 * mirrored
    along = leg - np.floor(leg)
    strand = np.sqrt(np.clip(1 - ((along - 0.5) / 0.52) ** 2, 0, 1))
    column = np.sqrt(np.clip(1 - ((mirrored - 0.5) / 0.56) ** 2, 0, 1))
    height = strand * (0.35 + 0.65 * column)
    twist = 0.5 + 0.5 * np.sin(2 * np.pi * (along * 2.0 + mirrored * 2.0))
    fuzz = noise(71, 0.6, low=40)
    shade = np.clip(0.30 + 0.72 * height - 0.09 * twist + 0.03 * fuzz, 0, 1)
    save("knit", mix(rgb(112, 108, 108), rgb(255, 255, 255), shade), height + 0.10 * twist + 0.02 * fuzz, 2.6, 0.93)


def metal():
    haze = noise(81, 1.6)
    scratch = step(2.0, 3.4, noise(82, 0.5, (40, 1), 30)) + step(2.1, 3.4, noise(83, 0.5, (1, 40), 30))
    color = mix(rgb(252, 252, 252), rgb(212, 208, 202), step(-1.4, 2.6, haze))
    save("metal", color, 0.15 * haze - 0.2 * scratch, 0.05, np.clip(0.22 + 0.06 * haze + 0.12 * scratch, 0.08, 1))


def stucco():
    lumps = noise(91, 1.25, low=6) + 0.5 * noise(92, 0.7, low=60)
    color = mix(rgb(226, 226, 226), rgb(250, 250, 250), step(-2.4, 1.6, lumps))
    save("stucco", color, lumps, 0.5, 0.92)


def marble():
    warp = noise(101, 2.2, low=1, high=30)
    def vein(seed, width, scale):
        return np.exp(-np.abs(noise(seed, 1.9, (2.4, 1), 1, 60) + scale * warp) / width)
    veins = np.clip(0.85 * vein(102, 0.045, 0.5) + 0.45 * vein(103, 0.03, -0.7) + 0.3 * vein(104, 0.12, 0.3), 0, 1)
    color = mix(rgb(226, 222, 214), rgb(198, 196, 194), step(-1.5, 2.2, noise(105, 2.0)))
    color = mix(color, rgb(104, 106, 112), 0.8 * veins)
    save("marble", color, -0.1 * veins, 0.1, np.clip(0.16 + 0.12 * veins, 0, 1))


def shingles():
    rows, count = 8, 6
    row = np.floor(Y * rows).astype(int)
    u = X * count + 0.5 * (row % 2)
    tile = np.floor(u).astype(int) % count
    fu, fv = u - np.floor(u), Y * rows - row
    r = np.random.default_rng(6).random((rows, count, 3))[row, tile]
    edge = np.minimum(np.minimum(fu, 1 - fu) * 1000 / count, (1 - fv) * 1000 / rows)
    gap = 1 - step(1.5, 7, edge)
    color = mix(rgb(70, 78, 92), rgb(112, 116, 128), r[..., 0]) * (0.92 + 0.05 * noise(111, 1.3, (1, 4))[..., None])
    color = mix(color, rgb(24, 26, 32), 0.8 * gap)
    save("shingles", color, (fv * 1.4 + 0.12 * noise(112, 1.3)) * (1 - gap), 1.2, 0.7, ((r[..., 1] - 0.5) * 0.06, (r[..., 2] - 0.5) * 0.06))


def snow():
    soft = noise(121, 2.1)
    grains = noise(122, 0.25, low=90)
    color = mix(rgb(214, 224, 238), rgb(252, 253, 255), step(-2.2, 1.2, soft + 0.25 * grains))
    save("snow", color, 1.3 * soft + 0.16 * grains, 0.5, np.clip(0.72 + 0.06 * grains, 0, 1))


def leather():
    rng = np.random.default_rng(131)
    points = rng.random((2600, 2))
    tiled = np.concatenate([points + [dx, dy] for dx in (-1, 0, 1) for dy in (-1, 0, 1)])
    near, _ = cKDTree(tiled).query(np.stack([X.ravel(), Y.ravel()], 1), k=2)
    crease = (near[:, 1] - near[:, 0]).reshape(N, N)
    dome = step(0, 0.011, crease)
    color = mix(rgb(190, 184, 178), rgb(252, 252, 252), np.clip(dome * 0.8 + 0.2 + 0.05 * noise(132, 1.8), 0, 1))
    save("leather", color, dome, 0.6, np.clip(0.36 + 0.2 * (1 - dome) + 0.04 * noise(133, 1.6), 0, 1))


def paper():
    fibre = noise(141, 0.9, low=12)
    color = mix(rgb(236, 230, 216), rgb(252, 248, 238), step(-2.5, 2, fibre + noise(142, 1.8)))
    save("paper", color, fibre, 0.05, 0.86)


def plaid():
    """Woven blanket: wide pale blue checks with thin ochre lines, twill on top."""
    def band(t, center, width):
        d = np.abs((t - center + 0.5) % 1 - 0.5)
        return 1 - step(width / 2 - 0.004, width / 2 + 0.004, d)
    base, blue, line = rgb(236, 238, 240), rgb(92, 124, 166), rgb(206, 148, 62)
    def stripes(t):
        c = mix(np.broadcast_to(base, (N, N, 3)), blue, band(t, 0.25, 0.30))
        c = mix(c, rgb(52, 74, 116), band(t, 0.25, 0.07))
        return mix(c, line, np.clip(band(t, 0.75, 0.03) + band(t, 0.69, 0.012) + band(t, 0.81, 0.012), 0, 1))
    twill = ((X * 128 + Y * 128) % 1) < 0.5
    color = np.where(twill[..., None], stripes(X), stripes(Y))
    color = ndimage.gaussian_filter(color, (0.8, 0.8, 0), mode="wrap")
    height = np.abs(np.sin(np.pi * (X * 128 + Y * 128)))
    save("plaid", color * (0.86 + 0.14 * height[..., None]), height + 0.15 * noise(151, 0.7, low=30), 0.6, 0.92)


def flower(draw, x, y, r, fill, heart, petals=8, turn=0.0):
    """An edelweiss as folk painters do it: pointed petals around a round heart."""
    for k in range(petals):
        a = turn + 2 * np.pi * k / petals
        long = r * (1.0 if k % 2 == 0 else 0.72)
        tip = (x + long * np.cos(a), y + long * np.sin(a))
        s = 0.30 * long
        left = (x + 0.5 * long * np.cos(a) - s * np.sin(a) * 0.62, y + 0.5 * long * np.sin(a) + s * np.cos(a) * 0.62)
        right = (x + 0.5 * long * np.cos(a) + s * np.sin(a) * 0.62, y + 0.5 * long * np.sin(a) - s * np.cos(a) * 0.62)
        draw.polygon([(x, y), left, tip, right], fill=fill)
    c = 0.2 * r
    draw.ellipse([x - c, y - c, x + c, y + c], fill=heart)


def damask():
    """Upholstery with a raised edelweiss in every diamond."""
    size = N * 2
    image = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(image)
    step_px = size // 4
    for a in range(-1, 6):
        for b in range(-1, 6):
            if (a + b) % 2 == 0:
                flower(draw, a * step_px, b * step_px, step_px * 0.52, 255, 90, 12, 0.13)
            else:
                flower(draw, a * step_px, b * step_px, step_px * 0.17, 255, 255, 4, 0)
    for k in range(-8, 9):
        for sign in (1, -1):
            draw.line([(k * step_px, 0), (k * step_px + sign * size, size)], fill=170, width=9)
    raised = np.asarray(image.resize((N, N), Image.LANCZOS), float) / 255
    pile = noise(161, 0.5, low=100)
    color = mix(rgb(176, 176, 176), rgb(255, 255, 255), np.clip(raised * 0.95 + 0.05 * pile, 0, 1))
    save("damask", color, ndimage.gaussian_filter(raised, 1.6, mode="wrap") + 0.03 * pile, 1.0, np.clip(0.84 - 0.24 * raised, 0, 1))


def rug():
    """One whole carpet: night-blue field, edelweiss lattice, and a border of small mountains."""
    size = N * 2
    night, ochre, rose, cream, teal = (30, 42, 78), (201, 146, 66), (208, 142, 132), (232, 220, 196), (44, 84, 96)
    image = Image.new("RGB", (size, size), night)
    draw = ImageDraw.Draw(image)
    aspect = 3.4 / 2.5  # the carpet is wider than deep; shapes are squeezed to look right
    def box(inset, fill):
        draw.rectangle([inset, inset * aspect, size - inset, size - inset * aspect], fill=fill)
    box(0, cream); box(14, night); box(36, ochre); box(50, teal); box(196, ochre); box(208, cream); box(222, night)
    # border: rows of peaks, each with a snow cap
    def peaks(horizontal, flip):
        count = 24 if horizontal else 18
        for k in range(count):
            c = (k + 0.5) / count * size
            w = size / count * 0.62
            base, top = (186, 74) if not flip else (size - 186, size - 74)
            stretch = 1.0
            if horizontal:
                base, top = (186 * aspect, 74 * aspect) if not flip else (size - 186 * aspect, size - 74 * aspect)
            snow_line = top + (base - top) * 0.36
            shape = [(c - w, base), (c, top), (c + w, base)]
            cap = [(c - w * 0.36, snow_line), (c, top), (c + w * 0.36, snow_line), (c, snow_line + (base - top) * 0.10)]
            if not horizontal:
                shape, cap = [(q, p) for p, q in shape], [(q, p) for p, q in cap]
            draw.polygon(shape, fill=rose if k % 2 else ochre)
            draw.polygon(cap, fill=cream)
    for horizontal in (True, False):
        for flip in (True, False):
            peaks(horizontal, flip)
    for cx in (0, 1):
        for cy in (0, 1):
            x0, y0 = (0 if cx == 0 else size - 206), (0 if cy == 0 else size - 206 * aspect)
            draw.rectangle([x0 + 50, y0 + 50 * aspect, x0 + 156, y0 + 156 * aspect], fill=night)
    layer = Image.new("RGB", (size, int(size / aspect)), night)
    pen = ImageDraw.Draw(layer)
    w, h = layer.size
    cols, rows = 9, 7
    dx, dy = w / cols, h / rows
    for a in range(-2, 2 * cols + 3):
        pen.line([(a * dx, 0), (a * dx + h * dx / dy, h)], fill=teal, width=9)
        pen.line([(a * dx, 0), (a * dx - h * dx / dy, h)], fill=teal, width=9)
    for a in range(cols + 1):
        for b in range(rows + 1):
            flower(pen, a * dx, b * dy, 58, cream if (a + b) % 2 else rose, ochre, 8, 0.39)
            flower(pen, (a + 0.5) * dx, (b + 0.5) * dy, 26, ochre, night, 4, 0.785)
    pen.ellipse([w / 2 - 300, h / 2 - 300, w / 2 + 300, h / 2 + 300], fill=ochre)
    pen.ellipse([w / 2 - 286, h / 2 - 286, w / 2 + 286, h / 2 + 286], fill=night)
    for k in range(16):
        a = 2 * np.pi * k / 16
        flower(pen, w / 2 + 236 * np.cos(a), h / 2 + 236 * np.sin(a), 34, rose if k % 2 else cream, ochre, 8, a)
    flower(pen, w / 2, h / 2, 196, ochre, night, 16, 0)
    flower(pen, w / 2, h / 2, 158, cream, ochre, 12, 0.13)
    flower(pen, w / 2, h / 2, 64, rose, night, 8, 0)
    middle = layer.resize((size, size), Image.LANCZOS).crop((222, int(222 * aspect), size - 222, size - int(222 * aspect)))
    image.paste(middle, (222, int(222 * aspect)))
    art = np.asarray(image.resize((N // 2, N // 2), Image.LANCZOS), float) / 255  # one pixel per knot
    art = np.repeat(np.repeat(art, 2, 0), 2, 1)
    knots = 0.5 + 0.5 * np.sin(np.pi * X * N / 2) * np.sin(np.pi * Y * N / 2)
    wear = noise(171, 1.5)
    dye = noise(172, 1.2, (12, 1), 2, 400)
    color = art * (0.86 + 0.10 * knots + 0.035 * wear + 0.045 * dye)[..., None]
    save("rug", color, 0.5 * knots + 0.35 * noise(173, 0.8, low=30), 0.5, 0.95)


SURFACES = [plain, parquet, walnut, maple, paint, linen, velvet, knit, metal, stucco, marble, shingles, snow, leather, paper, plaid, damask, rug]

if __name__ == "__main__":
    chosen = [surface for surface in SURFACES if not sys.argv[2:] or surface.__name__ in sys.argv[2:]]
    with ProcessPoolExecutor() as workers:
        for job in [workers.submit(surface) for surface in chosen]:
            job.result()
