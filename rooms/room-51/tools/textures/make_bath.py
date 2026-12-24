"""Surface textures for the bath: soap foam, sugar, worn silver plate, thimble dimples, embroidery and soap relief, small swatches.

Run after the label pages (bath_spoon_h, bath_soap_h, bath_towel) with Blender's bundled Python.
"""
import os, struct, zlib
import numpy as np

# The helpers of make_tiles.py, without running it (other people are using its files).
_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "make_tiles.py")
_tiles = {"__file__": _path, "__name__": "tiles"}
exec(compile(open(_path).read().rsplit("main()", 1)[0], _path, "exec"), _tiles)
OUT, ramp, save, smooth = (_tiles[k] for k in ("OUT", "ramp", "save", "smooth"))


def load(name):
    """A minimal PNG reader (8 bit, RGB or RGBA, not interlaced) -> float array h x w x 3."""
    d = open(os.path.join(OUT, name + ".png"), "rb").read()
    i, idat = 8, b""
    while i < len(d):
        n, t = struct.unpack(">I4s", d[i : i + 8])
        if t == b"IHDR":
            w, h, _, ct = struct.unpack(">IIBB", d[i + 8 : i + 18])
        if t == b"IDAT":
            idat += d[i + 8 : i + 8 + n]
        i += n + 12
    bpp = {2: 3, 6: 4}[ct]
    raw = np.frombuffer(zlib.decompress(idat), np.uint8).reshape(h, w * bpp + 1)
    out = np.zeros((h, w * bpp), np.uint8)
    prev = np.zeros(w * bpp, np.int32)
    for y in range(h):
        f, row = raw[y, 0], raw[y, 1:].astype(np.int32)
        if f == 1:
            row = np.cumsum(row.reshape(w, bpp), 0).reshape(-1) & 255
        elif f == 2:
            row = (row + prev) & 255
        elif f in (3, 4):
            r, p = row.tolist(), prev.tolist()
            for x in range(len(r)):
                a = r[x - bpp] if x >= bpp else 0
                b, c = p[x], (p[x - bpp] if x >= bpp else 0)
                if f == 3:
                    r[x] = (r[x] + (a + b) // 2) & 255
                else:
                    q = a + b - c
                    pa, pb, pc = abs(q - a), abs(q - b), abs(q - c)
                    r[x] = (r[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
            row = np.array(r, np.int32)
        out[y], prev = row, row
    return out.reshape(h, w, bpp)[..., :3] / 255


def blur(a, s):
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * s) ** 2 * (fx ** 2 + fy ** 2)), s=a.shape)


def normal(h, k):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k * 0.5
    gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * k * 0.5
    v = np.stack([-gx, -gy, np.ones_like(h)], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True) * 0.5 + 0.5


def noise(seed, sx, sy=None, beta=1.0, shape=(1024, 1024)):
    n = max(shape)
    return _tiles["noise"](seed, sx, sy, beta, n)[: shape[0], : shape[1]]


def foam(n=1024):
    """Merged bubbles of many sizes: the upper envelope of thousands of spheres."""
    rng = np.random.default_rng(12)
    h, tint, own = np.full((n, n), -40.0), np.zeros((n, n)), np.zeros((n, n))
    big = []
    for r in np.sort(np.clip(4.4 * (1 - rng.random(8200)) ** (-1 / 2.3), 4.2, 44))[::-1]:
        for _ in range(12):
            x, y = rng.random(2) * n
            if all(np.hypot((x - a + n / 2) % n - n / 2, (y - b + n / 2) % n - n / 2) > 0.80 * (r + c) for a, b, c in big):
                break
        else:
            continue
        if r > 8:
            big.append((x, y, r))
        k = int(r) + 2
        ix, iy = np.arange(int(x) - k, int(x) + k + 1), np.arange(int(y) - k, int(y) + k + 1)
        d2 = (ix[None] - x) ** 2 + (iy[:, None] - y) ** 2
        z = np.where(d2 < r * r, np.sqrt(np.maximum(r * r - d2, 0)) - 0.42 * r, -99)
        gy, gx = np.ix_(iy % n, ix % n)
        win = z > h[gy, gx]
        h[gy, gx] = np.where(win, z, h[gy, gx])
        tint[gy, gx] = np.where(win, rng.random(), tint[gy, gx])
        own[gy, gx] = np.where(win, r, own[gy, gx])
    h = np.maximum(h, -14)
    low = np.clip(blur(h, 7) - h, 0, 14) / 14  # creases between bubbles
    pearl = ramp(tint, "#fbf3f4", "#fdfcf8", "#f2f8fa", "#fbf6fd", "#f6fbf5")
    save("bath_foam_c", pearl * (1 - low[..., None] * np.array([0.17, 0.145, 0.12])))
    save("bath_foam_n", normal(blur(h, 0.9), 0.50))
    save("bath_foam_r", 0.44 - smooth(own, 10, 30) * 0.26 + low * 0.3)


