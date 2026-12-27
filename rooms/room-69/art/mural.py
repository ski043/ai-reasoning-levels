"""Paints the panoramic wallpaper: the Alps at dusk, around three walls of the room.

usage: python art/mural.py <mountains.npy> <output.png> [scale]

The mountains come from mountains.py. They are lit by a low sun, seen through evening
haze, and then painted over with a brush filter. The village, the hotel and the woods
are drawn on top.

Along the wall:  0..6 m left wall (window to back), 6..13.2 back wall, 13.2..19.2 right wall
Up the wall:     0..2.95 m above the panelling
"""
import sys

import numpy as np
from numba import njit, prange
from PIL import Image, ImageDraw
from scipy import ndimage

from mountains import SPAN

WIDTH_M, HEIGHT_M = 19.2, 2.95
LAND = sys.argv[1]
SCALE = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
W, H = int(8192 * SCALE), int(1280 * SCALE)
DEG_PER_M = 13.0
LOW_DEG = -4.0  # elevation at the lower edge
NEAR, FAR = 2.6, 14.6  # km
CAMERA = 0.34  # km above the valley floor
PIXELS_PER_M = W / WIDTH_M


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


@njit(cache=True)
def sample(field, x, y):
    size = field.shape[0]
    i = min(max((x + SPAN / 2) / SPAN * size - 0.5, 0.0), size - 1.001)
    j = min(max((y + SPAN / 2) / SPAN * size - 0.5, 0.0), size - 1.001)
    a, b = int(i), int(j)
    u, v = i - a, j - b
    return (field[b, a] * (1 - u) + field[b, a + 1] * u) * (1 - v) + (field[b + 1, a] * (1 - u) + field[b + 1, a + 1] * u) * v


@njit(parallel=True, cache=True)
def shadows(land, sun):
    """How much of the low sun reaches each spot, with softer edges further from the ridge."""
    size = land.shape[0]
    lit = np.ones((size, size), np.float32)
    cell = SPAN / size
    for j in prange(size):
        for i in range(size):
            x, y, z = (i + 0.5) * cell - SPAN / 2, (j + 0.5) * cell - SPAN / 2, land[j, i]
            open_sky = 1.0
            t = cell * 1.5
            while t < 9 and z + sun[2] * t < 3.4 and open_sky > 0:
                clear = z + sun[2] * t - sample(land, x + sun[0] * t, y + sun[1] * t)
                open_sky = min(open_sky, 1 + clear / (0.012 + 0.03 * t))
                t *= 1.035
                t += cell * 0.4
            lit[j, i] = max(open_sky, 0.0)
    return lit


@njit(parallel=True, cache=True)
def look(land, angles, elevations):
    """Distance to the land behind every point of the wall, or 0 for open sky."""
    height, width = elevations.size, angles.size
    seen = np.zeros((height, width), np.float32)
    for c in prange(width):
        sa, ca = np.sin(angles[c]), np.cos(angles[c])
        row, r = height - 1, NEAR
        before, r_before = -90.0, NEAR
        while r < FAR and row >= 0:
            e = np.degrees(np.arctan2(sample(land, r * sa, r * ca) - CAMERA, r))
            while row >= 0 and elevations[row] <= e:
                t = (elevations[row] - before) / max(e - before, 1e-6)
                seen[row, c] = r_before + min(max(t, 0.0), 1.0) * (r - r_before)
                row -= 1
            before, r_before = e, r
            r += 0.0035 * r**0.5
    return seen


@njit(parallel=True, cache=True)
def pick(field, seen, angles):
    out = np.zeros(seen.shape, np.float32)
    for c in prange(seen.shape[1]):
        sa, ca = np.sin(angles[c]), np.cos(angles[c])
        for row in range(seen.shape[0]):
            if seen[row, c] > 0:
                out[row, c] = sample(field, seen[row, c] * sa, seen[row, c] * ca)
    return out


