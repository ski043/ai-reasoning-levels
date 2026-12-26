"""Paints every texture from numbers. Output: public/room/tex/*.webp"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "../public/room/tex")
os.makedirs(OUT, exist_ok=True)
R = np.random.default_rng(66)
N = 1024


def save(name, a, q=88):
    a = np.clip(a, 0, 1)
    Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(f"{OUT}/{name}.webp", quality=q, method=6)


def noise(fu, fv, n=N, power=1.0):
    """Tileable noise with typical frequency fu, fv (cycles per tile), mean 0, std 1."""
    ky, kx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing="ij")
    k = np.sqrt((kx / fu) ** 2 + (ky / fv) ** 2)
    f = np.fft.fft2(R.standard_normal((n, n))) / (1 + k ** 2) ** power
    f[0, 0] = 0
    a = np.real(np.fft.ifft2(f))
    return (a - a.mean()) / a.std()


def normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5


def mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return np.array(a) * (1 - t) + np.array(b) * t


V, U = np.mgrid[0:N, 0:N] / N


def grain(warp=0.012, rings=26):
    w = noise(1.5, 5, power=2) * warp * 2 + noise(3, 60, power=1.2) * warp * 0.25
    r = 0.5 + 0.5 * np.sin(2 * np.pi * rings * (V + w))
    fibre = noise(6, 260, power=0.8)
    return r, fibre


# --- floor: 8 planks per 1.6 m tile, grain along U
r, f = grain()
alb = np.zeros((N, N, 3)); h = np.zeros((N, N))
P = 8
for i in range(P):
    s = slice(i * N // P, (i + 1) * N // P)
    ph, sh = R.integers(N), R.integers(N)
    rr = np.roll(np.roll(r, ph, 1), sh, 0)[s]; ff = np.roll(np.roll(f, ph, 1), sh, 0)[s]
    c = mix([0.30, 0.165, 0.08], [0.47, 0.285, 0.15], rr * 0.55 + 0.22 + ff * 0.10) * R.uniform(0.82, 1.14)
    seam = R.integers(N)
    d = np.minimum(np.abs(U[s] * N - seam), N - np.abs(U[s] * N - seam))
    e = np.minimum(np.arange(N // P), N // P - 1 - np.arange(N // P))[:, None] * np.ones((1, N))
    gap = np.clip(np.minimum(d, e) / 3.0, 0, 1)
    alb[s] = c * (0.25 + 0.75 * gap[..., None]); h[s] = gap * 1.2 + ff * 0.05 + rr * 0.06
save("floor", alb); save("floor_n", normal(h, 1.6), 92)
save("floor_r", np.clip(0.40 + noise(4, 6) * 0.05 + (1 - h / 1.3) * 0.2, 0, 1))

# --- plain wood, neutral so that materials can tint it
r, f = grain(0.02, 14)
g = 0.74 + (r - 0.5) * 0.15 + f * 0.05
save("wood", np.stack([g, g * 0.965, g * 0.92], -1)); save("wood_n", normal(f * 0.05 + r * 0.05, 2.2), 92)

# --- ceiling and siding boards: 6 per tile
b = (V * 6) % 1
groove = np.clip(np.minimum(b, 1 - b) / 0.04, 0, 1)
tone = np.repeat(R.uniform(0.86, 1.06, 6), N // 6 + 1)[:N][:, None]
idx = np.minimum((V * 6).astype(int), 5)
tone = R.uniform(0.86, 1.08, 6)[idx]
g = (0.72 + (np.roll(r, 200, 1) - 0.5) * 0.14 + f * 0.05) * tone * (0.45 + 0.55 * groove)
save("boards", np.stack([g, g * 0.96, g * 0.91], -1)); save("boards_n", normal(groove * 1.6 + f * 0.05, 1.6), 92)

# --- woven linen
wx = np.sin(2 * np.pi * U * 128); wy = np.sin(2 * np.pi * V * 128)
weave = np.where(((U * 128).astype(int) + (V * 128).astype(int)) % 2 == 0, np.abs(wx), np.abs(wy))
g = 0.86 + weave * 0.08 + noise(40, 40) * 0.02
save("linen", np.stack([g] * 3, -1)); save("linen_n", normal(weave * 0.5 + noise(10, 10) * 0.08, 1.2), 92)

# --- chunky knit, 16 columns of V stitches
cu, cv = (U * 16) % 1, V * 24
sx = np.abs(cu - 0.5) * 2
st = (cv + sx * 0.9) % 1
hh = np.sqrt(np.clip(1 - (2 * st - 1) ** 2, 0, 1)) * np.sqrt(np.clip(1 - (2 * sx - 1) ** 2, 0, 1) + 0.02)
yarn = np.sin(2 * np.pi * (st * 3 + sx * 2)) * 0.06
save("knit", np.stack([0.38 + 0.58 * hh ** 0.6 + yarn * 0.6] * 3, -1)); save("knit_n", normal(hh * 5 + yarn * 2, 1.4), 92)

# --- field stone for the chimney
pts = []
for _ in range(4000):
    p = R.random(2)
    if all(np.hypot(*((np.abs(p - q) + 0.5) % 1 - 0.5) * [1, 1.6]) > 0.105 for q in pts):
        pts.append(p)
wu = U + noise(5, 5) * 0.006; wv = V + noise(5, 5) * 0.006
D = np.stack([np.hypot((wu - p[0] + 0.5) % 1 - 0.5, 1.6 * ((wv - p[1] + 0.5) % 1 - 0.5)) for p in pts])
o = np.sort(D, 0); idn = D.argmin(0)
edge = np.clip((o[1] - o[0]) / 0.028, 0, 1)
tones = np.array([[0.47, 0.44, 0.40], [0.38, 0.37, 0.36], [0.55, 0.48, 0.39], [0.42, 0.38, 0.34], [0.50, 0.47, 0.45]])
c = tones[R.integers(0, 5, len(pts))][idn] * R.uniform(0.85, 1.12, len(pts))[idn][..., None]
c = c * (1 + noise(30, 30)[..., None] * 0.08)
save("stone", mix([0.20, 0.185, 0.17], [0, 0, 0], np.zeros((N, N))) * (1 - edge[..., None]) + c * edge[..., None])
save("stone_n", normal(np.sqrt(edge) * 7 + noise(40, 40) * 0.35, 1.0), 92)

# --- snow
h = noise(6, 6, power=1.6) * 2 + noise(60, 60) * 0.25
g = 0.93 + noise(20, 20) * 0.012
save("snow", np.stack([g * 0.98, g * 0.99, g], -1)); save("snow_n", normal(h, 0.8), 92)

# --- velvet / plaster: soft mottling
g = 0.86 + noise(8, 8) * 0.03 + noise(120, 120) * 0.02
save("soft", np.stack([g] * 3, -1)); save("soft_n", normal(noise(60, 60) * 0.3, 1.0), 92)


# --- wallpaper: sleeping cats, moons, firs and stars in gold on night green
S = 4
im = Image.new("L", (N * 2, N * 2), 0); d = ImageDraw.Draw(im)


def wrap(fn, x, y):
    for ox in (-2 * N, 0, 2 * N):
        for oy in (-2 * N, 0, 2 * N):
            fn(x + ox, y + oy)


def star(r):
    def f(x, y):
        p = [(x + np.cos(a) * (r if i % 2 == 0 else r * 0.22), y + np.sin(a) * (r if i % 2 == 0 else r * 0.22))
             for i, a in enumerate(np.linspace(-np.pi / 2, 1.5 * np.pi, 9)[:-1])]
        d.polygon(p, fill=255)
    return f


def moon(x, y):
    d.ellipse([x - 62, y - 62, x + 62, y + 62], fill=255); d.ellipse([x - 28, y - 74, x + 84, y + 50], fill=0)


def fir(x, y):
    for i in range(4):
        w, t = 26 + i * 17, y - 110 + i * 44
        d.polygon([(x, t - 16), (x - w, t + 48), (x, t + 34), (x + w, t + 48)], fill=255)
    d.rectangle([x - 6, y + 66, x + 6, y + 96], fill=255)


def cat(x, y):  # curled up, two ears: from afar, a mountain
    d.pieslice([x - 130, y - 78, x + 130, y + 118], 180, 360, fill=255)
    d.ellipse([x - 142, y - 32, x - 22, y + 48], fill=255)
    d.polygon([(x - 130, y - 6), (x - 128, y - 62), (x - 92, y - 30)], fill=255)
    d.polygon([(x - 36, y - 6), (x - 34, y - 62), (x - 72, y - 30)], fill=255)
    d.rounded_rectangle([x - 60, y + 16, x + 134, y + 48], 16, fill=255)
    for ex in (-108, -56):
        d.arc([x + ex - 13, y - 8, x + ex + 13, y + 14], 10, 170, fill=0, width=5)
    d.arc([x - 30, y - 34, x + 150, y + 90], 200, 330, fill=0, width=6)


for i, (gx, gy) in enumerate([(a, b) for b in range(4) for a in range(4)]):
    x, y = gx * 512 + (256 if gy % 2 else 0) + 128, gy * 512 + 256
    wrap({0: cat, 1: fir, 2: moon, 3: fir}[(gx + 2 * (gy % 2)) % 4], x, y)
    wrap(star(30), x + 256, y - 20); wrap(star(13), x + 190, y + 120); wrap(star(16), x + 310, y - 150)
m = np.asarray(im.resize((N, N), Image.LANCZOS)) / 255.0
base = np.array([0.075, 0.165, 0.150]) * (1 + noise(60, 60)[..., None] * 0.05 + noise(3, 3)[..., None] * 0.03)
save("paper", base * (1 - m[..., None]) + np.array([0.74, 0.56, 0.28]) * m[..., None], 92)
save("paper_r", 0.86 - m * 0.42)

# --- rug (own UVs, 2:3)
W, H = 1024, 1536
im = Image.new("RGB", (W, H), (120, 28, 30)); d = ImageDraw.Draw(im)
cream, navy, gold, red = (222, 205, 172), (26, 42, 58), (190, 138, 62), (128, 30, 32)
for i, (c, m_) in enumerate([(cream, 0), (red, 26), (navy, 60), (cream, 150), (red, 166)]):
    d.rectangle([m_, m_, W - m_ - 1, H - m_ - 1], fill=c)


def dia(x, y, r, c):
    d.polygon([(x, y - r), (x + r, y), (x, y + r), (x - r, y)], fill=c)


def flake(x, y, r, c):
    for k in range(4):
        a = k * np.pi / 4; dx, dy = np.cos(a) * r, np.sin(a) * r
        d.line([x - dx, y - dy, x + dx, y + dy], fill=c, width=9)
    for k in range(8):
        a = k * np.pi / 4; dia(x + np.cos(a) * r * 0.7, y + np.sin(a) * r * 0.7, 14, c)


for i in range(12):
    t = 105 + i * (W - 210) / 11
    for y in (105, H - 105): dia(t, y, 30, gold); dia(t, y, 14, navy)
for i in range(1, 18):
    t = 105 + i * (H - 210) / 18
    for x in (105, W - 105): dia(x, t, 30, gold); dia(x, t, 14, navy)
for k, c in [(330, navy), (300, cream), (285, navy)]:
    d.polygon([(W / 2, H / 2 - k * 1.5), (W / 2 + k, H / 2), (W / 2, H / 2 + k * 1.5), (W / 2 - k, H / 2)], fill=c)
flake(W / 2, H / 2, 150, cream); flake(W / 2, H / 2 - 270, 60, gold); flake(W / 2, H / 2 + 270, 60, gold)
for x in (290, W - 290):
    for y in (320, H - 320): flake(x, y, 78, cream)
    for y in (600, H - 600): dia(x - np.sign(x - W / 2) * -40, y, 34, gold)
a = np.asarray(im.resize((W, H))).astype(float) / 255
n = noise(200, 200)
n = np.concatenate([n, n[:512]], 0)
rows = 0.90 + 0.10 * np.sin(np.arange(H) * 2 * np.pi / 6)[:, None]
save("rug", (a ** 1.25) * (rows + n * 0.07)[..., None])

# --- painting over the fireplace: "The Mountain, Asleep"
W, H = 1024, 720
y, x = np.mgrid[0:H, 0:W]; t = y / H
sky = mix([0.05, 0.09, 0.19], [0.27, 0.34, 0.46], t ** 1.3)
nn = np.concatenate([noise(7, 30)] * 1, 0)[:H, :W]
sky = sky * (1 + nn[..., None] * 0.10)
mn = np.hypot(x - 250, y - 170); sky = sky + np.exp(-(mn / 130) ** 2)[..., None] * [0.35, 0.30, 0.18]
sky = np.where((mn < 58)[..., None], [0.96, 0.88, 0.66], sky)
X = (x - 610) / 300
ridge = 0.62 - 0.30 * np.sqrt(np.clip(1 - (X * 0.86) ** 2, 0, 1)) - 0.13 * np.clip(1 - np.abs(X + 0.42) / 0.17, 0, 1) - 0.13 * np.clip(1 - np.abs(X - 0.42) / 0.17, 0, 1)
ridge = ridge + nn * 0.006 * 0 + 0.012 * np.sin(x / 23.0) * (np.abs(X) > 0.7)
mt = t > ridge
snowcap = mix([0.80, 0.84, 0.90], [0.15, 0.20, 0.30], (t - ridge) * 5.5 + nn * 0.13)
sky = np.where(mt[..., None], snowcap, sky)
for ex in (-0.34, 0.34):  # closed eyes, easily taken for ledges
    q = np.abs((t - 0.475) - 0.035 * (1 - ((X - ex) / 0.13) ** 2)) < 0.0055
    sky = np.where((q & (np.abs(X - ex) < 0.13))[..., None], [0.10, 0.13, 0.2], sky)
hill = 0.74 + 0.05 * np.sin(x / 130.0) + 0.02 * np.sin(x / 41.0)
sky = np.where((t > hill)[..., None], mix([0.55, 0.62, 0.74], [0.30, 0.36, 0.5], (t - hill) * 3 + nn * 0.1), sky)
im = Image.fromarray((np.clip(sky, 0, 1) * 255).astype(np.uint8)); d = ImageDraw.Draw(im)
for i in range(11):
    hx, hy = 60 + i * 92 + R.integers(-18, 18), int(720 * (0.80 + 0.07 * R.random())); s = R.integers(20, 34)
    d.rectangle([hx - s, hy, hx + s, hy + s * 1.3], fill=(70, 42, 36)); d.polygon([(hx - s - 8, hy), (hx, hy - s * 1.2), (hx + s + 8, hy)], fill=(214, 222, 236))
    d.rectangle([hx - 9, hy + 10, hx + 9, hy + 26], fill=(255, 196, 92))
a = np.asarray(im.filter(ImageFilter.GaussianBlur(1.2))).astype(float) / 255
save("painting", a * (1 + noise(14, 140)[:H, :W, None] * 0.05))
print("textures done")
