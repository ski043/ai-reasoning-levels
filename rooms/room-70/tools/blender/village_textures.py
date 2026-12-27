"""Procedural tiling textures for the miniature: painted plaster, stained wood, flocked snow, slate, stone, brass.

Writes two vertical strips of 512 x 512 tiles, one tile per material layer (order as in village_kit):
  village-detail.webp   sRGB colour detail, multiplied by the tint of the vertex; the last tile holds lit windows
  village-surface.webp  normal x, normal y, roughness

    python village_textures.py <output folder>
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

N = 512
rng = np.random.default_rng(70)
V, U = np.mgrid[0:N, 0:N] / N  # V grows downwards in the image, U to the right


def blur(field, sigma):
    return gaussian_filter(field, sigma, mode="wrap")


def cloud(beta: float, stretch=(1.0, 1.0), low=1) -> np.ndarray:
    """Tiling noise with a power-law spectrum, zero mean and unit deviation. stretch > 1 elongates along (u, v)."""
    fy, fx = np.meshgrid(np.fft.fftfreq(N, 1 / N), np.fft.fftfreq(N, 1 / N), indexing="ij")
    f = np.hypot(fx * stretch[0], fy * stretch[1])
    f[0, 0] = 1
    amplitude = np.where(f < low, 0, f ** -beta)
    amplitude[0, 0] = 0
    field = np.fft.ifft2(np.fft.fft2(rng.normal(size=(N, N))) * amplitude).real
    return field / field.std()


def cells(count: int, relax=2):
    """Tiling Worley cells: distance to the nearest border (in tile units) and the cell number."""
    points = rng.random((count, 2))
    grid = np.stack([U.ravel(), V.ravel()], 1)
    for _ in range(relax):
        owner = cKDTree(points, boxsize=1).query(grid[::7])[1]
        for k in range(count):
            mine = grid[::7][owner == k]
            if len(mine):
                points[k] = (points[k] + np.mean((mine - points[k] + 0.5) % 1 - 0.5, axis=0)) % 1
    d, i = cKDTree(points, boxsize=1).query(grid, k=2)
    return (d[:, 1] - d[:, 0]).reshape(N, N) / 2, i[:, 0].reshape(N, N)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def normal_from(height, strength):
    """height in texels; returns the normal along u and v packed to 0..1."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2 * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / 2 * strength
    length = np.sqrt(dx ** 2 + dy ** 2 + 1)
    return -dx / length * 0.5 + 0.5, -dy / length * 0.5 + 0.5


def tile(albedo, height, strength, roughness):
    if albedo.ndim == 2:
        albedo = np.repeat(albedo[..., None], 3, 2)
    nx, ny = normal_from(height, strength)
    return np.clip(albedo, 0, 1), np.clip(np.stack([nx, ny, np.broadcast_to(roughness, (N, N))], -1), 0, 1)


def snow():
    grains = blur(rng.normal(size=(N, N)), 1.3)
    grains /= grains.std()
    crust = cloud(1.7, low=3)
    albedo = 0.95 + 0.014 * crust + 0.02 * grains
    tone = np.stack([albedo - 0.012, albedo - 0.004, albedo + 0.01], -1)
    return tile(tone, 1.5 * grains + 3.2 * crust, 0.16, 0.92 + 0.05 * crust.clip(-1, 1))


def stucco():
    trowel = cloud(1.5, low=4)
    ridges = np.maximum(blur(trowel, 2) + 0.2, 0) ** 1.2
    sand = blur(rng.normal(size=(N, N)), 0.9)
    stain = cloud(2.1)
    border, _ = cells(26, relax=1)
    crack = smoothstep(0.0022, 0.0, border + 0.0012 * cloud(1.4, low=4)) * smoothstep(1.0, 2.2, cloud(1.8, low=2))
    albedo = 0.93 + 0.022 * stain - 0.03 * smoothstep(0.4, 1.4, -trowel) + 0.012 * sand / sand.std() - 0.13 * crack
    tone = np.stack([albedo, albedo - 0.006 - 0.008 * stain, albedo - 0.016 - 0.016 * stain], -1)
    return tile(tone, 3.4 * ridges + 3.4 * sand - 4 * crack, 0.42, 0.86 + 0.04 * trowel.clip(-2, 2))


