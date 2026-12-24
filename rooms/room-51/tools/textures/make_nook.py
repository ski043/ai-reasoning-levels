"""Hand-made textures for props/nook.py. Run with Blender's bundled Python (it has numpy).

nook_set_{c,n,r}.png    one 2048 atlas: walnut shell, candy, thread, marble, acorn cap, sugar, cotton, crumb, horn, plain colours
nook_crochet_{c,n,r}    a tile of crochet with real holes (alpha)

props/nook.py imports this file for CELLS / SWATCHES (where things are in the atlas) and for the walnut shape, so that the
painted wrinkles and the modelled wrinkles are the same wrinkles.
"""
import os, struct, zlib
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
SIZE = 2048
PAD = 10
# name: (x, y, w, h) in pixels from the top left. Every cell has PAD pixels of bleed inside its border.
CELLS = {
    "walnut": (0, 0, 1536, 384),
    "walnut_in": (0, 384, 1536, 256),
    "candy": (1536, 0, 512, 512),
    "thread": (1536, 512, 512, 512),
    "marble": (0, 640, 1024, 512),
    "acorn": (1024, 640, 512, 512),
    "sugar": (0, 1152, 640, 640),
    "cotton": (640, 1152, 640, 640),
    "crumb": (1280, 1152, 384, 384),
    "horn": (1664, 1152, 384, 384),
    "boxwood": (1280, 1664, 768, 384),
}
# name: (colour, roughness); 64 px squares from (1280, 1536)
SWATCHES = {
    "pink": ("#d98a86", 0.32), "dark": ("#2a1a12", 0.45), "whisker": ("#efe6d6", 0.5), "black": ("#15110f", 0.5),
    "matchred": ("#a52a22", 0.85), "burnt": ("#1d1613", 0.95), "pearl": ("#f2e9db", 0.18), "pearlred": ("#a8161c", 0.14),
    "gold": ("#c79a3c", 0.6), "cream": ("#eadfc8", 0.85), "cocoa": ("#3a1c10", 0.12), "enamel": ("#a3191c", 0.22),
    "steel": ("#7d8a94", 0.35), "twig": ("#5b4029", 0.85), "greenthread": ("#2c6146", 0.8), "redthread": ("#a01c22", 0.8),
    "choc": ("#2c1509", 0.4), "sugarwhite": ("#f7f1e6", 0.5), "lid": ("#c08a78", 0.6), "tongue": ("#e59a96", 0.35),
}


