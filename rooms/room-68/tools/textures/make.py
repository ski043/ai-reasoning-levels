"""Paints every surface in the room from noise and geometry. No photographs.

Each surface has a colour image and a detail image. In the detail image red and
green are the slope of the surface and blue is its roughness; very low blue
means bare metal.
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / "public" / "room" / "tex"
rng = np.random.default_rng(1231)


def cloud(size, power=1.6, stretch=(1.0, 1.0), low=1, high=None):
    """Noise that repeats without a seam, from -1 to 1. `power` sets how smooth;
    a smaller `stretch` makes it change faster along that direction."""
    fy = np.fft.fftfreq(size)[:, None] * size * stretch[1]
    fx = np.fft.fftfreq(size)[None, :] * size * stretch[0]
    f = np.hypot(fx, fy)
    f[0, 0] = 1
    gain = f ** -power
    gain[f < low] = 0
    if high:
        gain *= np.exp(-((f / high) ** 2))
    gain[0, 0] = 0
    wave = np.fft.fft2(rng.standard_normal((size, size)))
    n = np.fft.ifft2(wave * gain).real
    return np.clip(n / (n.std() * 2.6), -1, 1)


def grid(size):
    v = (np.arange(size) + 0.5) / size
    return np.meshgrid(v, v)


def ramp(t, *stops):
    """A gradient through colours, `t` from 0 to 1."""
    t = np.clip(t, 0, 1) * (len(stops) - 1)
    i = np.minimum(t.astype(int), len(stops) - 2)
    f = (t - i)[..., None]
    table = np.array(stops, float)
    return table[i] * (1 - f) + table[i + 1] * f


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = t[..., None] if np.ndim(a) == 3 and np.ndim(t) == 2 else t
    return a * (1 - t) + b * t


def slope(height, strength):
    """Turns a height image into the red and green of the detail image."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    k = 1 / np.sqrt(dx * dx + dy * dy + 1)
    return -dx * k, -dy * k


def save(name, colour, height=None, strength=1.0, rough=0.7, quality=88):
    """Rows run upwards, like texture coordinates do."""
    OUT.mkdir(parents=True, exist_ok=True)
    if colour is not None:
        srgb = np.where(colour <= 0.0031308, colour * 12.92, 1.055 * np.maximum(colour, 0) ** (1 / 2.4) - 0.055)
        data = np.clip(srgb * 255 + rng.random(srgb.shape) - 0.5, 0, 255).astype(np.uint8)
        Image.fromarray(data[::-1]).save(OUT / f"{name}.webp", quality=quality, method=6)
    if height is not None:
        nx, ny = slope(height, strength)
        detail = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, np.broadcast_to(rough, height.shape)], -1)
        data = np.clip(detail * 255, 0, 255).round().astype(np.uint8)
        Image.fromarray(data[::-1]).save(OUT / f"{name}_d.webp", quality=92, method=6)
    print(name, flush=True)


def parquet():
    """Smoked oak in a herringbone. Tile: 2.16 m."""
    size, n, periods = 2048, 6, 2
    cells = 2 * n * periods
    u, v = grid(size)
    x, y = u * cells, v * cells
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    k = (i - j) % (2 * n)
    flat = k < n
    pi, pj = np.where(flat, i - k, i) % cells, np.where(flat, j, j - (2 * n - 1 - k)) % cells
    along = np.where(flat, (x - i) + k, (y - j) + (2 * n - 1 - k))
    across = np.where(flat, y - j, x - i)
    seed = rng.random((cells, cells, 4))[pj, pi]
    grain = cloud(1024, 1.25, (1.0, 0.055))
    fibre = cloud(1024, 0.55, (1.0, 0.02), low=8)
    gx = ((along / n + seed[..., 0] * 7) * 0.45 * 1024).astype(int) % 1024
    gy = ((across * 0.16 + seed[..., 1] * 5) * 1024).astype(int) % 1024
    g, f = grain[gy, gx], fibre[gy, gx]
    tone = 0.46 + 0.30 * (seed[..., 2] - 0.5) + 0.26 * g + 0.12 * f
    colour = ramp(tone, (0.055, 0.024, 0.012), (0.150, 0.070, 0.032), (0.285, 0.150, 0.070), (0.40, 0.235, 0.120))
    colour *= (1 + 0.16 * (seed[..., 3:4] - 0.5) * np.array([1.0, 0.2, -0.8]))
    edge = np.minimum(np.minimum(across, 1 - across), np.minimum(along, n - along))
    gap = step(0.012, 0.045, edge)
    colour *= (0.22 + 0.78 * gap)[..., None]
    height = np.minimum(edge, 0.06) * 9 + 0.05 * f + (seed[..., 0] - 0.5) * 0.02
    rough = 0.34 + 0.10 * (0.5 - g) + 0.06 * cloud(size, 1.6) + 0.35 * (1 - gap)
    save("parquet", colour, height, 1.6, rough)