def spectrum(seed, size, beta, low, high=1e9):
    f = np.hypot(np.fft.rfftfreq(size)[None] * size, np.fft.fftfreq(size)[:, None] * size)
    white = np.fft.rfft2(np.random.default_rng(seed).standard_normal((size, size)))
    field = np.fft.irfft2(white * np.where((f >= low) & (f <= high), np.maximum(f, 1e-6) ** -beta, 0), (size, size))
    return (field / field.std()).astype(np.float32)


def render_mountains():
    land = np.load(LAND).astype(np.float32) * 1.16
    size = 3072
    land = ndimage.zoom(land, size / land.shape[0], order=3)
    # Broken rock: sharp little ribs, stronger the higher the mountain.
    ribs = 1 - np.abs(spectrum(3, size, 1.45, 60))
    land = land + (0.016 * ribs + 0.0035 * (1 - np.abs(spectrum(4, size, 1.2, 240)))) * smooth(0.25, 1.6, land)
    cell = SPAN / size
    gy, gx = np.gradient(land, cell)
    sun = np.array([-0.86, -0.44, 0.27])
    sun /= np.linalg.norm(sun)
    up = 1 / np.sqrt(gx * gx + gy * gy + 1)
    facing = np.clip((-gx * sun[0] - gy * sun[1] + sun[2]) * up, 0, 1)
    sunlight = (facing * shadows(land, sun)).astype(np.float32)
    hollow = land - ndimage.gaussian_filter(land, 0.16 / cell)
    shelf = land - ndimage.gaussian_filter(land, 0.05 / cell)
    patchy = spectrum(5, size, 1.1, 80)
    calm = ndimage.gaussian_filter(land, 0.028 / cell)
    cy, cx = np.gradient(calm, cell)
    snow = smooth(0.50, 0.60, 1 / np.sqrt(cx * cx + cy * cy + 1) - 1.9 * shelf + 0.014 * patchy + 0.02 * smooth(1.4, 2.8, land))
    fields = {"land": land, "sun": sunlight, "up": up, "hollow": hollow, "snow": snow, "patchy": patchy}

    angles = np.radians((np.arange(W) + 0.5) / PIXELS_PER_M * DEG_PER_M - WIDTH_M * DEG_PER_M / 2)
    elevations = LOW_DEG + (np.arange(H)[::-1] + 0.5) / PIXELS_PER_M * DEG_PER_M
    seen = look(land, angles, elevations)
    result = {name: pick(field.astype(np.float32), seen, angles) for name, field in fields.items()}
    result["distance"] = seen
    return seen == 0, result


def color(*c):
    return np.array(c, float) / 255


def ramp(t, stops):
    """Smooth colour gradient through (position, colour) stops."""
    xs = [s[0] for s in stops]
    cs = np.array([s[1] for s in stops], float) / 255
    return np.stack([np.interp(t, xs, cs[:, k]) for k in range(3)], -1)


SKY = [
    (0.00, (246, 190, 158)), (0.35, (240, 166, 146)), (0.75, (214, 134, 144)), (1.15, (160, 106, 146)),
    (1.65, (98, 82, 136)), (2.20, (54, 60, 112)), (2.95, (24, 34, 72)),
]


