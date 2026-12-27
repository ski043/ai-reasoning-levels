"""Procedural textures of the suite. Everything is drawn from noise and shapes, nothing is loaded.

    python tools/textures/make.py [name ...]      writes public/assets/tex/*.webp

Conventions: colour images are sRGB, *_n are OpenGL normal maps, *_r is roughness (grey).
All images tile unless noted.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi

OUT = os.path.join(os.path.dirname(__file__), "../../public/assets/tex")
os.makedirs(OUT, exist_ok=True)


# ---------------------------------------------------------------- helpers

def rng(seed):
    return np.random.default_rng(seed)


def perlin(h, w, fy, fx, seed):
    """Tiling gradient noise with fx * fy cells, about -1..1."""
    g = rng(seed).uniform(0, 2 * np.pi, (fy, fx))
    gx, gy = np.cos(g), np.sin(g)
    y, x = np.meshgrid(np.arange(h) * fy / h, np.arange(w) * fx / w, indexing="ij")
    y0, x0 = np.floor(y).astype(int), np.floor(x).astype(int)
    dy, dx = y - y0, x - x0

    def corner(oy, ox):
        yy, xx = (y0 + oy) % fy, (x0 + ox) % fx
        return gx[yy, xx] * (dx - ox) + gy[yy, xx] * (dy - oy)

    sx, sy = dx * dx * dx * (dx * (dx * 6 - 15) + 10), dy * dy * dy * (dy * (dy * 6 - 15) + 10)
    top = corner(0, 0) * (1 - sx) + corner(0, 1) * sx
    bottom = corner(1, 0) * (1 - sx) + corner(1, 1) * sx
    return (top * (1 - sy) + bottom * sy) * 1.5


def fbm(h, w, fy, fx, seed, octaves=5, gain=0.5):
    total, amp, norm = np.zeros((h, w)), 1.0, 0.0
    for o in range(octaves):
        if fy * 2**o > h or fx * 2**o > w:
            break
        total += amp * perlin(h, w, fy * 2**o, fx * 2**o, seed + o * 17)
        norm += amp
        amp *= gain
    return total / norm


def hex_rgb(s):
    s = s.lstrip("#")
    return np.array([int(s[i : i + 2], 16) for i in (0, 2, 4)]) / 255.0


def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def mix(a, b, t):
    t = np.asarray(t)[..., None]
    return a * (1 - t) + b * t


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def normal_from_height(height, metres):
    """height in metres, image covers `metres` in both directions."""
    h, w = height.shape
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * w / (2 * metres)
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * h / (2 * metres)
    n = np.stack([-dx, dy, np.ones_like(dx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def save(name, img, quality=90):
    img = np.clip(img, 0, 1)
    dither = rng(1).uniform(-0.5, 0.5, img.shape) / 255
    data = np.clip((img + dither) * 255 + 0.5, 0, 255).astype(np.uint8)
    path = os.path.join(OUT, name + ".webp")
    Image.fromarray(data, "L" if data.ndim == 2 else "RGB").save(path, quality=quality, method=6)
    print(f"{name:18s} {data.shape[1]}x{data.shape[0]} {os.path.getsize(path) / 1024:7.0f} KB")


# ---------------------------------------------------------------- wood

def wood(along, across, seed, scale=1.0):
    """Grain value 0..1 (dark..light) and pore depth for coordinates in metres."""
    r = rng(seed)
    px, py = r.uniform(0, 50, 2)

    def n(fa, fc, s):
        a = (along * fa + px * (s + 1)) % 64
        c = (across * fc + py * (s + 1)) % 64
        base = _NOISE[s % len(_NOISE)]
        return ndi.map_coordinates(base, [c * 8, a * 8], order=1, mode="grid-wrap")

    warp = n(1.6, 3.0, 0) * 0.022 + n(5, 11, 1) * 0.004
    centre = r.uniform(-0.12, 0.12)
    d = np.sqrt((across - centre + warp) ** 2 + (0.02 + along * r.uniform(-0.05, 0.05)) ** 2)
    rings = 0.5 + 0.5 * np.sin(d * 2 * np.pi * r.uniform(55, 85) / scale + n(2, 6, 2) * 2.0)
    rings = rings**1.6
    fibre = n(14, 420, 3) * 0.5 + n(30, 900, 4) * 0.35
    pores = smooth(0.42, 0.75, n(26, 640, 5)) * smooth(-0.3, 0.5, rings - 0.3 + n(3, 9, 6))
    tone = 0.55 + 0.26 * (rings - 0.5) + 0.2 * fibre + 0.2 * n(1.2, 7, 7)
    return np.clip(tone - 0.3 * pores, 0, 1), pores


_NOISE = [perlin(512, 512, 64, 64, 900 + i) for i in range(8)]


def tex_parquet():
    size, cells = 2048, 12  # 12 x 12 cells of one plank width, herringbone with length = 6 widths
    n, plank = cells // 2, 0.09
    metres = cells * plank
    y, x = np.meshgrid((np.arange(size) + 0.5) / size * cells, (np.arange(size) + 0.5) / size * cells, indexing="ij")
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    k = (i - j) % (2 * n)
    flat = k < n
    along = np.where(flat, x - (i - k), y - (j - (2 * n - 1 - k)))
    across = np.where(flat, y - j, x - i)
    start = np.where(flat, (i - k) % (2 * n), (j - (2 * n - 1 - k)) % (2 * n))
    lane = np.where(flat, j % (2 * n), i % (2 * n) + 100)
    ids = lane * 1000 + start
    colour, height, rough = np.zeros((size, size, 3)), np.zeros((size, size)), np.zeros((size, size))
    dark, light = lin(hex_rgb("#523320")), lin(hex_rgb("#bb8f5e"))
    for q, pid in enumerate(np.unique(ids)):
        m = ids == pid
        r = rng(5000 + q)
        tone, pores = wood(along[m] * plank, (across[m] - 0.5) * plank, 7000 + q)
        t = np.clip(tone + r.uniform(-0.16, 0.16), 0, 1)
        c = mix(dark, light, t) * (1 + r.uniform(-0.1, 0.1) * np.array([1.0, 0.7, 0.35]))
        colour[m] = c
        height[m] = -pores * 0.00012 + tone * 0.00005 + r.uniform(-1, 1) * 0.00012 + (across[m] - 0.5) * r.uniform(-1, 1) * 0.0004 + (along[m] - n / 2) * r.uniform(-1, 1) * 0.0001
        rough[m] = 0.26 + pores * 0.25 - tone * 0.05 + r.uniform(-0.03, 0.03)
    edge = np.minimum(np.minimum(across, 1 - across), np.minimum(along, n - along)) * plank
    gap = 1 - smooth(0.0002, 0.0012, edge)
    colour *= (1 - 0.8 * gap)[..., None]
    height -= (1 - smooth(0.0, 0.0022, edge)) * 0.0006
    wear = fbm(size, size, 4, 4, 77, 6)
    rough = np.clip(rough + gap * 0.4 + 0.07 * wear + 0.05 * np.abs(fbm(size, size, 24, 24, 78, 4)), 0.12, 1)
    save("parquet", srgb(colour), 88)
    save("parquet_n", normal_from_height(ndi.gaussian_filter(height, 0.7, mode="wrap"), metres), 90)
    save("parquet_r", rough, 85)


def tex_walnut():
    """Tiling furniture veneer, grain along U, 1 m x 1 m."""
    h = w = 1024
    warp = fbm(h, w, 5, 2, 11, 4)
    y = np.arange(h)[:, None] / h
    flame = np.sin((y * 9 + warp * 1.3 + 0.35 * np.sin(2 * np.pi * y + warp * 2)) * 2 * np.pi)
    lines = np.sin((y * 46 + warp * 5.5) * 2 * np.pi)
    fibre = fbm(h, w, 256, 6, 12, 2, 0.7)
    pores = smooth(0.28, 0.6, perlin(h, w, 300, 14, 13)) * smooth(-0.4, 0.6, lines)
    tone = np.clip(0.5 + 0.17 * flame + 0.13 * lines + 0.22 * fibre + 0.12 * fbm(h, w, 3, 2, 14, 3) - 0.28 * pores, 0, 1)
    colour = mix(lin(hex_rgb("#3b2417")), lin(hex_rgb("#9a6c47")), tone)
    save("walnut", srgb(colour), 90)
    save("walnut_n", normal_from_height(ndi.gaussian_filter(-pores * 0.00016 + 0.00002 * fibre, 0.6, mode="wrap"), 1.0), 90)
    save("walnut_r", np.clip(0.34 + 0.22 * pores - 0.06 * tone + 0.05 * fbm(h, w, 6, 6, 15, 4), 0.1, 1), 85)


# ---------------------------------------------------------------- drawn ornaments

def ellipse(d, cx, cy, rx, ry, fill=255):
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=fill)


def bezier(points, steps=40):
    """Piecewise quadratic path through control points: [p0, c, p1, c, p2, ...]"""
    out = []
    for i in range(0, len(points) - 2, 2):
        p0, c, p1 = map(np.array, points[i : i + 3])
        t = np.linspace(0, 1, steps, endpoint=False)[:, None]
        out.append((1 - t) ** 2 * p0 + 2 * t * (1 - t) * c + t * t * p1)
    return [tuple(p) for p in np.concatenate(out)] + [tuple(points[-1])]


def stroke(d, pts, width, fill=255):
    d.line(pts, fill=fill, width=int(max(1, round(width))), joint="curve")
    for p in pts[:: max(1, len(pts) // 60)] + [pts[-1]]:
        ellipse(d, p[0], p[1], width / 2, width / 2, fill)


def draw_cat(d, cx, base, s, flip=1, fill=255):
    """A small sitting cat, seen from behind, tail to one side; s = height."""
    P = lambda x, y: (cx + flip * x * s, base - y * s)
    d.polygon(bezier([P(-0.2, 0), P(-0.33, 0.25), P(-0.15, 0.52), P(-0.1, 0.62), P(-0.12, 0.68), P(0, 0.72), P(0.12, 0.68), P(0.1, 0.62), P(0.15, 0.52), P(0.33, 0.25), P(0.2, 0), P(0, -0.03), P(-0.2, 0)]), fill=fill)
    ellipse(d, *P(0, 0.76), 0.16 * s, 0.135 * s, fill)
    for q in (-1, 1):
        d.polygon([P(q * 0.155, 0.79), P(q * 0.135, 1.0), P(q * 0.02, 0.88)], fill=fill)
    stroke(d, bezier([P(0.16, 0.03), P(0.46, -0.03), P(0.46, 0.2), P(0.46, 0.36), P(0.34, 0.36)]), 0.055 * s, fill)


def draw_flake(d, cx, cy, r, width, fill=255):
    for k in range(6):
        a = np.pi / 3 * k + np.pi / 6
        u, v = np.array([np.cos(a), np.sin(a)]), np.array([-np.sin(a), np.cos(a)])
        c = np.array([cx, cy])
        stroke(d, [tuple(c), tuple(c + u * r)], width, fill)
        for f, l in ((0.42, 0.26), (0.68, 0.2)):
            for q in (-1, 1):
                stroke(d, [tuple(c + u * r * f), tuple(c + u * r * (f + l * 0.75) + v * q * r * l)], width * 0.8, fill)
        ellipse(d, *(c + u * r * 1.05), width * 0.95, width * 0.95, fill)


def draw_sprig(d, p0, p1, bend, needles, length, width, fill=255):
    p0, p1 = np.array(p0, float), np.array(p1, float)
    n = np.array([-(p1 - p0)[1], (p1 - p0)[0]])
    path = np.array(bezier([tuple(p0), tuple((p0 + p1) / 2 + n * bend), tuple(p1)], 60))
    stroke(d, [tuple(p) for p in path], width * 1.3, fill)
    for i in np.linspace(3, 58, needles).astype(int):
        t = path[min(i + 1, 60)] - path[i - 1]
        t /= np.linalg.norm(t) + 1e-9
        s = np.array([-t[1], t[0]])
        l = length * (1 - 0.55 * abs(i / 60 - 0.35))
        for q in (-1, 1):
            stroke(d, [tuple(path[i]), tuple(path[i] + (t * 0.75 + s * q) * l)], width, fill)


def tex_wallpaper():
    """Gold ogee lattice on pine green; snowflakes and, if one looks closely, cats. 0.64 m x 0.64 m."""
    W, ss = 1024, 3
    S = W * ss
    im = Image.new("L", (S * 3, S * 3), 0)
    d = ImageDraw.Draw(im)
    for ty in range(-1, 3):
        for tx in range(-1, 3):
            for hx, hy in ((0, 0), (0.5, 0.5)):
                cx, cy = (tx + hx + 0.25) * S, (ty + hy + 0.25) * S
                for q in (-1, 1):  # ogee frame made from two pine sprigs
                    top, mid, bottom = (cx, cy - 0.5 * S), (cx + q * 0.25 * S, cy), (cx, cy + 0.5 * S)
                    draw_sprig(d, mid, top, -0.16 * q, 26, 0.03 * S, 0.0034 * S)
                    draw_sprig(d, mid, bottom, 0.16 * q, 26, 0.03 * S, 0.0034 * S)
                ellipse(d, cx + 0.25 * S, cy, 0.012 * S, 0.012 * S)
                ellipse(d, cx - 0.25 * S, cy, 0.012 * S, 0.012 * S)
                if hx == 0:
                    draw_flake(d, cx, cy, 0.115 * S, 0.0068 * S)
                else:
                    draw_cat(d, cx - 0.008 * S, cy + 0.085 * S, 0.17 * S)
                    for k in range(5):
                        a = np.pi * (0.18 + 0.16 * k)
                        ellipse(d, cx + np.cos(a) * 0.135 * S, cy + 0.0 * S - np.sin(a) * 0.145 * S, 0.0058 * S, 0.0058 * S)
    im = im.crop((S, S, 2 * S, 2 * S)).resize((W, W), Image.LANCZOS)
    mask = np.asarray(im) / 255.0
    worn = smooth(-0.55, 0.15, fbm(W, W, 7, 7, 21, 6) + 0.25)
    gold = mask * (0.55 + 0.45 * worn)
    linen = perlin(W, W, 256, 32, 22) * 0.5 + perlin(W, W, 32, 256, 23) * 0.5
    green = lin(hex_rgb("#1d483b")) * (1 + 0.14 * fbm(W, W, 4, 4, 24, 5) + 0.09 * linen)[..., None]
    colour = mix(green, lin(hex_rgb("#b98f4c")), gold)
    save("wallpaper", srgb(colour), 90)
    save("wallpaper_r", np.clip(0.78 - 0.4 * gold + 0.06 * linen, 0, 1), 85)
    save("wallpaper_m", gold, 85)
    save("wallpaper_n", normal_from_height(ndi.gaussian_filter(mask, 1.1, mode="wrap") * 0.0006 + linen * 0.00006, 0.64), 88)


def tex_rug():
    """The carpet in the middle of the room, 3.4 m x 2.4 m. Not tiling."""
    W, H, ss = 2048, 1446, 2
    w, h = W * ss, H * ss
    red, deep, cream, green, gold, navy = [tuple((np.array(hex_rgb(c)) * 255).astype(int)) for c in ("#6d1a26", "#4a0f1b", "#d9c8a0", "#1d4a3d", "#b98a43", "#141f3a")]
    im = Image.new("RGB", (w, h), red)
    d = ImageDraw.Draw(im)
    u = h / 100.0

    def frame(inset, colour, width):
        d.rectangle([inset * u, inset * u, w - inset * u, h - inset * u], outline=colour, width=int(width * u))

    d.rectangle([0, 0, w, h], fill=deep)
    frame(1.2, gold, 0.5)
    d.rectangle([2.4 * u, 2.4 * u, w - 2.4 * u, h - 2.4 * u], fill=navy)
    # main border: alternating firs and flakes
    band = 7.6
    count_x, count_y = 22, 15
    for edge in range(4):
        n = count_x if edge % 2 == 0 else count_y
        for k in range(n):
            f = (k + 0.5) / n
            if edge % 2 == 0:
                cx, cy = (2.4 + f * (w / u - 4.8)) * u, (band if edge == 0 else h / u - band) * u
            else:
                cx, cy = (band if edge == 1 else w / u - band) * u, (13 + f * (h / u - 26)) * u
            if k % 2:
                draw_flake(d, cx, cy, 2.7 * u, 0.42 * u, cream)
            else:
                for t in range(3):
                    s = (2.6 - 0.62 * t) * u
                    y0 = cy + (2.2 - 1.6 * t) * u
                    d.polygon([(cx - s, y0), (cx, y0 - 2.5 * u), (cx + s, y0)], fill=(green if k % 4 else gold))
                d.rectangle([cx - 0.35 * u, cy + 2.2 * u, cx + 0.35 * u, cy + 3.2 * u], fill=gold)
    d.rectangle([12.8 * u, 12.8 * u, w - 12.8 * u, h - 12.8 * u], fill=red)
    frame(12.8, cream, 0.55)
    frame(14.2, gold, 0.45)
    # field: diamond lattice with small stars
    for gy in np.arange(18, h / u - 14, 7.2):
        for q, gx in enumerate(np.arange(18, w / u - 14, 7.2)):
            ox = 3.6 if int(round((gy - 18) / 7.2)) % 2 else 0
            x, y = (gx + ox) * u, gy * u
            if x > w - 16 * u:
                continue
            s = 1.5 * u
            d.polygon([(x, y - s), (x + s, y), (x, y + s), (x - s, y)], fill=deep)
            ellipse(d, x, y, 0.42 * u, 0.42 * u, gold)
    # medallion: midnight sky with the twin peaks
    cx, cy = w / 2, h / 2
    for r, c in ((30, gold), (29.2, deep), (27.8, cream), (27.1, navy)):
        pts = []
        for a in np.linspace(0, 2 * np.pi, 720, endpoint=False):
            rr = r * (1 + 0.045 * abs(np.cos(8 * a)) ** 0.7)
            pts.append((cx + np.cos(a) * rr * 1.28 * u, cy + np.sin(a) * rr * u))
        d.polygon(pts, fill=c)
    draw_flake(d, cx, cy, 17.5 * u, 1.05 * u, cream)
    for k in range(12):
        a = 2 * np.pi * k / 12
        x, y = cx + np.cos(a) * 29 * u, cy + np.sin(a) * 22.5 * u
        d.polygon([(x, y - 1.6 * u), (x + 0.5 * u, y - 0.5 * u), (x + 1.6 * u, y), (x + 0.5 * u, y + 0.5 * u), (x, y + 1.6 * u), (x - 0.5 * u, y + 0.5 * u), (x - 1.6 * u, y), (x - 0.5 * u, y - 0.5 * u)], fill=gold)
    for sx in (-1, 1):
        for sy in (-1, 1):
            draw_cat(d, cx + sx * (w / 2 - 20.5 * u), cy + sy * (h / 2 - 22 * u) + 4.2 * u, 8.6 * u, sx, navy)
    img = np.asarray(im.resize((W, H), Image.LANCZOS)) / 255.0
    # knots: jitter the picture a little, stripe it by rows, fade it unevenly
    y, x = np.meshgrid(np.arange(H), np.arange(W), indexing="ij")
    jx, jy = rng(31).normal(0, 0.9, (2, H, W))
    img = np.stack([ndi.map_coordinates(img[..., c], [y + jy, x + jx], order=1, mode="nearest") for c in range(3)], -1)
    pile = ndi.gaussian_filter(rng(32).normal(0, 1, (H, W)), (0.6, 0.9)) * 0.16 + 0.05 * np.sin(y * 2 * np.pi / 4)
    fade = fbm(1024, 1024, 3, 3, 33, 5)
    fade = np.asarray(Image.fromarray(fade.astype(np.float32)).resize((W, H)))
    colour = lin(img) * (1 + pile + 0.18 * fade)[..., None]
    colour = mix(colour, np.array([0.18, 0.13, 0.08]), np.clip(0.06 + 0.1 * fade, 0, 0.3))
    save("rug", srgb(colour), 86)


# ---------------------------------------------------------------- soft surfaces

def tex_weave():
    """Linen weave, 0.1 m tile."""
    n = 512
    threads = 40
    y, x = np.meshgrid(np.arange(n) / n, np.arange(n) / n, indexing="ij")
    wob = fbm(n, n, 8, 8, 41, 3) * 0.12
    a = np.abs(np.sin(np.pi * threads * x + wob))
    b = np.abs(np.sin(np.pi * threads * y + wob))
    checker = np.sign(np.sin(np.pi * threads * x) * np.sin(np.pi * threads * y))
    height = np.where(checker > 0, a, b) * (0.8 + 0.35 * perlin(n, n, 40, 5, 42) + 0.35 * perlin(n, n, 5, 40, 43))
    save("weave_n", normal_from_height(ndi.gaussian_filter(height, 1, mode="wrap") * 0.00042, 0.1), 86)
    save("weave", np.clip(0.8 + 0.2 * height, 0, 1), 85)


def tex_velvet():
    """Crushed pile: soft bright and dark patches where the pile leans. 0.8 m tile."""
    n = 1024
    lean = fbm(n, n, 5, 5, 51, 4) + 0.35 * fbm(n, n, 20, 20, 52, 3)
    fine = ndi.gaussian_filter(rng(53).normal(0, 1, (n, n)), 0.8, mode="wrap")
    save("velvet", np.clip(0.72 + 0.32 * lean + 0.07 * fine, 0, 1), 85)
    save("velvet_n", normal_from_height((0.0016 * ndi.gaussian_filter(lean, 3, mode="wrap") + 0.00005 * fine), 0.8), 86)


def tex_leather():
    """0.4 m tile."""
    from scipy.spatial import cKDTree

    n = 512
    pts = rng(61).uniform(0, 1, (1500, 2))
    tiled = np.concatenate([pts + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    y, x = np.meshgrid(np.arange(n) / n, np.arange(n) / n, indexing="ij")
    warp = np.stack([fbm(n, n, 12, 12, 62, 3), fbm(n, n, 12, 12, 63, 3)], -1) * 0.012
    dist, _ = cKDTree(tiled).query(np.stack([y, x], -1) + warp, k=2)
    crease = smooth(0.0, 0.011, dist[..., 1] - dist[..., 0])
    height = crease * 0.00022 + fbm(n, n, 6, 6, 64, 5) * 0.0004
    save("leather_n", normal_from_height(height, 0.4), 86)
    save("leather", np.clip(0.62 + 0.3 * crease + 0.14 * fbm(n, n, 4, 4, 65, 5), 0, 1), 85)


def tex_plaster():
    """Hand-painted plaster / wood paint: brush marks and a little orange peel. 1.2 m tile."""
    n = 1024
    brush = perlin(n, n, 128, 5, 71) * 0.5 + perlin(n, n, 230, 9, 72) * 0.3
    peel = fbm(n, n, 60, 60, 73, 2)
    height = 0.00005 * brush + 0.00007 * peel + 0.0006 * fbm(n, n, 4, 4, 74, 3)
    save("paint_n", normal_from_height(height, 1.2), 88)
    save("paint", np.clip(0.9 + 0.06 * fbm(n, n, 5, 5, 75, 5) + 0.03 * brush, 0, 1), 85)


def tex_snow():
    """Fresh snow, 1 m tile."""
    n = 1024
    grain = ndi.gaussian_filter(rng(81).normal(0, 1, (n, n)), 1.0, mode="wrap")
    height = 0.012 * fbm(n, n, 4, 4, 82, 5) + 0.0011 * fbm(n, n, 40, 40, 83, 4) + 0.0005 * grain
    save("snow_n", normal_from_height(height, 1.0), 88)
    save("snow", np.clip(0.93 + 0.1 * fbm(n, n, 6, 6, 84, 5) + 0.02 * grain, 0, 1), 85)


def tex_metal():
    """Fine scratches and finger marks for brass, as roughness. 0.5 m tile."""
    n = 1024
    im = Image.new("L", (n * 3, n * 3), 0)
    d = ImageDraw.Draw(im)
    r = rng(91)
    for _ in range(700):
        x, y, a, l = r.uniform(0, n), r.uniform(0, n), r.uniform(0, np.pi), r.uniform(20, 160)
        for ox in range(3):
            for oy in range(3):
                d.line([x + ox * n, y + oy * n, x + ox * n + np.cos(a) * l, y + oy * n + np.sin(a) * l], fill=int(r.uniform(50, 160)))
    scratch = np.asarray(im.crop((n, n, 2 * n, 2 * n)).filter(ImageFilter.GaussianBlur(0.6))) / 255.0
    save("metal_r", np.clip(0.2 + 0.16 * smooth(-0.3, 0.6, fbm(n, n, 5, 5, 92, 6)) + 0.16 * scratch, 0, 1), 85)


def tex_frost():
    """Ice ferns that grow in from the edges of one window pane. Grey = amount of ice. Not tiling."""
    n, ss = 1024, 2
    N = n * ss
    im = Image.new("L", (N, N), 0)
    d = ImageDraw.Draw(im)
    r = rng(101)

    def fern(x, y, a, length, width, depth, curl):
        steps = max(6, int(length / 9))
        side = 1
        for i in range(steps):
            f = 1 - i / steps
            nx, ny = x + np.cos(a) * length / steps, y + np.sin(a) * length / steps
            d.line([x, y, nx, ny], fill=int(70 + 150 * f), width=max(1, int(width * f)))
            if depth and i % 2 == 0 and i > 0:
                for q in (side, -side):
                    fern(nx, ny, a + q * r.uniform(0.75, 1.05), length * f * r.uniform(0.3, 0.46), width * 0.6, depth - 1, curl * -0.6)
            a += curl / steps + r.normal(0, 0.03)
            x, y, side = nx, ny, -side

    for _ in range(46):
        e, t = r.integers(0, 4), r.uniform(0, 1)
        weight = (0.45, 0.75, 1.25, 0.75)[e]  # top, right, bottom, left: heaviest at the sill
        near = abs(t - 0.5) * 2  # corners freeze first
        length = N * weight * (0.1 + 0.26 * near**1.5) * r.uniform(0.7, 1.2)
        x, y, a = [(t * N, 0, np.pi / 2), (N, t * N, np.pi), (t * N, N, -np.pi / 2), (0, t * N, 0)][e]
        fern(x, y, a + r.uniform(-0.7, 0.7), length, 5, 2, r.uniform(-1.2, 1.2))
    ferns = np.asarray(im.resize((n, n), Image.LANCZOS)) / 255.0
    y, x = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, n), indexing="ij")
    edge = np.minimum(np.minimum(x, 1 - x), np.minimum(y * 1.6, (1 - y) * 0.75))
    haze = smooth(0.17, 0.0, edge + 0.07 * fbm(n, n, 5, 5, 102, 5))
    grain = 0.75 + 0.35 * fbm(n, n, 60, 60, 103, 3)
    save("frost", np.clip(ferns * 0.9 * smooth(0.5, 0.05, edge) + haze * 0.7 * grain, 0, 1), 84)


ALL = {k[4:]: v for k, v in list(globals().items()) if k.startswith("tex_")}
if __name__ == "__main__":
    for name in sys.argv[1:] or ALL:
        ALL[name]()