def wood():
    drift = cloud(2.2, (6, 1))
    waves = V * 9 + 0.32 * drift + 0.2 * cloud(1.9, (3, 1))
    ring = 0.5 + 0.5 * np.sin(2 * np.pi * waves + 1.2 * np.sin(2 * np.pi * waves))
    pores = np.maximum(cloud(0.7, (22, 1)), 0)
    streak = cloud(1.2, (14, 1))
    albedo = 0.74 - 0.2 * ring ** 3 + 0.05 * streak - 0.075 * pores
    tone = np.stack([albedo, albedo * (0.965 - 0.02 * ring), albedo * (0.92 - 0.05 * ring)], -1)
    return tile(tone, -2.2 * ring ** 3 - 1.7 * pores + 0.6 * streak, 0.36, 0.62 + 0.12 * ring + 0.03 * streak)


def paint():
    strokes = cloud(1.1, (16, 1))
    peel = cloud(1.8, low=5)
    dust = smoothstep(1.9, 3.2, blur(rng.normal(size=(N, N)), 1.1) * 3.2)
    albedo = 0.95 + 0.014 * strokes + 0.016 * peel + 0.04 * dust
    return tile(albedo, 0.9 * strokes + 2.4 * peel + 1.2 * dust, 0.2, 0.42 + 0.05 * strokes.clip(-2, 2) + 0.05 * peel.clip(-2, 2))


def shingle():
    rows = 8
    row = np.floor(V * rows).astype(int)
    down = (V * rows) % 1  # 0 at the covered top of a shingle, 1 at its free edge
    albedo, height, gap = np.zeros((N, N)), np.zeros((N, N)), np.zeros((N, N))
    for r in range(rows):
        cuts = np.sort((np.arange(9) + rng.uniform(-0.26, 0.26, 9)) / 9)
        u = (U - rng.random()) % 1
        which = np.searchsorted(cuts, u.ravel()).reshape(N, N) % 9
        side = np.minimum.reduce([np.abs((u - c + 0.5) % 1 - 0.5) for c in cuts])
        tone, tilt, drop = rng.normal(0.76, 0.065, 9), rng.normal(0, 1, 9), rng.uniform(0, 0.12, 9)
        here = row == r
        edge = smoothstep(1 - drop[which], 0.985 - drop[which], down)
        albedo[here] = (tone[which] * (0.62 + 0.38 * edge))[here]
        height[here] = (down * 5 + tilt[which] * u * 8)[here] * edge[here]
        gap[here] = np.maximum(smoothstep(0.0045, 0.001, side), 1 - edge)[here]
    grain = cloud(1.3, (1, 8))
    albedo = albedo * (1 - 0.6 * gap) + 0.03 * grain
    return tile(albedo, blur(height - 5 * gap, 0.8) + 0.5 * grain, 0.5, 0.7 + 0.1 * gap)


def stone():
    border, number = cells(46)
    border = border + 0.004 * cloud(1.6, low=6)
    body = smoothstep(0.002, 0.012, border)
    tones = rng.normal(0.7, 0.07, 46)[number]
    warmth = rng.normal(0.01, 0.022, 46)[number]
    grit = cloud(1.2, low=5)
    albedo = (tones + 0.035 * grit) * body + 0.5 * (1 - body)
    tone = np.stack([albedo + warmth * body, albedo, albedo - warmth * body - 0.02], -1)
    return tile(tone, 9 * smoothstep(0.0, 0.03, border) + 0.9 * grit, 0.45, 0.84 + 0.02 * grit)


def metal():
    scratches = cloud(0.8, (30, 1))
    patina = cloud(1.9, low=2)
    albedo = 0.88 + 0.03 * scratches + 0.055 * patina
    tone = np.stack([albedo, albedo - 0.012 * patina, albedo - 0.03 * patina], -1)
    return tile(tone, 0.8 * scratches + 1.6 * patina, 0.16, 0.3 + 0.07 * patina + 0.03 * scratches)


# ---- lit windows: 4 x 4 little rooms behind a pane, brightest where their lamp is -------------------------------------

def windows():
    size = N // 4
    sheet = np.zeros((N, N, 3))
    for k in range(16):
        row, column = divmod(k, 4)
        sheet[row * size:(row + 1) * size, column * size:(column + 1) * size] = lit_room(k, size)
    flat = np.full((N, N), 0.5)
    return np.clip(sheet, 0, 1) ** (1 / 2.2), np.stack([flat, flat, np.full((N, N), 0.2)], -1)