def sugar(n=1024, cells=62):
    rng = np.random.default_rng(3)
    px, py = (np.arange(cells) + rng.random((cells, cells)) * 0.9) * n / cells, (np.arange(cells)[:, None] + rng.random((cells, cells)) * 0.9) * n / cells
    tilt, lum, up = rng.normal(0, 0.40, (cells, cells, 2)), rng.random((cells, cells)), rng.random((cells, cells))
    Y, X = np.mgrid[0:n, 0:n] + 0.5
    cx, cy = (X * cells / n).astype(int), (Y * cells / n).astype(int)
    best, second, who = np.full((n, n), 1e9), np.full((n, n), 1e9), np.zeros((n, n, 2), int)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            i, j = (cx + dx) % cells, (cy + dy) % cells
            d = np.hypot((X - px[j, i] + n / 2) % n - n / 2, (Y - py[j, i] + n / 2) % n - n / 2)
            near = d < best
            second = np.where(near, best, np.minimum(second, d))
            who[near] = np.stack([j, i], -1)[near]
            best = np.where(near, d, best)
    gap = smooth(second - best, 0.2, 3.4)
    j, i = who[..., 0], who[..., 1]
    g = tilt[j, i] * gap[..., None]
    e = blur(gap, 1.0)
    base = normal(e * 2.6, 1.0) * 2 - 1
    v = np.stack([base[..., 0] + g[..., 0], base[..., 1] + g[..., 1], np.ones((n, n))], -1)
    save("bath_sugar_n", v / np.linalg.norm(v, axis=-1, keepdims=True) * 0.5 + 0.5)
    c = 0.955 + lum[j, i] * 0.045
    save("bath_sugar_c", c[..., None] * np.array([1.0, 0.992, 0.975]) * (0.935 + 0.065 * gap + noise(361, 60, 60, 1.6) * 0.012)[..., None])
    save("bath_sugar_r", np.where(up[j, i] > 0.80, 0.16, 0.55) + (1 - gap) * 0.3)


def spoon():
    raw = load("bath_spoon_h")[..., 0]
    h = blur(raw, 1.6) * 0.6 + blur(raw, 3.4) * 0.4
    s = h.shape
    scratch = noise(301, 260, 1.5, 1.5, s) * 0.5 + noise(302, 1.6, 130, 1.5, s) * 0.35
    wear = noise(303, 150, 120, 1.7, s)
    hollow = smooth(blur(raw, 9) - h, 0.015, 0.16)  # tarnish stays in the hollows
    x = np.linspace(0, 1, s[1])[None]
    rub = smooth(wear * 0.10 + (0.075 - x) * 11, 0.30, 0.72) + smooth(h - 0.80 + wear * 0.05, 0.02, 0.12) * 0.55 + smooth(wear + scratch * 0.15, 2.0, 2.7) * (x > 0.4) * 0.6
    rub = np.clip(rub, 0, 1)[..., None]
    silver = ramp(0.72 + scratch * 0.012 + wear * 0.05, "#8d8a84", "#c9c7c1", "#efece4")
    c = silver * (1 - rub) + ramp(0.55 + wear * 0.1, "#8b6a34", "#c9a05a", "#dcb878") * rub
    c = c * (1 - hollow[..., None] * np.array([0.62, 0.66, 0.72]))
    save("bath_spoon_c", c)
    save("bath_spoon_r", 0.19 + scratch * 0.010 + hollow * 0.4 + rub[..., 0] * 0.13 + np.abs(wear) * 0.02)
    save("bath_spoon_n", normal(h * 34 + blur(scratch, 0.8) * 0.025, 1.0))


