"""Tileable textures for the room shell: wrinkled paper, old white paint, gnawed wood.
Run with Blender's bundled Python: .dev/Blender.app/Contents/Resources/5.3/python/bin/python3.13 tools/textures/make_shell.py"""
import os, struct, zlib
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
N = 1024


def save(name, rgb):
    a = np.clip(rgb, 0, 1)
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, 2)
    a = (a * 255 + 0.5).astype(np.uint8)
    h, w, _ = a.shape
    raw = b"".join(b"\0" + a[y].tobytes() for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(os.path.join(OUT, name + ".png"), "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def noise(seed, sx, sy=None, beta=1.0, n=N):
    sy = sy or sx
    f = np.fft.rfft2(np.random.default_rng(seed).standard_normal((n, n)))
    fy, fx = np.fft.fftfreq(n)[:, None], np.fft.rfftfreq(n)[None]
    f *= 1 / (1 + (np.sqrt((fx * sx) ** 2 + (fy * sy) ** 2) * 3) ** (beta * 2))
    f[0, 0] = 0
    x = np.fft.irfft2(f, s=(n, n))
    return x / x.std()


def normal(height, strength):
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    gy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * strength
    v = np.stack([-gx, -gy, np.ones_like(height)], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True) * 0.5 + 0.5


def col(h):
    return np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def ramp(t, *stops):
    t = np.clip(t, 0, 1)[..., None]
    k = len(stops) - 1
    out = np.zeros(t.shape[:-1] + (3,))
    for i in range(k):
        a, b = col(stops[i]), col(stops[i + 1])
        out = np.where(t * k >= i, a + (b - a) * np.clip(t * k - i, 0, 1), out)
    return out


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


Y, X = np.mgrid[0:N, 0:N] / N


def wrinkled_paper():
    """Gift wrap that has been folded, sat on, and smoothed out by hand: soft bulges, sharp little ridges, two old folds."""
    bulge = noise(1, 420, 420, 2.4) * 13
    ridge = lambda seed, sx, sy: -np.abs(noise(seed, sx, sy, 2.2))
    mask = smooth(noise(5, 380, 380, 2), 0.1, 1.6)
    crumple = (ridge(2, 260, 200) * 13 + ridge(3, 150, 190) * 6 + ridge(9, 70, 90) * 1.6) * (0.35 + mask)
    fold = lambda t, at: np.exp(-np.abs((t - at + 0.5) % 1 - 0.5) * N / 5.0)
    folds = fold(X + noise(6, 700, 300, 2.5) * 0.0006, 0.27) * 2.6 - fold(Y + noise(7, 300, 700, 2.5) * 0.0006, 0.61) * 2.4
    save("shell_xmas_n", normal(bulge + crumple + folds + noise(8, 5, 5, 1) * 0.10, 0.34))


def old_paint():
    """Cream gloss paint on wood, brushed along x, yellowed, rubbed through to the wood here and there."""
    brush = noise(20, 520, 3.0, 1.1)
    grain = noise(21, 420, 2.4, 1.2)
    age = noise(22, 300, 260, 2)
    dirt = smooth(noise(23, 200, 120, 1.7), 0.7, 2.8)
    wear = noise(24, 120, 26, 1.5) * 0.75 + noise(25, 40, 5, 1.2) * 0.45 + noise(26, 500, 400, 2.2) * 0.7
    edge = smooth(wear, 2.05, 2.16)  # sharp edge of the chipped paint
    halo = smooth(wear, 1.75, 2.1) * (1 - edge)
    paint = ramp(0.60 + brush * 0.045 + age * 0.09, "#c9b78f", "#dccdaa", "#e9dec2", "#f1e9d3")
    paint *= 1 - dirt[..., None] * np.array([0.07, 0.10, 0.17]) - halo[..., None] * np.array([0.06, 0.09, 0.15])
    wood = ramp(0.5 + grain * 0.16 + noise(27, 300, 14, 1.6) * 0.1, "#7a5130", "#a97b4b", "#c79c68", "#d9b684")
    c = paint * (1 - edge[..., None]) + wood * edge[..., None]
    save("shell_paint_c", c)
    save("shell_paint_r", 0.42 + brush * 0.035 + age * 0.03 + dirt * 0.18 + edge * 0.30)
    save("shell_paint_n", normal(brush * 0.25 + grain * 0.10 + age * 0.8 - edge * 3.0 + halo * 0.5, 0.42))


def skirting():
    """The big skirting board of the lobby: many coats of cream gloss, fine brush marks, a net of hairline cracks, small chips. 2048 px = 6 units."""
    n = 2048
    brush = noise(60, 700, 3.2, 1.1, n) * 0.6 + noise(61, 1600, 12, 1.4, n) * 0.4
    age, blot = noise(62, 900, 700, 2.1, n), noise(63, 260, 200, 1.9, n)
    # cracks: the borders between the cells of scattered points
    rng = np.random.default_rng(5)
    k = 52
    gx, gy = np.meshgrid(np.arange(k), np.arange(k))
    px, py = (gx + rng.uniform(0.1, 0.9, (k, k))) * n / k, (gy + rng.uniform(0.1, 0.9, (k, k))) * n / k
    wx, wy = noise(64, 50, 50, 1.5, n) * 5, noise(65, 50, 50, 1.5, n) * 5
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    xx, yy = xx + wx, yy + wy
    d1, d2 = np.full((n, n), 1e9), np.full((n, n), 1e9)
    cx, cy = np.floor(xx * k / n).astype(int), np.floor(yy * k / n).astype(int)
    for ox in range(-2, 3):
        for oy in range(-2, 3):
            ix, iy = cx + ox, cy + oy
            qx, qy = px[iy % k, ix % k] + (ix // k) * n, py[iy % k, ix % k] + (iy // k) * n
            d = np.hypot((xx - qx) * 0.62, yy - qy)
            d2 = np.where(d < d1, d1, np.minimum(d2, d))
            d1 = np.minimum(d1, d)
    crack = np.exp(-((d2 - d1) / 1.25) ** 2) * smooth(noise(66, 420, 300, 2, n), 0.2, 2.0)
    wear = noise(67, 90, 34, 1.4, n) * 0.8 + noise(68, 26, 9, 1.2, n) * 0.4 + noise(69, 900, 500, 2.2, n) * 0.6
    chip = smooth(wear, 3.05, 3.12)
    halo = smooth(wear, 2.6, 3.05) * (1 - chip)
    c = ramp(0.60 + brush * 0.022 + age * 0.07 + blot * 0.03, "#c6b48c", "#dccdab", "#e8ddc2", "#f0e8d3")
    c *= 1 - crack[..., None] * np.array([0.24, 0.31, 0.40]) - halo[..., None] * np.array([0.06, 0.09, 0.14])
    wood = ramp(0.5 + noise(70, 420, 5, 1.3, n) * 0.18, "#7a5130", "#a97b4b", "#c79c68")
    save("shell_skirt_c", c * (1 - chip[..., None]) + wood * chip[..., None])
    save("shell_skirt_r", 0.36 + brush * 0.02 + age * 0.03 + crack * 0.3 + chip * 0.34)
    save("shell_skirt_n", normal(brush * 0.17 + age * 1.5 + blot * 0.8 - crack * 2.2 - chip * 3.0, 0.36))


def gnawed_wood():
    """End grain of an old skirting board, gnawed open long ago and polished since by a great many passing shoulders."""
    rng = np.random.default_rng(7)
    h = noise(40, 170, 170, 2.2) * 2.2
    fresh = np.zeros((N, N))
    yy, xx = np.mgrid[0:N, 0:N]
    for _ in range(620):  # pairs of incisor grooves, mostly along y (through the board)
        cx, cy = rng.random(2) * N
        a = rng.normal(np.pi / 2, 0.42)
        length, width = rng.uniform(55, 150), rng.uniform(8.5, 13)
        deep = rng.uniform(1.4, 3.6)
        r = int(length + 40)
        ix, iy = np.arange(int(cx) - r, int(cx) + r), np.arange(int(cy) - r, int(cy) + r)
        gx, gy = np.meshgrid(ix - cx, iy - cy)
        u = gx * np.cos(a) + gy * np.sin(a)
        v = -gx * np.sin(a) + gy * np.cos(a) + (u / length) ** 2 * 10
        along = np.clip(1 - (u / length) ** 2, 0, 1) ** 0.7 * np.where(u > 0, 1, 0.8)
        across = np.maximum(np.exp(-((v - width * 0.62) / (width * 0.42)) ** 4), np.exp(-((v + width * 0.62) / (width * 0.42)) ** 4))
        g = along * across * deep
        sel = np.ix_(iy % N, ix % N)
        h[sel] = np.minimum(h[sel], h[sel] * 0.35 - g + 0.4) * (g > 0.02) + h[sel] * (g <= 0.02)
        fresh[sel] = np.maximum(fresh[sel] * 0.97, along * across)
    f = np.fft.rfft2(h)
    fy, fx = np.fft.fftfreq(N)[:, None], np.fft.rfftfreq(N)[None]
    h = np.fft.irfft2(f * np.exp(-((fx ** 2 + fy ** 2) * (3.2 ** 2)) * 9), s=(N, N))  # worn smooth
    low = np.fft.irfft2(np.fft.rfft2(h) * np.exp(-((fx ** 2 + fy ** 2) * (22 ** 2)) * 9), s=(N, N))
    cavity = np.clip((low - h) / 2.2, -1, 1)
    grain = noise(42, 2.6, 300, 1.2) * 0.07 + noise(43, 24, 700, 1.8) * 0.13
    polish = smooth(noise(44, 240, 240, 2), -0.2, 1.6)
    c = ramp(0.55 + grain - cavity * 0.17 + noise(45, 200, 200, 2) * 0.07, "#5f3b20", "#96663a", "#bf8c55", "#d8ad75", "#e6c592")
    save("shell_gnaw_c", c * (1 - np.clip(cavity, 0, 1) * 0.30)[..., None])
    save("shell_gnaw_r", 0.66 - polish * 0.24 + np.clip(cavity, 0, 1) * 0.15)
    save("shell_gnaw_n", normal(h, 0.42))


wrinkled_paper()
old_paint()
skirting()
gnawed_wood()