def wallpaper():
    """Rose silk with gold fans, every fan a little dial. Tile: 0.72 m."""
    size, columns = 1024, 4
    u, v = grid(size)
    r_unit = 1 / columns
    best = np.zeros((size, size), int) - 1
    dist, ang = np.ones((size, size)), np.zeros((size, size))
    # Lower rows lie on top of higher ones, like scales.
    for row in range(columns * 2 + 2, -3, -1):
        for col in range(-1, columns + 1):
            cx = (col + 0.5 * (row % 2) + 0.5) * r_unit
            cy = row * r_unit * 0.5
            dx, dy = u - cx, v - cy
            d = np.hypot(dx, dy) / (r_unit * 0.5)
            inside = (d <= 1.0) & (dy > -r_unit * 0.6)
            dist = np.where(inside, d, dist)
            ang = np.where(inside, np.arctan2(dx, dy), ang)
            best = np.where(inside, row * 100 + col, best)
    def line(at, half):
        return 1 - step(half * 0.55, half, np.abs(dist - at))
    gold = np.maximum.reduce([line(0.965, 0.040), line(0.80, 0.018), line(0.20, 0.020)])
    rays = np.abs(((ang / (math.pi / 6) + 0.5) % 1) - 0.5) * (math.pi / 6) * dist
    gold = np.maximum(gold, (1 - step(0.007, 0.016, rays)) * (dist > 0.20) * (dist < 0.80))
    ticks = np.abs(((ang / (math.pi / 30) + 0.5) % 1) - 0.5) * (math.pi / 30) * dist
    gold = np.maximum(gold, (1 - step(0.006, 0.013, ticks)) * (dist > 0.84) * (dist < 0.93) * 0.9)
    silk = cloud(size, 0.7, (1.0, 0.03), low=6) * 0.5 + cloud(size, 0.7, (0.03, 1.0), low=6) * 0.5
    big = cloud(size, 1.8)
    base = np.array([0.455, 0.185, 0.150]) * (1 + 0.10 * silk + 0.05 * big)[..., None]
    base *= (0.90 + 0.18 * step(0.2, 1.0, dist))[..., None]
    colour = mix(base, np.array([0.80, 0.52, 0.22]) * np.ones_like(base), gold * 0.92)
    rough = mix(0.72 + 0.06 * silk, 0.26, gold)
    save("wallpaper", colour, gold * 0.5 + 0.08 * silk, 1.4, rough)


def stone_family():
    size = 1024
    def veins(count, warp):
        total = np.zeros((size, size))
        for i in range(count):
            a, b = cloud(size, 1.9), cloud(size, 1.9)
            ridge = 1 - np.abs(a + warp * b)
            total = np.maximum(total, ridge ** (26 + 30 * i) * (0.55 + 0.45 * cloud(size, 1.5)) / (1 + 0.4 * i))
        return np.clip(total, 0, 1)
    v = veins(3, 0.4)
    soft = cloud(size, 1.7)
    colour = ramp(0.55 + 0.35 * soft, (0.60, 0.555, 0.50), (0.74, 0.70, 0.64), (0.82, 0.79, 0.74))
    colour = mix(colour, np.array([0.30, 0.235, 0.165]) * np.ones_like(colour), v * 0.8)
    save("marble", colour, soft * 0.02, 1.0, 0.16 + 0.05 * v)
    v = veins(4, 0.55)
    colour = ramp(0.5 + 0.4 * soft, (0.010, 0.011, 0.013), (0.024, 0.026, 0.030), (0.042, 0.045, 0.050))
    colour = mix(colour, np.array([0.62, 0.55, 0.42]) * np.ones_like(colour), v ** 1.4 * 0.85)
    save("nero", colour, soft * 0.02, 1.0, 0.14 + 0.10 * v)

    # Limestone: plain, and laid in blocks of 90 x 45 cm. Tile: 1.8 m.
    pores = cloud(size, 0.9, low=20)
    stain = cloud(size, 1.9)
    fine = cloud(size, 1.2)
    base = ramp(0.5 + 0.25 * stain + 0.2 * fine, (0.27, 0.235, 0.195), (0.40, 0.36, 0.305), (0.50, 0.46, 0.40))
    base *= (1 - 0.35 * step(0.45, 0.9, -pores))[..., None]
    rough = 0.86 + 0.06 * fine
    save("stone", base, 0.5 * fine + 0.35 * pores, 1.2, rough)
    u, v = grid(size)
    rows, cols = 4, 2
    row = np.floor(v * rows).astype(int)
    x = (u * cols + 0.5 * (row % 2)) % cols
    col = np.floor(x).astype(int)
    fx, fy = (x % 1) * 0.9, ((v * rows) % 1) * 0.45
    edge = np.minimum(np.minimum(fx, 0.9 - fx), np.minimum(fy, 0.45 - fy))
    joint = step(0.004, 0.022, edge)
    tint = rng.random((rows, cols))[row, col]
    blocks = base * (0.86 + 0.24 * tint)[..., None] * (0.42 + 0.58 * joint)[..., None]
    save("stone_block", blocks, np.minimum(edge, 0.03) * 60 + 0.5 * fine + 0.35 * pores, 1.1, rough)