def swatch_px(name):
    i = list(SWATCHES).index(name)
    return 1280 + (i % 12) * 64, 1536 + (i // 12) * 64


# ---------------------------------------------------------------- helpers


def save(name, a):
    a = np.clip(a, 0, 1)
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, 2)
    a = (a * 255 + 0.5).astype(np.uint8)
    h, w, k = a.shape
    raw = b"".join(b"\0" + a[y].tobytes() for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(os.path.join(OUT, name + ".png"), "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6 if k == 4 else 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def col(h):
    return np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def ramp(t, *stops):
    t = np.clip(t, 0, 1)
    k = len(stops) - 1
    xs = np.linspace(0, 1, k + 1)
    cs = np.array([col(s) for s in stops])
    return np.stack([np.interp(t, xs, cs[:, c]) for c in range(3)], -1)


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def perlin(p, seed=0):
    """Gradient noise at any array of 3D points, about -1..1."""
    rng = np.random.default_rng(seed + 1000)
    perm = np.tile(rng.permutation(256), 2)
    g = rng.standard_normal((256, 3))
    g /= np.linalg.norm(g, axis=1, keepdims=True)
    p = np.asarray(p, dtype=np.float64)
    i = np.floor(p).astype(int)
    f = p - i
    u = f * f * f * (f * (f * 6 - 15) + 10)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = perm[(perm[(perm[(i[..., 0] + dx) & 255] + i[..., 1] + dy) & 255] + i[..., 2] + dz) & 255]
                w = (u[..., 0] if dx else 1 - u[..., 0]) * (u[..., 1] if dy else 1 - u[..., 1]) * (u[..., 2] if dz else 1 - u[..., 2])
                out = out + w * (g[h] * (f - (dx, dy, dz))).sum(-1)
    return out * 1.6


def fbm(p, seed=0, octaves=4, gain=0.5):
    out, a, n = 0, 1.0, 0
    for o in range(octaves):
        out = out + perlin(np.asarray(p) * 2 ** o, seed + o) * a
        n += a
        a *= gain
    return out / n


def torus_pts(w, h, ru=1.0, rv=1.0):
    """Points on a flat-ish torus: noise sampled there tiles in both directions."""
    v, u = np.mgrid[0:h, 0:w]
    a, b = u / w * 2 * np.pi, v / h * 2 * np.pi
    R = 3.0 * ru
    return np.stack([(R + rv * np.cos(b)) * np.cos(a), (R + rv * np.cos(b)) * np.sin(a), rv * np.sin(b)], -1)


def tile_noise(n, seed, size, beta=1.0, sy=None):
    """Tileable noise by filtering white noise; size = feature size in pixels."""
    rng = np.random.default_rng(seed)
    f = np.fft.rfft2(rng.standard_normal((n, n)))
    fy, fx = np.fft.fftfreq(n)[:, None], np.fft.rfftfreq(n)[None]
    r = np.sqrt((fx * size) ** 2 + (fy * (sy or size)) ** 2)
    f *= 1 / (1 + (r * 3) ** (beta * 2))
    f[0, 0] = 0
    x = np.fft.irfft2(f, s=(n, n))
    return x / x.std()


def normal_map(h, su=1.0, sv=1.0):
    """h and su, sv (size of one pixel) in the same unit. Row 0 is the top (v = 1)."""
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * su)
    gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * sv)
    v = np.stack([-gx, -gy, np.ones_like(h)], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True) * 0.5 + 0.5


# ---------------------------------------------------------------- the walnut

WA, WB, WC = 0.525, 0.425, 0.415  # half length, half width, depth


def walnut_point(u, v):
    """Outside of the half shell without wrinkles. u = turn (0 = +x, the pointed end), v = 0 at the rim .. 1 at the bottom."""
    t, f = np.asarray(u) * 2 * np.pi, np.asarray(v) * np.pi / 2
    r = np.cos(f) ** 0.80
    ct, st = np.cos(t), np.sin(t)
    a = np.abs(np.angle(np.exp(1j * t)))
    x = WA * np.sign(ct) * np.abs(ct) ** 0.94 + 0.055 * np.exp(-(a / 0.30) ** 2) * (1 - 0.6 * np.asarray(v))
    y = WB * np.sign(st) * np.abs(st) ** 0.94
    return np.stack([x * r, y * r, -WC * np.sin(f) ** 0.92], -1)


def walnut_height(p):
    """Wrinkles in world units, about -0.030 .. 0.010."""
    q = np.asarray(p) * (4.0, 9.0, 9.0)
    w = np.stack([perlin(q * 0.7 + 11, 1), perlin(q * 0.7 + 23, 2), perlin(q * 0.7 + 37, 3)], -1)
    q = q + w * 1.0
    n1, n2, n3 = perlin(q, 5), perlin(q * 1.9 + 5, 6), perlin(q * 4.2 + 9, 7)
    big = np.exp(-np.abs(n1 / 0.085) ** 1.5)
    mid = np.exp(-np.abs(n2 / 0.10) ** 1.5) * (1 - big * 0.6)
    pits = np.clip(n3 - 0.35, 0, 1)
    return -0.0185 * big - 0.0080 * mid + 0.013 * np.abs(n1) * (1 - big) - 0.010 * pits + 0.0040 * n3, big, mid


def n_fine(p):
    return fbm(np.asarray(p) * (26, 40, 40), 45, 3)