def thimble(n=512, k=8):
    """Staggered dimples; one tile is k x k dimples of worn silver."""
    Y, X = np.mgrid[0:n, 0:n] / n
    row = np.floor(Y * k).astype(int)
    u, v = (X * k + (row % 2) * 0.5) % 1 - 0.5, (Y * k) % 1 - 0.5
    d = np.hypot(u, v)
    dent = np.sqrt(np.clip(1 - (d / 0.38) ** 2, 0, 1))
    w = noise(320, 120, 120, 1.7, (1024, 1024))[:n, :n]
    grime = dent ** 2 * 0.6
    save("bath_thimble_c", ramp(0.70 + noise(321, 9, 9, 1, (1024, 1024))[:n, :n] * 0.03 - grime * 0.42, "#5d5a55", "#b5b2ab", "#e9e6de"))
    save("bath_thimble_n", normal(-blur(dent, 1.2) * 15, 1.0))
    save("bath_thimble_r", 0.24 + grime * 0.4)


def towel():
    c = load("bath_towel")
    red = smooth(c[..., 0] - c[..., 1], 0.26, 0.42)
    red[int(1024 * 0.79):] = 0  # the woven stripe is flat, only the embroidery stands up
    sat = np.sin((np.mgrid[0:1024, 0:1024][1] * np.sin(np.radians(-28)) + np.mgrid[0:1024, 0:1024][0] * np.cos(np.radians(-28))) * 2 * np.pi / 7)
    e = np.sqrt(blur(red, 7).clip(0, 1)) * 8 + blur(red, 1.0) * (3 + sat * 0.8)
    base = load("linen_n") * 2 - 1
    v = normal(e, 0.75) * 2 - 1
    k = (1 - 0.8 * blur(red, 1.5).clip(0, 1))[..., None]
    out = np.stack([base[..., 0] * k[..., 0] + v[..., 0], base[..., 1] * k[..., 0] + v[..., 1], base[..., 2]], -1)
    save("bath_towel_n", out / np.linalg.norm(out, axis=-1, keepdims=True) * 0.5 + 0.5)


def bits():
    """One sheet for the small things: soap with its relief (left), and swatches of marshmallow, biscuit and thread (right)."""
    h = np.full((512, 1024), 176 / 255)
    h[16:496, :768] = load("bath_soap_h")[..., 0]
    b = blur(h, 2.2)
    n, fine = noise(340, 150, 150, 1.8)[:512], noise(341, 5, 5, 0.9)[:512]
    low = np.clip(blur(h, 10) - b, 0, 1)
    c = ramp(0.5 + n * 0.12, "#b9c79f", "#cbd6b2", "#dbe2c6") * (1 - low * 1.5)[..., None]
    r = 0.36 + n * 0.03 + low * 0.5
    hh = b * 26 + n * 0.5
    Y, X = np.mgrid[0:512, 0:1024]
    for k, (stops, rough) in enumerate([(("#e2979c", "#efb4b4", "#f6cac6"), 0.82), (("#efe4da", "#faf4ec", "#fffaf4"), 0.82), (("#b9a684", "#d3c3a3", "#e2d5b8"), 0.95), (("#6f1219", "#a3222b", "#c2464a"), 0.85)]):
        at = np.s_[k * 128 : (k + 1) * 128, 768:]
        t = 0.5 + (np.sin((X + Y * 2.2) * 2 * np.pi / 16) * 0.42 if k == 3 else n * 0.12 + fine * 0.06)
        c[at], r[at], hh[at] = ramp(t, *stops)[at], rough, (np.sin((X + Y * 2.2) * 2 * np.pi / 16) * 1.5 if k == 3 else fine * 0.14 + n * 0.25)[at]
    save("bath_bits_c", c)
    save("bath_bits_r", r)
    save("bath_bits_n", normal(hh, 1.0))


for f in (foam, sugar, spoon, thimble, towel, bits):
    f()
    print("made", f.__name__)
