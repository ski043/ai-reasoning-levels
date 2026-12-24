"""Textures of the bed module: the round crocheted rug (one picture for the whole rug, colour + normal).

.dev/Blender.app/Contents/Resources/5.3/python/bin/python3.13 tools/textures/make_bed.py
The rounds and their hand-made wobble are repeated in props/bed.py (rug()), so that the relief sits under the picture.
"""
import os, struct, zlib
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
N, HALF = 2048, 1.76  # pixels, and half the side of the square in room units
ROUND, ROUNDS = 0.1, 17


def save(name, rgb):
    a = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w, _ = a.shape
    raw = b"".join(b"\0" + a[y].tobytes() for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(os.path.join(OUT, name + ".png"), "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def noise(seed, size, beta=1.0):
    rng = np.random.default_rng(seed)
    f = np.fft.rfft2(rng.standard_normal((N, N)))
    r = np.sqrt((np.fft.fftfreq(N)[:, None] * size) ** 2 + (np.fft.rfftfreq(N)[None] * size) ** 2)
    f /= 1 + (r * 3) ** (beta * 2)
    f[0, 0] = 0
    x = np.fft.irfft2(f, s=(N, N))
    return x / x.std()


def col(h):
    return np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def wobble(t, r):
    """How far a round strays from a true circle; grows towards the edge."""
    return (0.011 * np.sin(3 * t + 0.6) + 0.008 * np.sin(7 * t + 2.1) + 0.006 * np.sin(13 * t + 4.0)) * (r / 1.7) ** 1.5


R, C, G = "#9c1b22", "#efe1c4", "#24513b"
COLOURS = [R, R, C, G, C, R, R, R, C, G, G, C, R, R, C, G, R]

y, x = np.mgrid[0:N, 0:N]
x = (x + 0.5) / N * 2 * HALF - HALF
y = HALF - (y + 0.5) / N * 2 * HALF
t = np.arctan2(y, x)
r = np.hypot(x, y)
r = np.clip(r - wobble(t, r), 0, ROUND * ROUNDS - 1e-6)
k = np.floor(r / ROUND).astype(int)
f = r / ROUND - k  # 0..1 across the round
count = np.maximum(6, np.round(2 * np.pi * (k + 0.5) * ROUND / 0.098)).astype(int)
rng = np.random.default_rng(3)
phase = rng.random(ROUNDS)[k]
side = np.where(f < 0.5, 0, 1)
lu = np.abs(f - 0.5) * 2  # 0 in the middle of the braid, 1 at its outside
p = (t / (2 * np.pi) + 0.5) * count + phase + lu * 0.85 + 0.5 * side
i = np.floor(p).astype(int) % count
fp = p - np.floor(p)
d = np.sqrt(((lu - 0.5) / 0.56) ** 2 + ((fp - 0.5) / 0.60) ** 2)
h = np.sqrt(np.clip(1 - d ** 2, 0, 1))
ply = np.sin((fp * 3 + lu * 1.9) * 2 * np.pi) * 0.5 + 0.5
fine, hair, soft = noise(5, 3, 0.8), noise(6, 11, 1.1), noise(7, 420, 2.0)
stitch = rng.random((ROUNDS, 2, 400))[k, side, i % 400]
yarn = rng.random((ROUNDS, 2, 400, 3))[k, side, i % 400] - 0.5

c = np.stack([np.array([col(q)[ch] for q in COLOURS])[k] for ch in range(3)], -1)
lum = (0.20 + 0.80 * h ** 0.75) * (0.86 + 0.14 * ply) * (0.90 + 0.20 * stitch) * (1 + soft * 0.035) + hair * 0.028 + fine * 0.022
save("bed_rug_c", np.clip(c + yarn * 0.02, 0, 1) * lum[..., None] + np.clip(hair, 0, 3)[..., None] * 0.008)
z = h * 15 + ply * h * 2.0 + hair * 0.5 + fine * 0.35
s = 0.22
gx, gy = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) * s, (np.roll(z, 1, 0) - np.roll(z, -1, 0)) * s
v = np.stack([-gx, -gy, np.ones_like(z)], -1)
save("bed_rug_n", v / np.linalg.norm(v, axis=-1, keepdims=True) * 0.5 + 0.5)

# Fine cotton for the sheets, 512 x 512, one tile
n = 512
yy, xx = np.mgrid[0:n, 0:n] / n
u, w_ = xx * 128, yy * 128
over = (np.floor(u) + np.floor(w_)) % 2 == 0
fu, fv = u % 1, w_ % 1
h = np.where(over, np.sin(fv * np.pi), np.sin(fu * np.pi))
rng = np.random.default_rng(8)
thread = np.where(over, rng.random(128)[np.floor(w_).astype(int)], rng.random(128)[np.floor(u).astype(int)])
save("bed_sheet_c", col("#fbf1dc") * (0.86 + 0.10 * h + 0.045 * thread)[..., None])
print("rug and sheet written")