def walnut_cell(w, h):
    v, u = np.mgrid[0:h, 0:w]
    u, v = (u - PAD) / (w - 2 * PAD), np.clip(1 - (v - PAD) / (h - 2 * PAD), 0, 1)  # v = 0 (rim) at the bottom of the picture
    v = 1 - v  # ... as v in the atlas grows upwards from the bottom of the shell to the rim
    p = walnut_point(u, v)
    hgt, big, mid = walnut_height(p)
    su = np.maximum(np.linalg.norm(np.roll(p, -1, 1) - np.roll(p, 1, 1), axis=-1) / 2, 4e-4)
    sv = np.maximum(np.abs(np.gradient(p, axis=0)), 0)
    sv = np.maximum(np.linalg.norm(sv, axis=-1), 4e-4)
    n = normal_map(hgt, su, sv)
    tone = 0.62 + 0.30 * fbm(p * (4, 9, 9), 31, 3) + 0.14 * fbm(p * 60, 41, 2)
    c = ramp(tone, "#80603f", "#a98660", "#c6a47b", "#dcc19b")
    dark = np.clip(0.52 * big ** 2.2 + 0.24 * mid ** 1.8 + 0.25 * np.clip(-n_fine(p), 0, 1), 0, 1)[..., None]
    c = c * (1 - dark) + col("#583a22") * dark
    rim = smooth(v, 0.055, 0.0)[..., None] * 0.35
    c = c * (1 - rim) + col("#d9b27c") * rim
    r = 0.62 + 0.25 * dark[..., 0] - 0.06 * (tone - 0.6)
    return c, n, r


def walnut_in_cell(w, h):
    """Inside of the shell: v = 1 at the cut edge, 0 at the bottom."""
    v, u = np.mgrid[0:h, 0:w]
    u, v = (u - PAD) / (w - 2 * PAD), 1 - np.clip((v - PAD) / (h - 2 * PAD), 0, 1)
    p = walnut_point(u, 1 - v)
    q = p * (6, 11, 11)
    veins = np.exp(-(perlin(q + perlin(q[..., [1, 2, 0]] * 0.7, 3)[..., None] * 0.8, 61) / 0.05) ** 2)
    t = 0.66 + 0.20 * fbm(p * 9, 62, 4) + 0.10 * fbm(p * (18, 70, 70), 64, 3)
    c = ramp(t, "#a87b4a", "#cfa572", "#e3c79a", "#eedbb8")
    c = c * (1 - 0.34 * veins[..., None]) + col("#8a5a32") * 0.34 * veins[..., None]
    edge = smooth(v, 0.86, 0.90)[..., None]  # the sawn edge: darker line, then pale wood
    grain = fbm(p * (90, 90, 30), 66, 2)[..., None]
    c = c * (1 - edge) + (col("#d3a468") + grain * 0.10) * edge
    line = np.exp(-((v - 0.875) / 0.012) ** 2)[..., None] * 0.35
    c = c * (1 - line) + col("#6b4020") * line
    hgt = 0.004 * fbm(p * 14, 63, 3) + 0.003 * veins + 0.0014 * fbm(p * 80, 65, 2)
    n = normal_map(hgt, 0.0021, 0.0021)
    return c, n, 0.52 + 0.1 * edge[..., 0] + 0.05 * fbm(p * 20, 67, 2)


# ---------------------------------------------------------------- the other cells (all but marble and button tile inside the padding)


def padded(fn, w, h):
    """fn(w, h) makes a tile that wraps; this repeats PAD pixels of it on every side."""
    c, n, r = fn(w - 2 * PAD, h - 2 * PAD)
    p = lambda a: np.pad(a, ((PAD, PAD), (PAD, PAD)) + ((0, 0),) * (a.ndim - 2), mode="wrap")
    return p(c), p(n), p(np.broadcast_to(r, c.shape[:2]))


