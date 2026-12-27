"""Raises a mountain range and lets water carve it.

usage: python art/mountains.py <output.npy> [cells] [seed]

The land is pushed up where a peak is wanted while rivers cut it down again (the
stream power law, solved implicitly from the valley upwards) and slopes that become
too steep slide off. What is left has the ridges and gullies of real mountains.
"""
import sys

import numpy as np
from numba import njit
from scipy import ndimage

SPAN = 30.0  # km, the viewer stands in the middle

# azimuth (degrees from the middle of the back wall), distance km, height km, radius km
PEAKS = [
    (-24.5, 6.6, 3.15, 2.0), (-33.0, 8.6, 2.3, 1.7), (-15.5, 9.6, 2.0, 1.8),
    (26.0, 7.2, 3.00, 2.5), (37.0, 8.4, 2.75, 1.8), (17.0, 9.4, 2.25, 1.8), (3.0, 12.2, 2.35, 2.3),
    (-47.0, 8.2, 2.55, 2.1), (-61.0, 9.0, 2.0, 1.9), (-77.0, 7.6, 2.65, 2.2), (-94.0, 9.4, 2.4, 2.1), (-108.0, 7.8, 2.8, 2.1),
    (52.0, 9.2, 2.2, 2.0), (67.0, 7.8, 2.45, 2.0), (82.0, 9.4, 2.3, 2.0), (95.0, 7.4, 2.8, 2.2), (113.0, 8.6, 2.6, 2.1),
]


def hills(seed, size, beta, low=1):
    rng = np.random.default_rng(seed)
    f = np.hypot(np.fft.fftfreq(size)[:, None] * size, np.fft.fftfreq(size)[None] * size)
    field = np.fft.ifft2(np.fft.fft2(rng.standard_normal((size, size))) * np.where(f >= low, np.maximum(f, 1e-6) ** -beta, 0)).real
    return field / field.std()


@njit(cache=True)
def carve(h, uplift, fixed, strength, talus, cell, steps):
    rows, cols = h.shape
    n = rows * cols
    z, u, base = h.ravel(), uplift.ravel(), fixed.ravel()
    receiver, length, area = np.empty(n, np.int64), np.empty(n), np.empty(n)
    for _ in range(steps):
        order = np.argsort(z)
        for i in range(n):
            receiver[i], length[i], area[i] = i, 1.0, 1.0
            y, x = i // cols, i % cols
            if base[i] or y == 0 or x == 0 or y == rows - 1 or x == cols - 1:
                continue
            best = 0.0
            for dy in range(-1, 2):
                for dx in range(-1, 2):
                    if dy == 0 and dx == 0:
                        continue
                    j = i + dy * cols + dx
                    d = cell * (1.41421356 if dy != 0 and dx != 0 else 1.0)
                    fall = (z[i] - z[j]) / d
                    if fall > best:
                        best, receiver[i], length[i] = fall, j, d
        for k in range(n - 1, -1, -1):
            i = order[k]
            if receiver[i] != i:
                area[receiver[i]] += area[i]
        for k in range(n):
            i = order[k]
            j = receiver[i]
            if base[i]:
                continue
            if j == i:
                z[i] += u[i]
                continue
            f = strength * np.sqrt(area[i]) * cell / length[i]
            z[i] = min((z[i] + u[i] + f * z[j]) / (1 + f), z[j] + talus[i // cols, i % cols] * length[i])
    return z.reshape(rows, cols)


def raise_range(size, seed):
    axis = (np.arange(size) + 0.5) / size * SPAN - SPAN / 2
    x, y = np.meshgrid(axis, axis)
    bend = 0.8
    wx, wy = x + bend * 0.5 * hills(seed + 1, size, 1.9), y + bend * 0.5 * hills(seed + 2, size, 1.9)
    r = np.hypot(x, y)
    want = 0.30 + 0.10 * hills(seed + 3, size, 1.7)
    for azimuth, distance, height, radius in PEAKS:
        a = np.radians(azimuth)
        d = np.hypot(wx - distance * np.sin(a), wy - distance * np.cos(a)) / radius
        want = np.maximum(want, height * np.exp(-(d**0.95) * 1.05))
    rise = np.clip((r - 2.5) / 2.2, 0, 1)
    want = np.maximum(want, 0.05) * rise * rise * (3 - 2 * rise)
    return want, r


def main():
    size = int(sys.argv[2]) if len(sys.argv) > 2 else 768
    seed = 100 * int(sys.argv[3]) if len(sys.argv) > 3 else 0
    land = None
    for level in (size // 4, size // 2, size):  # coarse to fine: big valleys first
        want, r = raise_range(level, seed)
        cell = SPAN / level
        start = want * 0.2 if land is None else ndimage.zoom(land, level / land.shape[0], order=1)
        start = start + 0.012 * np.abs(hills(seed + 4, level, 1.2, 8))
        talus = np.clip(1.42 + 0.26 * hills(seed + 5, level, 1.3, 4), 0.8, 2.3)
        steps = {size // 4: 160, size // 2: 60, size: 26}[level]
        land = carve(start.copy(), want * 0.055, r < 2.5, 0.060 * (level / 384) ** -0.5, talus, cell, steps)
        # Steer the summits to the heights the picture needs, keeping every ridge and gully.
        wide = 2.4 / cell
        reach = ndimage.gaussian_filter(ndimage.maximum_filter(land, int(wide)), wide / 2)
        goal = ndimage.gaussian_filter(ndimage.maximum_filter(want, int(wide)), wide / 2)
        land = land * np.clip(goal / np.maximum(reach, 0.05), 0.3, 3)
        print(level, "highest", land.max().round(2))
    np.save(sys.argv[1], land.astype(np.float32))


if __name__ == "__main__":
    main()