def wood():
    """Figured walnut. Tile: 0.9 m, grain running upwards."""
    size = 1024
    u, v = grid(size)
    bend = cloud(size, 2.0, (0.35, 1)) * 0.16
    rings = np.sin((u * 9 + bend * 9) * math.tau) * 0.5 + 0.5
    fibre = cloud(size, 0.55, (0.018, 1.0), low=8)
    broad = cloud(size, 1.6, (0.12, 1.0))
    tone = 0.32 + 0.24 * rings + 0.26 * broad + 0.16 * fibre
    colour = ramp(tone, (0.030, 0.013, 0.007), (0.095, 0.042, 0.020), (0.205, 0.100, 0.048), (0.30, 0.165, 0.085))
    save("walnut", colour, 0.25 * fibre, 0.9, 0.30 + 0.10 * (0.5 - fibre * 0.5))


def cloth():
    """Shared relief for textiles and snow; their colour is plain."""
    size = 512
    u, v = grid(size)
    n = 64
    weave = np.where((np.floor(u * n) + np.floor(v * n)) % 2 == 0, np.abs(np.sin(u * n * math.pi)), np.abs(np.sin(v * n * math.pi)))
    save("linen", None, 0.5 * weave + 0.5 * cloud(size, 1.4), 0.7, 0.90 + 0.05 * weave)
    nap = cloud(size, 0.75, (1.0, 0.45), low=3)
    save("velvet", None, nap + 0.6 * cloud(size, 1.8), 0.55, 0.82 + 0.12 * cloud(size, 1.5))
    save("snow", None, cloud(size, 0.95, low=4) * 1.2 + cloud(size, 2.0) * 2, 0.55, 0.62 + 0.25 * cloud(size, 0.6, low=20))
    hide = cloud(size, 1.0, low=12)
    save("leather", None, np.abs(hide), 1.8, 0.48 + 0.12 * hide)


def rug():
    """One round carpet: twelve petals for twelve strokes. 2.13 m radius."""
    size = 2048
    u, v = grid(size)
    x, y = (u - 0.5) * 2, (v - 0.5) * 2
    r, a = np.hypot(x, y), np.arctan2(x, y)
    petrol, wine, ivory, ochre, ink = (np.array(c) for c in ((0.030, 0.085, 0.092), (0.150, 0.022, 0.030), (0.52, 0.45, 0.34), (0.40, 0.225, 0.070), (0.012, 0.022, 0.028)))
    e = 0.0016
    def disc(d):
        return 1 - step(-e, e, d)
    colour = np.ones((size, size, 3)) * petrol
    def paint(mask, tone):
        nonlocal colour
        colour = mix(colour, np.ones_like(colour) * tone, mask)
    def ring(r0, r1, tone):
        paint(disc(r0 - r) * disc(r - r1), tone)
    def rays(count, r0, r1, w0, w1, tone, turn=0.0, tip=0.0):
        s = ((a + turn) / (math.tau / count) + 0.5) % 1 - 0.5
        off = np.abs(s) * math.tau / count * r
        t = np.clip((r - r0) / (r1 - r0), 0, 1)
        half = w0 + (w1 - w0) * t
        if tip:
            half = half * np.sqrt(np.clip((r1 - r) / tip, 0, 1))
        paint(disc(off - half) * disc(r0 - r) * disc(r - r1), tone)
    # Border.
    ring(0.86, 1.0, ink)
    rays(120, 0.905, 0.955, 0.011, 0.012, ochre)
    ring(0.965, 0.978, ivory)
    ring(0.868, 0.884, ivory)
    ring(0.835, 0.856, wine)
    # Fans between the hours, then the hours themselves.
    for k, tone in enumerate((ochre, petrol, ivory, petrol, wine)):
        rays(12, 0.30, 0.820 - k * 0.040, 0.020, 0.196 - k * 0.026, tone, math.tau / 24, 0.16)
    rays(12, 0.24, 0.80, 0.006, 0.030, ink)
    rays(12, 0.26, 0.78, 0.003, 0.020, ochre)
    rays(60, 0.23, 0.27, 0.0032, 0.0032, ivory)
    ring(0.0, 0.235, ink)
    ring(0.205, 0.220, ochre)
    rays(24, 0.055, 0.195, 0.002, 0.012, ochre, 0, 0.03)
    rays(12, 0.055, 0.195, 0.003, 0.020, ivory, 0, 0.05)
    ring(0.0, 0.050, wine)
    ring(0.050, 0.058, ivory)
    pile = cloud(size, 0.45, low=40)
    worn = cloud(size, 1.9)
    knots = np.sin(r * 2.13 * 420) * 0.5 + 0.5
    colour *= (0.92 + 0.22 * pile + 0.10 * worn - 0.08 * knots)[..., None]
    save("rug", colour)


if __name__ == "__main__":
    import sys
    from concurrent.futures import ProcessPoolExecutor
    jobs = [parquet, wallpaper, stone_family, wood, cloth, rug]
    chosen = [j for j in jobs if len(sys.argv) < 2 or j.__name__ in sys.argv[1:]]
    with ProcessPoolExecutor() as pool:
        for done in [pool.submit(j) for j in chosen]:
            done.result()