def candy(w, h):
    v, u = np.mgrid[0:h, 0:w] / h
    wob = tile_noise(w, 71, 200, 2.2) * 0.006
    s = (u + v + wob) % 1.0
    red = np.maximum(smooth(s, 0.05, 0.062) * smooth(s, 0.455, 0.443), smooth(s, 0.80, 0.808) * smooth(s, 0.835, 0.827))
    green = smooth(s, 0.63, 0.638) * smooth(s, 0.682, 0.674)
    cloud = tile_noise(w, 72, 150, 2.0, 60)
    white = ramp(0.6 + cloud * 0.13, "#ecdccb", "#f7efe4", "#fffaf2")
    # sugar lets a little of the neighbouring colour bleed through
    glowr = np.exp(-(np.minimum(np.abs(s - 0.455), np.abs(s - 0.05)) / 0.035) ** 2)[..., None]
    white = white * (1 - glowr * 0.20) + col("#e9776c") * glowr * 0.20
    streak = tile_noise(w, 73, 3, 1.0, 160)
    rc = ramp(0.55 + cloud * 0.14 + streak * 0.05, "#8c0d14", "#b8141d", "#d3262b")
    gc = ramp(0.5 + cloud * 0.12, "#1d5b38", "#2f7f50")
    c = white * (1 - red[..., None]) + rc * red[..., None]
    c = c * (1 - green[..., None]) + gc * green[..., None]
    hgt = red * 0.6 + cloud * 0.8 + tile_noise(w, 74, 26, 1.8) * 0.22
    return c, normal_map(hgt * 0.35), 0.13 + 0.03 * cloud + 0.05 * (tile_noise(w, 75, 60, 1.6) > 1.1)


def thread(w, h):
    """12 turns of twisted cotton. Grey: the colour is multiplied in below."""
    v, u = np.mgrid[0:h, 0:w]
    n = 12
    wob = tile_noise(w, 81, 150, 2.4) * 0.10
    y = v / h * n + wob
    iy = np.floor(y).astype(int) % n
    f = y - np.floor(y)
    d = np.clip(1 - ((f - 0.5) / 0.5) ** 2, 0, 1) ** 0.5
    twist = np.sin((u / w * 26 + (f - 0.5) * 1.1 + iy * 0.37) * 2 * np.pi) * 0.5 + 0.5
    fuzz = tile_noise(w, 82, 9, 1.0, 3)
    tone = 0.95 - 0.10 * (np.sin(iy * 12.9) * 0.5 + 0.5)
    base = ramp(0.5 + 0.10 * tile_noise(w, 83, 180, 2.0), "#86121a", "#b41f27", "#c93436")
    c = base * ((0.22 + 0.78 * d ** 0.8) * (0.80 + 0.20 * twist) * tone + fuzz * 0.03)[..., None]
    return c, normal_map(d * 13 + twist * d * 2.2 + fuzz * 0.35, 1.0, 1.0), 0.62 + 0.1 * (1 - d)


def marble(w, h):
    """Swirled glass seen as a sphere map (u = turn, v = up)."""
    v, u = np.mgrid[0:h, 0:w]
    a, f = (u / w) * 2 * np.pi, (0.5 - (v + 0.5) / h) * np.pi
    p = np.stack([np.cos(f) * np.cos(a), np.cos(f) * np.sin(a), np.sin(f)], -1)
    tw = p[..., 2] * 2.3 + 0.35 * fbm(p * 1.4, 91, 3)
    x, y = p[..., 0] * np.cos(tw) - p[..., 1] * np.sin(tw), p[..., 0] * np.sin(tw) + p[..., 1] * np.cos(tw)
    s = x * 1.5 + 0.30 * fbm(np.stack([x, y, p[..., 2]], -1) * 2.6, 92, 4)
    base = ramp(0.5 + 0.5 * fbm(p * 2.2, 93, 3) + 0.25 * y, "#0c3b45", "#14606a", "#2f8f92", "#8cc9bd")
    band = lambda c0, wd, sf=0.03: smooth(np.abs(s - c0), wd + sf, wd)[..., None]
    fine = (0.5 + 0.5 * np.sin(s * 46 + 5 * fbm(p * 3, 94, 2)))[..., None]
    c = base
    for c0, wd, colr, k in ((-0.95, 0.10, "#f4ead2", 0.95), (-0.30, 0.17, "#f7eeda", 0.97), (-0.27, 0.075, "#c8232b", 1.0), (0.42, 0.12, "#e7a93a", 0.95), (0.60, 0.05, "#fbf4e2", 0.9), (1.05, 0.14, "#b81d28", 0.95)):
        m = band(c0, wd) * k
        c = c * (1 - m) + (col(colr) * (0.86 + 0.14 * fine)) * m
    seeds = smooth(perlin(p * 34, 95), 0.62, 0.74)[..., None]
    c = c * (1 - seeds * 0.5) + np.ones(3) * seeds * 0.5
    return c, normal_map(np.zeros((h, w))), 0.045 + 0.0 * s


