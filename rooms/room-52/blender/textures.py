"""Every surface texture in the room, painted from noise with numpy.

Run through build_room.py (or on its own: python blender/textures.py).
Writes WebP files into public/room/tex/. All textures tile.
"""

from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "public" / "room" / "tex"


# ───────────────────────────────── noise ─────────────────────────────────────

def _smooth(t):
    return t * t * t * (t * (t * 6 - 15) + 10)


def value_noise(w, h, px, py, seed):
    """Tileable value noise, `px` by `py` cells across the image, in 0..1."""
    rng = np.random.default_rng(seed)
    grid = rng.random((py, px))
    x = np.arange(w) / w * px
    y = np.arange(h) / h * py
    x0 = np.floor(x).astype(int)
    y0 = np.floor(y).astype(int)
    fx = _smooth(x - x0)[None, :]
    fy = _smooth(y - y0)[:, None]
    x1 = (x0 + 1) % px
    y1 = (y0 + 1) % py
    x0 %= px
    y0 %= py
    a = grid[np.ix_(y0, x0)]
    b = grid[np.ix_(y0, x1)]
    c = grid[np.ix_(y1, x0)]
    d = grid[np.ix_(y1, x1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(w, h, px, py, seed, octaves=5, gain=0.5):
    total = np.zeros((h, w))
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        total += amp * value_noise(w, h, px * 2 ** o, py * 2 ** o, seed + 101 * o)
        norm += amp
        amp *= gain
    return total / norm


def grid_xy(w, h):
    return np.meshgrid((np.arange(w) + 0.5) / w, (np.arange(h) + 0.5) / h)


# ──────────────────────────────── helpers ────────────────────────────────────

def rgb(hex_string):
    hex_string = hex_string.lstrip("#")
    return np.array([int(hex_string[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def mix(a, b, t):
    t = np.clip(t, 0, 1)
    if np.ndim(t) == 2:
        t = t[..., None]
    return a * (1 - t) + b * t


def step_aa(edge, x, width):
    return np.clip((x - edge) / width + 0.5, 0, 1)


def save(name, image, quality=88, lossless=False):
    OUT.mkdir(parents=True, exist_ok=True)
    data = (np.clip(image, 0, 1) * 255 + 0.5).astype(np.uint8)
    mode = "RGBA" if data.shape[-1] == 4 else "RGB"
    Image.fromarray(data, mode).save(OUT / f"{name}.webp", "WEBP", quality=quality, lossless=lossless, method=6)


def save_normal(name, height, strength):
    """Tangent-space normal map (OpenGL convention) from a tileable height map."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
    nx = -dx * strength
    ny = dy * strength  # image rows run downwards, texture v runs upwards
    nz = np.ones_like(height)
    n = np.stack([nx, ny, nz], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    save(name, n * 0.5 + 0.5, quality=92)


# ───────────────────────────────── woods ─────────────────────────────────────

def plank_wood(name, size, planks, palette, seed, length_cuts=True, grain=1.0, gap=0.035, normal=2.5):
    """Boards running vertically (along v). `planks` boards across the image."""
    w = h = size
    x, y = grid_xy(w, h)
    rng = np.random.default_rng(seed)
    index = np.floor(x * planks).astype(int)
    local = x * planks - index
    base = np.zeros((h, w, 3))
    height = np.zeros((h, w))
    colors = [rgb(c) for c in palette]

    warp = fbm(w, h, 4, 3, seed + 1, 4) - 0.5
    warp_fine = fbm(w, h, 16, 6, seed + 2, 4) - 0.5
    streak = fbm(w, h, 96, 3, seed + 3, 4)
    fine = fbm(w, h, 256, 24, seed + 4, 3)
    mottling = fbm(w, h, 6, 6, seed + 5, 4)

    for p in range(planks):
        mask = index == p
        shift = rng.random()
        cut = rng.random()
        cut2 = (cut + 0.45 + rng.random() * 0.1) % 1.0
        segment = ((y > cut) != (y > cut2)).astype(int) if length_cuts else np.zeros_like(index)
        for s in (0, 1):
            m = mask & (segment == s)
            if not m.any():
                continue
            color = colors[rng.integers(len(colors))] * (0.9 + 0.2 * rng.random())
            phase = rng.random() * 10
            freq = 5 + rng.random() * 6
            rings = np.sin((local * freq + warp * 5.0 + warp_fine * 1.3 + phase) * 2 * np.pi)
            rings = np.clip(rings * 0.5 + 0.5, 0, 1) ** 5
            tone = 1.0 + (streak - 0.5) * 0.55 * grain + (fine - 0.5) * 0.25 * grain - rings * 0.22 * grain + (mottling - 0.5) * 0.25
            base[m] = np.clip(color[None, :] * tone[m][:, None], 0, 1)
            height[m] = 0.5 - rings[m] * 0.12 + (streak[m] - 0.5) * 0.18
        # a knot or two
        for _ in range(rng.integers(0, 3)):
            kx = (p + 0.25 + rng.random() * 0.5) / planks
            ky = rng.random()
            dx = (x - kx) * planks / 0.16
            dy = ((y - ky + 0.5) % 1.0 - 0.5) * planks / 0.4
            r = np.sqrt(dx * dx + dy * dy) + warp_fine * 0.5
            knot = np.clip(1.1 - r, 0, 1) * mask
            halo = np.clip(1 - np.abs(r - 1.3) * 2.5, 0, 1) * mask
            base = mix(base, base * 0.35, knot * 1.2)
            base = mix(base, base * 0.72, halo)
            height -= knot * 0.15

    # gaps between boards and end joints
    edge = np.minimum(local, 1 - local)
    groove = np.clip(1 - edge / gap, 0, 1)
    if length_cuts:
        for p in range(planks):
            r2 = np.random.default_rng(seed)
            _ = [r2.random() for _ in range(p * 3)]
        rng2 = np.random.default_rng(seed + 9)
        for p in range(planks):
            mask = index == p
            # match the cuts drawn above by re-deriving them from the colour jumps
            diff = np.abs(base - np.roll(base, 1, axis=0)).sum(axis=-1)
            rows = np.where((diff * mask).sum(axis=1) > (mask.sum(axis=1) * 0.06))[0]
            for r in rows:
                dist = np.abs(((np.arange(h) - r + h // 2) % h) - h // 2)
                line = np.clip(1 - dist / (h * 0.0022), 0, 1)[:, None] * mask
                groove = np.maximum(groove, line)
            _ = rng2
    base = base * (1 - 0.65 * groove[..., None])
    height -= groove * 0.6
    save(name, base)
    if normal:
        save_normal(name + "_n", height, normal * size / 256)


def long_grain(name, size, color, seed):
    """A single broad piece of dark wood, grain along v."""
    w = h = size
    x, y = grid_xy(w, h)
    warp = fbm(w, h, 3, 2, seed, 4) - 0.5
    fine_warp = fbm(w, h, 12, 4, seed + 1, 4) - 0.5
    rings = np.sin((x * 11 + warp * 1.7 + fine_warp * 0.45) * 2 * np.pi) * 0.5 + 0.5
    streak = fbm(w, h, 80, 3, seed + 2, 4)
    pores = fbm(w, h, 200, 30, seed + 3, 3)
    tone = 1 + (streak - 0.5) * 0.5 - rings ** 6 * 0.24 + (pores - 0.5) * 0.26
    save(name, rgb(color)[None, None, :] * tone[..., None])
    save_normal(name + "_n", streak * 0.4 - rings ** 6 * 0.15 + pores * 0.2, 1.6 * size / 256)


# ─────────────────────────────── wallpaper ───────────────────────────────────

def wallpaper():
    w = h = 512
    x, y = grid_xy(w, h)
    weave = fbm(w, h, 128, 128, 11, 2)
    cloud = fbm(w, h, 4, 4, 12, 4)
    base = rgb("#1f4438")[None, None, :] * (1 + (weave - 0.5) * 0.14 + (cloud - 0.5) * 0.2)[..., None]
    base *= (1 + 0.05 * (np.sin(x * 2 * np.pi * 8) > 0.6))[..., None]
    gold = rgb("#b9974f")
    ink = np.zeros((h, w))
    aa = 1.6 / w

    def stars(cx, cy, scale):
        dx = ((x - cx + 0.5) % 1.0 - 0.5) / scale
        dy = ((y - cy + 0.5) % 1.0 - 0.5) / scale
        r = np.hypot(dx, dy)
        a = np.arctan2(dy, dx)
        spikes = 0.35 + 0.65 * np.abs(np.cos(a * 4)) ** 14
        spikes = np.where(np.abs(np.cos(a * 2)) > 0.7, spikes, spikes * 0.62)
        return step_aa(r, spikes, aa / scale * 2) * step_aa(0.09, r, aa / scale)

    def sprig(cx, cy, scale, flip):
        dx = ((x - cx + 0.5) % 1.0 - 0.5) / scale * flip
        dy = ((y - cy + 0.5) % 1.0 - 0.5) / scale
        out = np.zeros_like(x)
        for angle in (0.9, 2.25, -1.57):
            ca, sa = np.cos(angle), np.sin(angle)
            u = dx * ca + dy * sa - 0.62
            v = -dx * sa + dy * ca
            leaf = 1 - (u / 0.55) ** 2 - (v / (0.2 * (1 + 0.35 * np.cos(u * 17)))) ** 2
            out = np.maximum(out, step_aa(0, leaf, 0.12) * (1 - 0.7 * (np.abs(v) < 0.018)))
        for bx, by in ((-0.1, 0.02), (0.1, 0.05), (0.0, -0.12)):
            out = np.maximum(out, step_aa(np.hypot(dx - bx, dy - by), 0.11, 0.03))
        return out

    for cx, cy in ((0.0, 0.0), (0.5, 0.5)):
        ink = np.maximum(ink, stars(cx, cy, 0.085))
    ink = np.maximum(ink, sprig(0.5, 0.0, 0.08, 1) * 0.55)
    ink = np.maximum(ink, sprig(0.0, 0.5, 0.08, -1) * 0.55)
    for cx, cy in ((0.25, 0.25), (0.75, 0.75), (0.25, 0.75), (0.75, 0.25)):
        d = np.hypot((x - cx + 0.5) % 1.0 - 0.5, (y - cy + 0.5) % 1.0 - 0.5)
        ink = np.maximum(ink, step_aa(d, 0.011, aa) * 0.8)
    shine = 0.85 + 0.3 * fbm(w, h, 24, 24, 13, 3)
    save("wallpaper", mix(base, gold[None, None, :] * shine[..., None], ink * 0.92), quality=92)


# ──────────────────────────────── masonry ────────────────────────────────────

def stone():
    w = h = 1024
    big = fbm(w, h, 4, 4, 21, 6, 0.6)
    mid = fbm(w, h, 12, 12, 22, 5, 0.55)
    speck = value_noise(w, h, 340, 340, 23)
    vein = 1 - np.abs(fbm(w, h, 5, 5, 24, 5) - 0.5) * 2
    color = mix(rgb("#8d8276")[None, None, :], rgb("#5e564f")[None, None, :], (big - 0.35) * 2.2)
    color = mix(color, rgb("#a2917c")[None, None, :], (mid - 0.55) * 3)
    color = color * (1 + (speck - 0.5) * 0.45 - np.clip(vein - 0.93, 0, 1) * 3)[..., None]
    save("stone", color)
    save_normal("stone_n", big * 1.2 + mid * 0.5 + speck * 0.06 - np.clip(vein - 0.92, 0, 1) * 1.5, 14)


def brick():
    w = h = 512
    x, y = grid_xy(w, h)
    rows = 8
    row = np.floor(y * rows).astype(int)
    u = x * 4 + (row % 2) * 0.5
    local_u = u - np.floor(u)
    local_v = y * rows - row
    mortar = np.maximum(step_aa(np.minimum(local_u, 1 - local_u), 0.03, 0.01),
                        step_aa(np.minimum(local_v, 1 - local_v), 0.07, 0.02))
    rng = np.random.default_rng(31)
    tones = rng.random((rows, 9))
    tone = tones[row, (np.floor(u).astype(int)) % 4]
    grit = fbm(w, h, 64, 64, 32, 4)
    soot = fbm(w, h, 3, 3, 33, 4)
    color = mix(rgb("#4a2118")[None, None, :], rgb("#7a3a26")[None, None, :], tone)
    color = color * (0.7 + grit * 0.6)[..., None]
    color = mix(color, rgb("#2b2522")[None, None, :], mortar * 0.8)
    color = color * (1 - np.clip((soot - 0.35) * 1.6, 0, 0.75))[..., None]
    save("brick", color)


# ──────────────────────────────── textiles ───────────────────────────────────

def cloth(name, seed, base="#ffffff", nap=0.18, weave=0.1):
    """Near-white fabric grain, tinted by the material colour."""
    w = h = 512
    x, y = grid_xy(w, h)
    threads = (np.sin(x * 2 * np.pi * 170) * np.sin(y * 2 * np.pi * 170)) * 0.5
    soft = fbm(w, h, 6, 6, seed, 5)
    fine = value_noise(w, h, 256, 256, seed + 1)
    tone = 1 + (soft - 0.5) * nap + (fine - 0.5) * weave + threads * weave * 0.6
    save(name, rgb(base)[None, None, :] * (tone * 0.92)[..., None])


def knit():
    w = h = 512
    x, y = grid_xy(w, h)
    cols, rows = 11, 13  # chunky stitches that still read from across the room
    u = x * cols
    v = y * rows
    cu = u - np.floor(u) - 0.5
    v_shift = v + np.abs(cu) * 1.1
    cv = v_shift - np.floor(v_shift) - 0.5
    yarn = np.clip(1 - (cv * 2.0) ** 2, 0, 1) * np.clip(1 - ((np.abs(cu) - 0.23) / 0.27) ** 2, 0.15, 1)
    fuzz = fbm(w, h, 128, 128, 41, 3)
    tone = 0.72 + 0.28 * yarn + (fuzz - 0.5) * 0.16
    save("knit", np.repeat(tone[..., None], 3, axis=-1) * np.array([1.0, 0.99, 0.97]))
    save_normal("knit_n", yarn + fuzz * 0.25, 5)


def quilt():
    w = h = 1024
    x, y = grid_xy(w, h)
    n = 6
    ix = np.floor(x * n).astype(int)
    iy = np.floor(y * n).astype(int)
    u = x * n - ix
    v = y * n - iy
    cream, red, green, gold = rgb("#e9dcc0"), rgb("#99212b"), rgb("#2d5a41"), rgb("#c8962f")
    rng = np.random.default_rng(52)
    color = np.zeros((h, w, 3))
    order = [(cream, red), (red, cream), (green, cream), (cream, green), (red, gold), (green, gold)]
    for a in range(n):
        for b in range(n):
            m = (ix == a) & (iy == b)
            bg, fg = order[(a * 2 + b * 5 + rng.integers(2)) % len(order)]
            kind = rng.integers(6)
            if kind == 0:  # candy stripes
                pat = (((u + v) * 4) % 1.0 < 0.34)
            elif kind == 1:  # dots
                pat = np.hypot((u * 4) % 1 - 0.5, (v * 4) % 1 - 0.5) < 0.2
            elif kind == 2:  # gingham
                pat = None
                t = (((u * 5) % 1 < 0.5).astype(float) + ((v * 5) % 1 < 0.5)) * 0.5
                color[m] = mix(bg[None, None, :], fg[None, None, :], t * 0.85)[m]
            elif kind == 3:  # eight-point star
                du, dv = u - 0.5, v - 0.5
                ang = np.arctan2(dv, du)
                pat = np.hypot(du, dv) < 0.17 + 0.2 * np.abs(np.cos(ang * 4)) ** 6
            elif kind == 4:  # little tree
                pat = np.zeros_like(m)
                for top, width in ((0.18, 0.18), (0.34, 0.25), (0.5, 0.32)):
                    t = (v - top) / 0.28
                    pat |= (t > 0) & (t < 1) & (np.abs(u - 0.5) < t * width)
                pat |= (np.abs(u - 0.5) < 0.045) & (v > 0.76) & (v < 0.86)
            else:  # solid with a diamond
                pat = (np.abs(u - 0.5) + np.abs(v - 0.5)) < 0.22
            if pat is not None:
                color[m] = np.where(pat[..., None], fg, bg)[m]
    edge = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
    seam = step_aa(edge, 0.018, 0.008)
    stitch_line = np.clip(1 - np.abs(edge - 0.065) / 0.007, 0, 1)
    dashes = (((u + v) * 22) % 1.0 < 0.62)
    weave = value_noise(w, h, 400, 400, 53)
    soft = fbm(w, h, 8, 8, 54, 4)
    color = color * (0.93 + (weave - 0.5) * 0.18 + (soft - 0.5) * 0.14)[..., None]
    color = mix(color, color * 0.62, seam)
    color = mix(color, cream[None, None, :] * 0.96, stitch_line * dashes * 0.75)
    save("quilt", color)
    puff = np.clip(edge / 0.22, 0, 1) ** 0.5
    save_normal("quilt_n", puff * 3.0 - stitch_line * dashes * 0.35 + weave * 0.08, 6)


def rug():
    w, h = 768, 1024
    x = (np.arange(w) + 0.5) / w
    y = (np.arange(h) + 0.5) / h
    x, y = np.meshgrid(x, y)
    # mirror into one quadrant so the design is symmetric
    qx = np.abs(x - 0.5) * 2
    qy = np.abs(y - 0.5) * 2
    red, deep, cream, green, gold, navy = (rgb(c) for c in ("#7d1f26", "#4c1018", "#d9c8a4", "#24503c", "#b98a34", "#1d2a44"))
    color = np.zeros((h, w, 3)) + red
    ex = 1 - qx  # distance from the outer edge, in half-widths
    ey = (1 - qy) * h / w
    edge = np.minimum(ex, ey)

    def band(lo, hi):
        return (edge >= lo) & (edge < hi)

    t = np.where(ex < ey, y * h / w, x)
    color[band(0.0, 0.05)] = deep
    color[band(0.05, 0.075)] = gold
    motif = (np.abs((t * 14) % 1 - 0.5) * 2 + np.abs((edge - 0.135) / 0.055)) < 0.95
    color[band(0.075, 0.195)] = navy
    color[band(0.075, 0.195) & motif] = cream
    inner = (np.abs((t * 14) % 1 - 0.5) * 2 + np.abs((edge - 0.135) / 0.055)) < 0.42
    color[band(0.075, 0.195) & inner] = red
    color[band(0.195, 0.22)] = gold
    color[band(0.22, 0.255)] = green
    color[band(0.255, 0.27)] = cream
    field = edge >= 0.27
    lattice = (np.abs((qx * 4.0) % 1 - 0.5) + np.abs((qy * 5.5) % 1 - 0.5))
    color[field & (lattice < 0.14)] = gold
    color[field & (lattice < 0.07)] = deep
    color[field & (np.abs(lattice - 0.5) < 0.022)] = deep
    # central medallion
    mx, my = qx, qy * h / w
    ang = np.arctan2(my, mx + 1e-6)
    radius = np.hypot(mx, my)
    for r, col, petals, amp in ((0.56, cream, 16, 0.05), (0.52, navy, 16, 0.05), (0.42, gold, 8, 0.07),
                                (0.37, green, 8, 0.07), (0.26, cream, 8, 0.05), (0.22, red, 8, 0.05),
                                (0.11, gold, 8, 0.03), (0.06, deep, 4, 0.01)):
        color[field & (radius < r + amp * np.abs(np.cos(ang * petals / 2)))] = col
    dots = np.hypot(((ang / np.pi * 16) % 1) - 0.5, (radius - 0.47) * 22) < 0.32
    color[field & dots] = cream
    # corner sprays
    cx, cy = 1 - qx - 0.27, (1 - qy) * h / w - 0.27
    corner = np.hypot(cx, cy)
    color[field & (corner < 0.3)] = navy
    color[field & (corner < 0.27)] = cream
    color[field & (corner < 0.23)] = green
    color[field & (corner < 0.12) & (np.cos(np.arctan2(cy, cx + 1e-6) * 14) > 0)] = gold
    wool = fbm(w, h, 192, 256, 61, 3)
    wear = fbm(w, h, 5, 7, 62, 4)
    color = color * (0.86 + (wool - 0.5) * 0.55 + (wear - 0.5) * 0.3 + 0.12)[..., None]
    save("rug", color)


def tartan():
    w = h = 512
    x, y = grid_xy(w, h)
    stripes = [(0.00, 0.26, "#8c1d24"), (0.26, 0.30, "#e6d9b8"), (0.30, 0.34, "#8c1d24"), (0.34, 0.52, "#1f4a35"),
               (0.52, 0.56, "#c79a3a"), (0.56, 0.74, "#1f4a35"), (0.74, 0.78, "#8c1d24"), (0.78, 0.82, "#e6d9b8"),
               (0.82, 1.00, "#8c1d24")]

    def band(t):
        out = np.zeros((h, w, 3))
        t = (t * 2) % 1.0
        for lo, hi, col in stripes:
            out[(t >= lo) & (t < hi)] = rgb(col)
        return out

    twill = (((x + y) * 128) % 1.0 < 0.5)
    color = np.where(twill[..., None], band(x), band(y))
    color = color * (0.9 + (value_noise(w, h, 256, 256, 71) - 0.5) * 0.3)[..., None]
    save("tartan", color)


def wrapping():
    """Four wrapping papers in one atlas (2 × 2)."""
    s = 512
    x, y = grid_xy(s, s)
    red, green, cream, blue, gold, white = (rgb(c) for c in ("#a3202c", "#1f5a3c", "#efe4c8", "#22406e", "#d6a84a", "#f6f4ee"))

    def stars():
        col = np.zeros((s, s, 3)) + red
        for ox, oy in ((0.0, 0.0), (0.5, 0.5)):
            u = ((x * 4 - ox) % 1) - 0.5
            v = ((y * 4 - oy) % 1) - 0.5
            a = np.arctan2(v, u)
            r = np.hypot(u, v)
            col[r < 0.08 + 0.14 * np.abs(np.cos(a * 2.5)) ** 5] = gold
        return col

    def dots():
        col = np.zeros((s, s, 3)) + green
        for ox, oy in ((0.0, 0.0), (0.5, 0.5)):
            u = ((x * 6 - ox) % 1) - 0.5
            v = ((y * 6 - oy) % 1) - 0.5
            col[np.hypot(u, v) < 0.13] = white
        return col

    def stripes():
        col = np.zeros((s, s, 3)) + cream
        t = ((x + y) * 5) % 1
        col[t < 0.3] = red
        col[(t > 0.42) & (t < 0.47)] = green
        col[(t > 0.54) & (t < 0.59)] = green
        return col

    def flakes():
        col = np.zeros((s, s, 3)) + blue
        for ox, oy in ((0.0, 0.0), (0.5, 0.5)):
            u = ((x * 3 - ox) % 1) - 0.5
            v = ((y * 3 - oy) % 1) - 0.5
            r = np.hypot(u, v)
            a = np.arctan2(v, u)
            sector = np.abs(((a / (np.pi / 3)) % 1) - 0.5) * (np.pi / 3)
            off = r * np.sin(np.pi / 6 - sector)
            arm = (np.abs(off) < 0.014) & (r < 0.27)
            branch = (np.abs(r - 0.17 - np.abs(off) * 0.8) < 0.012) & (np.abs(off) < 0.06)
            col[arm | branch] = white
        return col

    atlas = np.zeros((s * 2, s * 2, 3))
    atlas[:s, :s], atlas[:s, s:], atlas[s:, :s], atlas[s:, s:] = stars(), dots(), stripes(), flakes()
    sheen = 0.93 + 0.14 * fbm(s * 2, s * 2, 32, 32, 81, 4)
    save("wrap", atlas * sheen[..., None])


# ──────────────────────────────── outdoors ───────────────────────────────────

def snow():
    w = h = 512
    soft = fbm(w, h, 5, 5, 91, 5, 0.55)
    grain = value_noise(w, h, 256, 256, 92)
    color = mix(rgb("#cfdcf0")[None, None, :], rgb("#f7faff")[None, None, :], (soft - 0.3) * 2)
    color = color * (0.96 + (grain - 0.5) * 0.12)[..., None]
    save("snow", color)
    save_normal("snow_n", soft * 2.2 + grain * 0.12, 7)


def bark():
    w = h = 256
    ridge = 1 - np.abs(fbm(w, h, 18, 3, 93, 4) - 0.5) * 2
    fine = fbm(w, h, 64, 24, 94, 3)
    color = mix(rgb("#2a1a10")[None, None, :], rgb("#6b4a32")[None, None, :], (1 - ridge ** 3) * 1.1 + (fine - 0.5))
    save("bark", color)
    save_normal("bark_n", -ridge ** 3 + fine * 0.4, 3)


def frost():
    """Ice creeping in from the edges of a window pane (RGBA)."""
    w = h = 1024
    x, y = grid_xy(w, h)
    edge = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y))
    corner = np.minimum(np.hypot(x, 1 - y), np.hypot(1 - x, 1 - y))
    feather = 1 - np.abs(fbm(w, h, 9, 9, 95, 6, 0.65) - 0.5) * 2
    needles = 1 - np.abs(fbm(w, h, 34, 34, 96, 4, 0.6) - 0.5) * 2
    reach = np.clip(1 - edge / 0.11, 0, 1) ** 1.6 + np.clip(1 - corner / 0.55, 0, 1) ** 2 * 0.9
    ice = np.clip(reach * (feather ** 5 * 1.3 + needles ** 9 * 1.1 + 0.18), 0, 1)
    out = np.zeros((h, w, 4))
    out[..., :3] = rgb("#dcebff")
    out[..., 3] = ice * 0.85
    save("frost", out, quality=85)


def build_all():
    plank_wood("floor", 1024, 14, ["#9a6b3f", "#8a5a33", "#a8784a", "#7d502d"], 3)
    plank_wood("wainscot", 1024, 10, ["#5f3b23", "#553420", "#684129"], 4, length_cuts=False, gap=0.06, normal=3.5)
    plank_wood("boards", 1024, 9, ["#b4875a", "#a87a4e", "#bd9266"], 5, grain=0.75, gap=0.025)
    plank_wood("logs", 512, 4, ["#6a4428", "#5a3820", "#744c2d"], 6, length_cuts=False, grain=1.2, gap=0.02)
    long_grain("oak", 512, "#6b4327", 7)
    long_grain("walnut", 512, "#43291a", 8)
    wallpaper()
    stone()
    brick()
    cloth("velvet", 14, nap=0.34, weave=0.07)
    cloth("linen", 15, nap=0.08, weave=0.2)
    knit()
    quilt()
    rug()
    tartan()
    wrapping()
    snow()
    bark()
    frost()


if __name__ == "__main__":
    build_all()