def lit_room(kind: int, size: int):
    s = size * 3
    y, x = np.mgrid[0:s, 0:s] / s  # y = 0 at the top
    lamp = np.array([rng.uniform(0.3, 0.7), rng.uniform(0.22, 0.6)])
    glow = np.exp(-(((x - lamp[0]) / 0.42) ** 2 + ((y - lamp[1]) / 0.5) ** 2))
    level = 0.2 + 0.72 * glow
    warm, deep = np.array([1.0, 0.68, 0.31]), np.array([1.0, 0.46, 0.13])
    room = level[..., None] * (deep + (warm - deep) * glow[..., None])
    room *= 1 - 0.25 * smoothstep(0.62, 0.66, y)[..., None]  # the floor of the little room

    def cover(mask, colour, strength=1.0):
        nonlocal room
        room = room * (1 - strength * mask[..., None]) + np.asarray(colour) * level[..., None] * strength * mask[..., None]

    disc = lambda cx, cy, rx, ry: ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1
    if kind % 4 == 0:  # a table lamp with a shade
        shade = (np.abs(x - lamp[0]) < 0.07 + 0.1 * (y - 0.42)) & (y > 0.42) & (y < 0.6)
        cover(shade.astype(float), [2.1, 1.45, 0.75])
        cover(((np.abs(x - lamp[0]) < 0.012) & (y >= 0.6) & (y < 0.75)).astype(float), [0.1, 0.05, 0.02])
    if kind % 4 == 1:  # a small tree with candles
        tree = (np.abs(x - 0.55) < 0.27 * (y - 0.32)) & (y > 0.32) & (y < 0.9)
        cover(tree.astype(float), [0.1, 0.16, 0.05], 0.85)
        for _ in range(9):
            cy = rng.uniform(0.42, 0.86)
            cover(disc(0.55 + rng.uniform(-0.2, 0.2) * (cy - 0.32), cy, 0.014, 0.018).astype(float), [2.6, 1.9, 0.9])
    if kind % 4 == 2:  # an arch of candles on the sill
        for a in np.linspace(-1.1, 1.1, 7):
            cx, cy = 0.5 + 0.27 * np.sin(a), 0.98 - 0.34 * np.cos(a)
            cover(((np.abs(x - cx) < 0.011) & (y > cy) & (y < cy + 0.07)).astype(float), [0.12, 0.05, 0.02])
            cover(disc(cx, cy - 0.02, 0.014, 0.028).astype(float), [2.8, 2.1, 1.1])
        cover((np.abs(np.hypot((x - 0.5) / 0.27, (y - 1.05) / 0.34) - 1) < 0.045).astype(float), [0.12, 0.05, 0.02])
    if kind % 4 == 3:  # somebody is at home
        cover((disc(0.42, 0.56, 0.062, 0.078) | disc(0.42, 0.82, 0.13, 0.2)).astype(float), [0.13, 0.06, 0.03], 0.85)
        cover((disc(0.72, 0.8, 0.012, 0.18) | disc(0.7, 0.66, 0.07, 0.05) | disc(0.77, 0.72, 0.06, 0.04)).astype(float), [0.1, 0.13, 0.05], 0.8)

    # curtains: folds are bright where the cloth faces the lamp
    width = 0.2 + 0.05 * np.sin(kind * 1.7)
    for side in (0, 1):
        across = x if side == 0 else 1 - x
        drape = width * (0.62 + 0.5 * np.abs(y - 0.55) ** 1.4 + 0.12 * (y < 0.55))
        fold = 0.72 + 0.28 * np.sin(across * 105 + 2 * y + kind)
        cloth = [0.92, 0.7, 0.42] if kind % 3 else [0.95, 0.36, 0.2]
        cover(smoothstep(drape + 0.008, drape - 0.008, across) * 1.0, cloth, 0.86)
        room *= 1 - (smoothstep(drape + 0.008, drape - 0.008, across) * (1 - fold))[..., None] * 0.75
    valance = smoothstep(0.012, 0.0, y - 0.075 - 0.012 * np.abs(np.sin(x * 28)))
    cover(valance, [0.75, 0.5, 0.26], 0.8)
    room *= (1 - 0.35 * smoothstep(0.32, 0.5, np.maximum(np.abs(x - 0.5), np.abs(y - 0.5))))[..., None]
    soft = gaussian_filter(room, (1.6, 1.6, 0))  # old glass
    return soft.reshape(size, 3, size, 3, 3).mean((1, 3))


def main(folder: Path):
    tiles = [make() for make in (snow, stucco, wood, paint, shingle, stone, metal, windows)]
    folder.mkdir(parents=True, exist_ok=True)
    for name, k, quality in (("detail", 0, 88), ("surface", 1, 90)):
        strip = np.concatenate([t[k] for t in tiles])
        Image.fromarray((strip * 255 + 0.5).astype(np.uint8)).save(folder / f"village-{name}.webp", quality=quality, method=6)
        print(name, (folder / f"village-{name}.webp").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