def acorn(w, h):
    """Overlapping scales, 14 around and 8 up; the free tip of each scale points up (towards the rim)."""
    v, u = np.mgrid[0:h, 0:w]
    y = (1 - (v + 0.5) / h) * 8
    best, bright = np.full((h, w), -1.0), np.zeros((h, w))
    for k in range(-1, 10):
        row = np.floor(y).astype(int) + 1 - 0
        for r in (row, row - 1):
            x = u / w * 14 + (r % 2) * 0.5
            ix = np.floor(x)
            fx, fy = x - ix - 0.5, y - r + 1.15  # fy 0 at the root .. 1.6 at the tip
            width = 0.56 * np.sqrt(np.clip(1 - (np.clip(fy - 0.35, 0, None) / 1.2) ** 2, 0, 1))
            inside = np.abs(fx) < width
            dome = np.clip(1 - (fx / np.maximum(width, 1e-3)) ** 2, 0, 1) ** 0.6
            z = np.where(inside & (fy > -0.2) & (fy < 1.55), 0.35 * fy + 0.55 * dome, -1)
            rnd = np.modf(np.sin(ix % 14 * 12.99 + (r % 8) * 78.2) * 43758.5)[0]
            m = z > best
            best = np.where(m, z, best)
            bright = np.where(m, 0.45 + 0.28 * fy / 1.5 + 0.12 * rnd, bright)
        break
    best = np.clip(best, 0, None)
    fuzz = tile_noise(w, 101, 7, 1.0)
    c = ramp(bright + fuzz * 0.05, "#4a3220", "#7d5b39", "#a98658", "#cbb083") * (0.45 + 0.55 * np.clip(best / 0.8, 0, 1))[..., None]
    return c, normal_map(best * 17 + fuzz * 0.5), 0.85 + 0.02 * fuzz


def crystals(w, count, seed):
    """Tileable crystal grains: returns (nearest distance, cell random, per-cell slope x, y)."""
    rng = np.random.default_rng(seed)
    g = count
    pts = (np.stack(np.meshgrid(np.arange(g), np.arange(g)), -1) + rng.random((g, g, 2)) * 0.9) / g
    v, u = np.mgrid[0:w, 0:w] / w
    ci, cj = np.floor(u * g).astype(int), np.floor(v * g).astype(int)
    d1, d2, idx = np.full((w, w), 9.0), np.full((w, w), 9.0), np.zeros((w, w), int)
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            i, j = (ci + di) % g, (cj + dj) % g
            q = pts[j, i]
            dx, dy = np.abs(u - q[..., 0]), np.abs(v - q[..., 1])
            d = np.hypot(np.minimum(dx, 1 - dx), np.minimum(dy, 1 - dy)) * g
            nearer = d < d1
            d2 = np.where(nearer, d1, np.minimum(d2, d))
            idx = np.where(nearer, j * g + i, idx)
            d1 = np.where(nearer, d, d1)
    r = np.random.default_rng(seed + 1).random((g * g, 4))[idx]
    return d1, d2 - d1, r


def sugar(w, h):
    """A green gumdrop rolled in sugar."""
    d, edge, r = crystals(w, 62, 111)
    grain = (r[..., 0] < 0.80) & (edge > 0.06)
    jelly = ramp(0.5 + 0.18 * tile_noise(w, 112, 160, 2), "#0c3d22", "#175c35", "#2a7d4a")
    ice = ramp(r[..., 1], "#7fae8c", "#b9d6bd", "#eef5ea")
    k = (grain * (0.50 + 0.45 * r[..., 1]))[..., None]
    c = jelly * (1 - k) + ice * k
    hgt = np.where(grain, 2.2 + np.minimum(edge * 5, 2.5) + ((r[..., 2] - 0.5) * 3) * d, 0)
    v, u = np.mgrid[0:h, 0:w]
    return c, normal_map(hgt * 0.8), np.where(grain, 0.22 + 0.3 * r[..., 3], 0.45)