def brush(image, radius):
    """Kuwahara filter: every point takes the colour of its calmest neighbourhood, like a brush stroke."""
    size = radius // 2 * 2 + 1
    luma = image.mean(-1)
    best = np.full(luma.shape, np.inf)
    out = image.copy()
    for oy in (-1, 1):
        for ox in (-1, 1):
            shift = (oy * (size // 2), ox * (size // 2))
            mean = ndimage.uniform_filter(luma, size, origin=shift)
            spread = ndimage.uniform_filter(luma * luma, size, origin=shift) - mean * mean
            here = spread < best
            best = np.where(here, spread, best)
            for k in range(3):
                out[..., k] = np.where(here, ndimage.uniform_filter(image[..., k], size, origin=shift), out[..., k])
    return out


def band_noise(seed, sx, sy, shape=None):
    shape = shape or (H, W)
    field = ndimage.gaussian_filter(np.random.default_rng(seed).standard_normal(shape), (sy, sx), mode=("reflect", "wrap"))
    return field / field.std()


def meadow(image, line, near, far, seed):
    """A snow field that ends in the curve `line` (metres up the wall, per pixel column)."""
    up = (np.arange(H)[::-1, None] + 0.5) / PIXELS_PER_M
    depth = line[None, :] - up
    cover = smooth(-0.004, 0.006, depth)[..., None]
    drift = 0.05 * band_noise(seed, 70 * SCALE, 9 * SCALE) + 0.03 * band_noise(seed + 1, 18 * SCALE, 4 * SCALE)
    t = smooth(0.0, 0.34, depth + drift)[..., None]
    snow = (color(*far) * (1 - t) + color(*near) * t) * (1 + 0.8 * drift[..., None])
    rim = np.exp(-np.clip(depth, 0, 1) / 0.018)[..., None] * 0.35
    return image * (1 - cover) + (snow * (1 - rim) + color(255, 206, 190) * rim) * cover


def firs(image, line, depth, size, count, seed, dark, frost, clump=0.0):
    """Snow-laden firs standing on the meadow below `line`, the nearest painted last."""
    rng = np.random.default_rng(seed)
    k = 2
    canvas = Image.new("RGBA", (W * k, H * k), tuple(dark) + (0,))
    pen = ImageDraw.Draw(canvas)
    f = PIXELS_PER_M * k
    groups = band_noise(seed + 9, 0.35 * PIXELS_PER_M, 1, (3, W))[1]
    spots = []
    while len(spots) < count:
        s = rng.random() * WIDTH_M
        c = min(int(s / WIDTH_M * W), W - 1)
        if groups[c] > rng.normal(clump, 0.35):
            spots.append((line[c] - depth * rng.random() ** 1.3, s))
    for ground, s in sorted(spots, reverse=True):
        tall = size * rng.uniform(1.5, 3.3) * (1 + 0.5 * (line.max() - ground))
        wide = tall * rng.uniform(0.17, 0.23)
        tiers, lean = 8, rng.normal(0, 0.012) * tall
        shade = rng.uniform(0.82, 1.12)
        body, light = tuple(int(v * shade) for v in dark) + (255,), tuple(int(v * shade) for v in frost) + (255,)
        at = lambda x, y: (x * f, H * k - y * f)
        for tier in range(tiers):
            q = tier / tiers
            y0, y1 = ground + tall * (0.05 + 0.93 * q), ground + tall * min(1, 0.05 + 0.93 * (q + 1.9 / tiers))
            half, x = wide * (1 - q) ** 0.9 * rng.uniform(0.85, 1.12), s + lean * q
            droop = 0.10 * tall / tiers
            pen.polygon([at(x - half, y0 - droop), at(x, y0 + droop), at(x + half, y0 - droop), at(x, y1)], fill=body)
            pen.polygon([at(x - half, y0 - droop), at(x - half * 0.62, y0 + droop * 0.4), at(x - half * 0.15, y0 + (y1 - y0) * 0.52), at(x, y1)], fill=light)
    art = np.asarray(canvas.resize((W, H), Image.LANCZOS), float) / 255
    a = art[..., 3:]
    return image * (1 - a) + art[..., :3] * a


def curve(seed, level, swing, waves):
    rng = np.random.default_rng(seed)
    s = np.arange(W) / W * 2 * np.pi
    line = sum(rng.uniform(0.4, 1) / k * np.sin(k * s * waves + rng.uniform(0, 6.3)) for k in range(1, 6))
    return level + swing * line


class Drawing:
    """Vector drawing in metres on the wall, four times finer than the wallpaper."""

    def __init__(self, left, bottom, width, height):
        self.k = 3
        self.left, self.bottom, self.width, self.height = left, bottom, width, height
        self.f = PIXELS_PER_M * self.k
        self.image = Image.new("RGBA", (int(width * self.f), int(height * self.f)), (0, 0, 0, 0))
        self.pen = ImageDraw.Draw(self.image)

    def poly(self, points, fill):
        self.pen.polygon([(x * self.f, self.image.height - y * self.f) for x, y in points], fill=fill)

    def box(self, x, y, w, h, fill):
        self.poly([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], fill)

    def disc(self, x, y, r, fill):
        self.pen.ellipse([(x - r) * self.f, self.image.height - (y + r) * self.f, (x + r) * self.f, self.image.height - (y - r) * self.f], fill=fill)

    def onto(self, image):
        small = self.image.resize((max(1, self.image.width // self.k), max(1, self.image.height // self.k)), Image.LANCZOS)
        art = np.asarray(small, float) / 255
        x0, y1 = int(self.left * PIXELS_PER_M), H - int(self.bottom * PIXELS_PER_M)
        y0 = y1 - art.shape[0]
        a = art[..., 3:]
        image[y0:y1, x0:x0 + art.shape[1]] = image[y0:y1, x0:x0 + art.shape[1]] * (1 - a) + art[..., :3] * a


SNOW_LIT, SNOW_SHADE, GLOW = (250, 214, 200, 255), (132, 134, 182, 255), (255, 214, 128, 255)


def chalet(d, x, y, w, rng, wall=(104, 66, 58, 255)):
    h = w * 0.55
    d.box(x, y, w, h, wall)
    d.box(x, y, w, h * 0.34, (196, 176, 176, 255))
    d.poly([(x - 0.16 * w, y + h * 0.92), (x + w / 2, y + h * 1.62), (x + w * 1.16, y + h * 0.92)], (78, 48, 48, 255))
    d.poly([(x - 0.18 * w, y + h * 0.98), (x + w / 2, y + h * 1.72), (x + w * 1.18, y + h * 0.98), (x + w * 1.08, y + h * 1.0), (x + w / 2, y + h * 1.50), (x - 0.08 * w, y + h * 1.0)], SNOW_LIT)
    for row in range(2):
        for k in range(3):
            if rng.random() < 0.8:
                d.box(x + w * (0.14 + 0.28 * k), y + h * (0.12 + 0.44 * row), w * 0.15, h * 0.2, GLOW)


def village(image):
    rng = np.random.default_rng(12)
    d = Drawing(0.35, 0.30, 2.6, 1.0)
    for x, y, w in [(0.12, 0.17, 0.15), (0.34, 0.21, 0.13), (0.92, 0.23, 0.14), (1.95, 0.21, 0.13), (2.15, 0.16, 0.15), (0.55, 0.13, 0.19), (1.12, 0.15, 0.17), (1.38, 0.10, 0.21), (1.68, 0.13, 0.18), (0.22, 0.05, 0.22), (0.84, 0.05, 0.22), (1.92, 0.04, 0.24)]:
        chalet(d, x, y, w, rng)
    # the church with its onion dome
    x, y = 0.79, 0.20
    d.box(x, y, 0.085, 0.36, (222, 200, 196, 255))
    d.box(x + 0.055, y, 0.03, 0.36, (164, 146, 172, 255))
    d.poly([(x - 0.012, y + 0.36), (x + 0.0425, y + 0.41), (x + 0.097, y + 0.36)], (62, 78, 84, 255))
    d.disc(x + 0.0425, y + 0.425, 0.042, (62, 78, 84, 255))
    d.poly([(x + 0.022, y + 0.455), (x + 0.0425, y + 0.56), (x + 0.063, y + 0.455)], (62, 78, 84, 255))
    d.box(x + 0.03, y + 0.26, 0.024, 0.05, GLOW)
    d.box(x + 0.02, y + 0.10, 0.014, 0.06, GLOW)
    d.box(x + 0.052, y + 0.10, 0.014, 0.06, GLOW)
    d.onto(image)


def grand_hotel(image):
    """This hotel, on its hill. One window under the roof is brighter than all the others."""
    d = Drawing(14.98, 0.60, 1.5, 1.15)
    wall, shade, roof = (226, 178, 170, 255), (170, 130, 158, 255), (70, 82, 104, 255)
    def wing(x, w, h, floors, columns):
        d.box(x, 0, w, h, wall)
        d.box(x + w * 0.86, 0, w * 0.14, h, shade)
        d.poly([(x - 0.015, h), (x + 0.03, h + 0.13), (x + w - 0.03, h + 0.13), (x + w + 0.015, h)], roof)
        d.poly([(x + 0.012, h + 0.085), (x + 0.03, h + 0.145), (x + w - 0.03, h + 0.145), (x + w - 0.012, h + 0.085)], SNOW_LIT)
        rng = np.random.default_rng(int(x * 100) + 5)
        for f in range(floors):
            for c in range(columns):
                on = rng.random() < 0.72
                d.box(x + w * (c + 0.32) / columns, h * (f + 0.30) / floors, w / columns * 0.38, h / floors * 0.46, GLOW if on else (92, 84, 122, 255))
            d.box(x - 0.006, h * (f + 0.08) / floors, w + 0.012, 0.008, (244, 214, 206, 255))
    wing(0.10, 0.42, 0.50, 5, 8)
    wing(0.96, 0.42, 0.50, 5, 8)
    wing(0.46, 0.56, 0.62, 6, 9)
    for x in (0.40, 0.94):  # towers
        d.box(x, 0, 0.13, 0.76, wall)
        d.box(x + 0.10, 0, 0.03, 0.76, shade)
        d.poly([(x - 0.02, 0.76), (x + 0.065, 1.02), (x + 0.15, 0.76)], roof)
        d.poly([(x + 0.02, 0.88), (x + 0.065, 1.03), (x + 0.11, 0.88), (x + 0.065, 0.93)], SNOW_LIT)
        for f in range(7):
            d.box(x + 0.045, 0.06 + f * 0.10, 0.03, 0.05, GLOW)
    d.poly([(0.665, 0.62), (0.69, 0.735), (0.80, 0.735), (0.825, 0.62)], (255, 244, 206, 255))
    d.box(0.715, 0.75, 0.004, 0.11, (60, 50, 70, 255))
    d.poly([(0.719, 0.86), (0.79, 0.845), (0.719, 0.82)], (196, 58, 48, 255))
    d.onto(image)
    y, x = np.mgrid[0:H, 0:W]
    cx, cy = (14.98 + 0.745) * PIXELS_PER_M, H - (0.60 + 0.68) * PIXELS_PER_M
    halo = np.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (0.17 * PIXELS_PER_M) ** 2))[..., None]
    image += halo * color(255, 196, 120) * 0.34


def main():
    sky, land = render_mountains()
    up_wall = np.broadcast_to((np.arange(H)[::-1, None] + 0.5) / PIXELS_PER_M, (H, W))
    along = np.broadcast_to((np.arange(W)[None] + 0.5) / PIXELS_PER_M, (H, W))
    # The last light is on the left wall, night comes from the right.
    dusk = 0.10 * np.cos((along - 5.0) / WIDTH_M * 2 * np.pi)
    clouds = band_noise(21, 210 * SCALE, 11 * SCALE) + 0.6 * band_noise(22, 80 * SCALE, 5 * SCALE)
    picture = ramp(up_wall - dusk + 0.05 * clouds, SKY)
    streak = smooth(0.5, 1.9, clouds) * smooth(2.3, 1.1, up_wall) * 0.42
    picture = picture * (1 - streak[..., None]) + (ramp(up_wall * 0.55, SKY) * 1.05) * streak[..., None]

    snow_sun, snow_shade = color(255, 188, 158), color(104, 112, 176)
    rock_sun, rock_shade = color(176, 98, 88), color(46, 46, 90)
    sun = smooth(0.02, 0.62, land["sun"])[..., None]
    snow = land["snow"][..., None]
    strata = 1 + 0.10 * np.sin(land["land"] * 62 + 2.2 * land["patchy"])[..., None] * (1 - snow)
    sky_light = (0.48 + 0.62 * land["up"] + 2.6 * np.clip(land["hollow"], -0.16, 0.12))[..., None]
    ground = (snow_shade * snow + rock_shade * (1 - snow)) * sky_light * (1 - 0.78 * sun)
    ground = (ground + (snow_sun * snow + rock_sun * (1 - snow)) * sun * (0.62 + 0.42 * sky_light)) * strata
    low = smooth(0.95, 0.35, land["land"] + 0.06 * land["patchy"])[..., None]  # woods on the lower slopes
    ground = ground * (1 - 0.72 * low) + (color(52, 62, 100) * (1 - sun) + color(122, 92, 104) * sun) * low * 0.72
    haze_color = ramp(np.clip(up_wall * 0.55, 0, 2.95), SKY) * 0.82 + color(150, 132, 184) * 0.18
    haze = 1 - np.exp(-np.maximum(land["distance"] - 4.5, 0) / 13.0)
    haze = np.clip(haze + 0.36 * smooth(0.7, 0.1, land["land"]), 0, 0.92)[..., None]
    ground = ground * (1 - haze) + haze_color * haze
    picture = np.where(sky[..., None], picture, ground)

    # evening mist lies in the valley
    mist = np.exp(-(((up_wall - 0.60 - 0.05 * band_noise(31, 260 * SCALE, 60 * SCALE)) / 0.13) ** 2)) * (0.55 + 0.2 * band_noise(32, 160 * SCALE, 14 * SCALE))
    picture = picture * (1 - np.clip(mist, 0, 0.8)[..., None]) + color(226, 172, 176) * np.clip(mist, 0, 0.8)[..., None]

    picture = brush(brush(picture, max(2, round(5 * SCALE))), max(1, round(3 * SCALE)))
    at = np.arange(W) / PIXELS_PER_M
    hotel_hill = 0.30 * np.exp(-(((at - 15.72) / 0.80) ** 2))
    village_dip = 0.10 * np.exp(-(((at - 1.6) / 1.5) ** 2))
    line = curve(41, 0.56, 0.045, 2) + hotel_hill * 0.7 - village_dip
    picture = meadow(picture, line, (142, 132, 184), (196, 158, 182), 201)
    picture = firs(picture, line + 0.01, 0.14, 0.030, int(1500), 141, (62, 72, 108), (176, 156, 186), 0.1)
    line = curve(42, 0.42, 0.05, 3) + hotel_hill - village_dip * 1.4
    picture = meadow(picture, line, (112, 112, 170), (190, 160, 188), 203)
    picture = firs(picture, line, 0.16, 0.045, int(900), 142, (42, 56, 86), (158, 150, 188), 0.55)
    village(picture)
    grand_hotel(picture)
    line = curve(43, 0.25, 0.045, 2) + hotel_hill * 0.75 - village_dip * 0.7
    picture = meadow(picture, line, (84, 92, 150), (168, 152, 188), 205)
    picture = firs(picture, line + 0.02, 0.17, 0.070, int(640), 143, (28, 46, 62), (138, 142, 184), 0.45)
    line = curve(44, 0.07, 0.03, 3)
    picture = meadow(picture, line, (56, 68, 112), (130, 130, 176), 207)
    picture = firs(picture, line + 0.03, 0.22, 0.125, int(420), 144, (16, 36, 40), (112, 124, 166), -0.1)
    picture = brush(picture, max(1, round(2 * SCALE)))

    # printed on paper: slightly uneven colour and fine bristle marks
    picture *= (1 + 0.020 * band_noise(61, 26 * SCALE, 1.2) + 0.014 * band_noise(62, 1.2, 1.2) + 0.018 * band_noise(63, 90 * SCALE, 90 * SCALE))[..., None]
    dither = np.random.default_rng(9).random((H, W, 1))
    Image.fromarray(np.clip(picture * 255 + dither, 0, 255).astype(np.uint8)).save(sys.argv[2])


if __name__ == "__main__":
    main()