def cotton(w, h):
    """Cotton wool: soft clouds with a haze of fine curly fibres."""
    v, u = np.mgrid[0:h, 0:w]
    puff = tile_noise(w, 126, 120, 2.2)
    small = tile_noise(w, 125, 34, 1.8)
    ox, oy = tile_noise(w, 123, 46, 1.8) * 15, tile_noise(w, 124, 46, 1.8) * 15
    fibre = np.zeros((h, w))
    for k in range(3):  # contour lines of warped noise look like loose curls
        f = tile_noise(w, 127 + k, 40, 2.0)
        f = f[(v + oy * (k + 1) * 0.5).astype(int) % h, (u + ox).astype(int) % w]
        fibre = np.maximum(fibre, np.exp(-((np.modf(np.abs(f) * 5.5)[0] - 0.5) / 0.10) ** 2) * (0.5 + 0.5 * smooth(tile_noise(w, 137 + k, 60, 1.8), -0.4, 0.8)))
    c = ramp(0.60 + puff * 0.12 + small * 0.07 + fibre * 0.10, "#d9cdb9", "#eee6d7", "#fbf7ef", "#fffdf8")
    return c, normal_map(puff * 6.0 + small * 3.2 + fibre * 0.55, 1.0), 0.97 + 0 * puff


def crumb(w, h):
    n = tile_noise(w, 131, 26, 1.4)
    holes = smooth(tile_noise(w, 132, 16, 1.4), 0.9, 1.8)
    d, edge, r = crystals(w, 40, 133)
    grain = (r[..., 0] < 0.10) & (edge > 0.1)
    c = ramp(0.5 + n * 0.16 - holes * 0.3, "#4a2410", "#84491f", "#ab6b34", "#c98f55")
    c = np.where(grain[..., None], c * 0.4 + 0.6 * col("#fff6e2"), c)
    return c, normal_map(n * 2.2 - holes * 5 + grain * 2), np.where(grain, 0.3, 0.9)


def boxwood(w, h):
    """Pale, even, close-grained wood for carving; grain along u."""
    n = max(w, h)
    broad = tile_noise(n, 161, 520, 2.0, 60)
    fine = tile_noise(n, 162, 260, 1.3, 5)
    fleck = smooth(tile_noise(n, 163, 60, 1.4, 3), 1.7, 2.6)
    # the picture is half as high as it is wide: blend the top and bottom so that it still tiles
    v = np.linspace(0, 1, h)[:, None]
    k = smooth(v, 0.80, 1.0)
    wrap = lambda a: a[:h, :w] * (1 - k) + np.roll(a, h, 0)[:h, :w] * k
    broad, fine, fleck = wrap(broad), wrap(fine), wrap(fleck)
    c = ramp(0.56 + broad * 0.055 + fine * 0.026, "#a87a48", "#cfa26a", "#e2bd88", "#f0d7ab") * (1 - fleck * 0.07)[..., None]
    return c, normal_map(fine * 0.12 - fleck * 0.2), 0.42 + 0.03 * fine + 0.08 * fleck


def horn(w, h):
    v, u = np.mgrid[0:h, 0:w] / h
    p = np.stack([u * 3, v * 3, 0 * u], -1)
    t = 0.45 + 0.55 * fbm(np.stack([u * 2.2 + 0.6 * perlin(p, 141), v * 7, 0 * u], -1), 142, 4)
    c = ramp(t, "#1c0f08", "#4b2811", "#8d5523", "#c98d47")
    return c, normal_map(fbm(p * 20, 143, 2) * 0.3), 0.22 + 0.08 * fbm(p * 6, 144, 2)


# ---------------------------------------------------------------- crochet


def crochet():
    """Granny stripes: clusters of three trebles between chain rows, 8 clusters by 8 rows; colours change by row."""
    cw, ss = 128, 1
    n = cw * ss
    v, u = np.mgrid[0:n, 0:n] / n  # one cell, v down
    v = 1 - v
    hgt, tex = np.zeros((n, n)), np.zeros((n, n))

    def stroke(a, b, ra, rb, lift, plies=3.0):
        nonlocal hgt, tex
        a, b = np.array(a), np.array(b)
        ab = b - a
        L = np.linalg.norm(ab)
        for ox in (-1, 0, 1):
            for oy in (-1, 0, 1):
                px, py = u - a[0] - ox, v - a[1] - oy
                t = np.clip((px * ab[0] + py * ab[1]) / L ** 2, 0, 1)
                s = (px * ab[1] - py * ab[0]) / L
                e = np.hypot(px - ab[0] * t, py - ab[1] * t)
                rr = ra + (rb - ra) * t
                h = np.sqrt(np.clip(1 - (e / rr) ** 2, 0, 1)) * rr * 6 + lift * (e < rr)
                ply = np.sin((t * L * 11 + s / rr * 0.35 * plies) * 2 * np.pi) * 0.5 + 0.5
                m = h > hgt
                hgt = np.where(m, h, hgt)
                tex = np.where(m, 0.35 + 0.65 * ply, tex)

    for top, foot in ((0.17, 0.33), (0.50, 0.50), (0.83, 0.67)):  # three posts growing out of one gap
        stroke((foot, 0.02), (top, 0.80), 0.098, 0.112, 0.10)
        mid = 0.45
        x = foot + (top - foot) * mid
        stroke((x - 0.085, 0.36), (x + 0.085, 0.50), 0.045, 0.045, 0.42)  # the wrap of the treble
    for k in range(4):  # chain edge: little slanted Vs
        x = k / 4 + 0.02
        stroke((x, 0.93), (x + 0.21, 0.84), 0.055, 0.075, 0.34)
        stroke((x, 0.80), (x + 0.21, 0.86), 0.045, 0.06, 0.20)
    a = hgt > 0.02
    rows = ["#efe3cb", "#a3252a", "#efe3cb", "#2c5b43", "#efe3cb", "#b98f45", "#efe3cb", "#a3252a"]
    T = np.tile(hgt, (8, 8))
    fuzz = tile_noise(8 * n, 151, 7, 1.0)
    shade = (0.38 + 0.62 * np.clip(np.tile(hgt, (8, 8)) / 0.85, 0, 1)) * (0.72 + 0.28 * np.tile(tex, (8, 8))) + fuzz * 0.035
    C = np.concatenate([np.broadcast_to(col(c), (n, 8 * n, 3)) for c in rows]) * shade[..., None]
    alpha = np.tile(a, (8, 8)).astype(float)
    # colour under the holes, so that mip-maps do not get dark edges
    C = np.where(alpha[..., None] > 0, C, np.concatenate([np.broadcast_to(col(c) * 0.5, (n, 8 * n, 3)) for c in rows]))
    save("nook_crochet_c", np.concatenate([C, alpha[..., None]], -1))
    save("nook_crochet_n", normal_map(T * 9 + np.tile(tex, (8, 8)) * 1.2 + fuzz * 0.25))
    save("nook_crochet_r", np.full((8 * n, 8 * n), 0.93))


def main():
    C, N, R = np.full((SIZE, SIZE, 3), 0.5), np.full((SIZE, SIZE, 3), 0.5), np.full((SIZE, SIZE), 0.8)
    N[..., 2] = 1.0

    def put(name, cnr):
        x, y, w, h = CELLS[name]
        for A, a in zip((C, N, R), cnr):
            A[y : y + h, x : x + w] = a

    put("walnut", walnut_cell(*CELLS["walnut"][2:]))
    put("walnut_in", walnut_in_cell(*CELLS["walnut_in"][2:]))
    for name, fn in (("candy", candy), ("thread", thread), ("acorn", acorn), ("sugar", sugar), ("cotton", cotton), ("crumb", crumb), ("boxwood", boxwood)):
        put(name, padded(fn, *CELLS[name][2:]))
    for name, fn in (("marble", marble), ("horn", horn)):
        put(name, fn(*CELLS[name][2:]))
    for name, (c, r) in SWATCHES.items():
        x, y = swatch_px(name)
        C[y : y + 64, x : x + 64], R[y : y + 64, x : x + 64] = col(c), r
    save("nook_set_c", C)
    save("nook_set_n", N)
    save("nook_set_r", R)
    crochet()
    print("nook textures written to", OUT)


if __name__ == "__main__":
    main()
