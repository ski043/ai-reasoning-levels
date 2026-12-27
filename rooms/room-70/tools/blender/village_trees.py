"""Bottle-brush trees: bristles clamped between two twisted wires, trimmed to a cone, frosted, on a turned wooden foot.

Two things make the brush. Thin spiral sheets with a bristle texture (that is what such a brush really is) give the
depth and the hairy outline. Nested cones with a fur texture show the ends of the bristles that point at the viewer.
Every tree is one unit high; the page draws instances and scales them.
"""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw

from village_kit import Mesh, normalised

SHEET, WIRE, FOOT, CORE, FUR = range(5)  # stored in Mesh.layer
# turns of the wire, segments per turn, sides of the fur cones, number of fur cones, radius at the foot
SIZES = [(9, 11, 9, 4, 0.185), (12, 12, 10, 5, 0.172), (15, 13, 12, 6, 0.163), (20, 14, 15, 7, 0.156)]
FOLIAGE_START, FOLIAGE_END = 0.085, 0.985


def size_class(height: float) -> int:
    return int(np.searchsorted([3.5, 5.0, 7.7], height))


def radius_at(t, size: int):
    """Radius of the trimmed cone at height t (0..1 of the bristles)."""
    t = np.asarray(t, float)
    return SIZES[size][4] * ((1 - t) ** 0.96 * 0.99 + 0.01) * np.clip(0.5 + t / 0.06, 0, 1) ** 0.6


def brush(size: int) -> Mesh:
    turns, segments, sides, shells, _ = SIZES[size]
    rng = np.random.default_rng(300 + size)
    parts = []

    def add(position, normal, uv, index, layer, level=0.0):
        """`level` is how far out a fur cone lies, 0..1 (kept in Mesh.part)."""
        n = len(position)
        parts.append(Mesh(np.asarray(position, float), normalised(np.asarray(normal, float)), np.asarray(uv, float), np.ones((n, 3)),
                          np.full(n, layer, float), np.full(n, level, float), np.asarray(index, int)))

    def grid(rows, columns):
        i = np.arange(rows * columns).reshape(rows, columns)
        a, b, c, d = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
        return np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])

    count = turns * segments
    for strand in (0, np.pi):
        t = np.linspace(0, 1, count + 1)
        angle = t * turns * 2 * np.pi + strand
        y = FOLIAGE_START + (FOLIAGE_END - FOLIAGE_START) * t
        reach = radius_at(t, size) * (1.05 + rng.normal(0, 0.03, count + 1))
        lift = reach * (np.where(np.arange(count + 1) % 2, 1, -1) * rng.uniform(0.0, 0.1, count + 1) + rng.normal(0.03, 0.07, count + 1))
        out = np.stack([np.cos(angle), np.zeros_like(angle), np.sin(angle)], 1)
        inner = np.column_stack([out[:, 0] * 0.002, y, out[:, 2] * 0.002])
        outer = np.column_stack([out[:, 0] * reach, y + lift, out[:, 2] * reach])
        uv = np.stack([np.stack([t * turns * 2 + strand, 0 * t], 1), np.stack([t * turns * 2 + strand, 0 * t + 1], 1)], 1)
        add(np.stack([inner, outer], 1).reshape(-1, 3), np.repeat(out * 0.85 + [0, 0.42, 0], 2, 0), uv.reshape(-1, 2), grid(count + 1, 2)[:, ::-1], SHEET)

        # the wire itself shows below the bristles and as a cut end at the tip
        for y0, y1, steps, thick in ((0.02, FOLIAGE_START + 0.03, 9, 1.0), (FOLIAGE_END - 0.015, 1.0, 3, 0.4)):
            h = np.linspace(y0, y1, steps)
            a = h * 90 + strand
            path = np.stack([0.0045 * thick * np.cos(a), h, 0.0045 * thick * np.sin(a)], 1)
            ring_angle = np.linspace(0, 2 * np.pi, 5)
            spokes = np.stack([np.cos(ring_angle), 0 * ring_angle, np.sin(ring_angle)], 1)
            add((path[:, None] + 0.005 * thick * spokes[None]).reshape(-1, 3), np.tile(spokes, (steps, 1)), np.zeros((steps * 5, 2)), grid(steps, 5), WIRE)

    t = np.array([0, 0.055, 0.4, 0.78, 1.0])
    around = np.linspace(0, 2 * np.pi, sides + 1)
    for level in np.linspace(0.52, 1.0, shells):
        r = radius_at(t, size)[:, None] * level
        y = (FOLIAGE_START + (FOLIAGE_END - FOLIAGE_START) * t)[:, None] + 0.02 * r
        position = np.stack([r * np.cos(around), np.broadcast_to(y, (len(t), sides + 1)), r * np.sin(around)], -1)
        normal = np.broadcast_to(np.stack([np.cos(around) * 0.93, 0 * around + 0.36, np.sin(around) * 0.93], -1), position.shape)
        u, v = np.meshgrid(around / (2 * np.pi), t)
        add(position.reshape(-1, 3), normal.reshape(-1, 3), np.stack([u, v], -1).reshape(-1, 2), grid(len(t), sides + 1), FUR, level)

    def turned(profile, sides, layer):
        a = np.linspace(0, 2 * np.pi, sides + 1)
        for (r0, y0), (r1, y1) in zip(profile[:-1], profile[1:]):
            slope = np.array([y1 - y0, r0 - r1])
            c, s = np.cos(a), np.sin(a)
            position = np.concatenate([np.stack([r0 * c, 0 * a + y0, r0 * s], 1), np.stack([r1 * c, 0 * a + y1, r1 * s], 1)])
            normal = np.tile(np.stack([slope[0] * c, 0 * a + slope[1], slope[0] * s], 1), (2, 1))
            add(position, normal, position[:, [0, 2]] * 5, grid(2, sides + 1), layer)

    foot = [0.088, 0.072, 0.064, 0.056][size]
    turned([(foot, -0.02), (foot, 0.018), (foot * 0.93, 0.0245), (0.012, 0.0245)], 18, FOOT)
    turned([(0.5 * radius_at(0.02, size), FOLIAGE_START + 0.01), (0.002, FOLIAGE_END - 0.05)], 9, CORE)
    return Mesh.merge(parts)


def bristle_texture(path):
    """Single bristles from the wire (v = 0) to the tips (v = 1): R = coverage, G = frost, B = brightness."""
    rng = np.random.default_rng(5)
    width, height, fine = 512, 256, 4
    coverage, frost, tone = (Image.new("L", (width * fine, height * fine), c) for c in (0, 0, 90))
    draws = [ImageDraw.Draw(i) for i in (coverage, frost, tone)]
    count = 320
    for k in range(count):
        x = (k + rng.random()) / count * width
        long = np.clip(rng.normal(0.93, 0.055), 0.72, 1.0) * height
        lean = rng.normal(0, 10)
        shade = int(np.clip(rng.normal(150, 45), 40, 255))
        thick = rng.uniform(1.5, 2.6)
        frosted, frost_level = rng.uniform(0.07, 0.3), int(rng.uniform(120, 255))
        ys = np.linspace(0, long, 8)
        xs = x + lean * (ys / height) ** 2
        for shift in (-width, 0, width):
            points = [((px + shift) * fine, py * fine) for px, py in zip(xs, ys)]
            draws[0].line(points, fill=255, width=int(thick * fine))
            draws[2].line(points, fill=shade, width=int(thick * fine))
            draws[1].line(points[int(8 * (1 - frosted)) - 1:], fill=frost_level, width=int((thick + 0.6) * fine))
    image = Image.merge("RGB", (coverage, frost, tone)).resize((width, height), Image.LANCZOS)
    image.save(path, quality=88, method=6)


def fur_texture(path):
    """Bristles seen from their ends, tiling: R = how far out the bristle reaches here, G = frost, B = brightness."""
    from scipy.ndimage import gaussian_filter
    from scipy.spatial import cKDTree
    rng = np.random.default_rng(6)
    size, count = 256, 560
    grid = (np.stack(np.meshgrid(np.arange(size), np.arange(size)), -1).reshape(-1, 2) + 0.5) / size
    points = rng.random((count, 2))
    for _ in range(3):
        owner = cKDTree(points, boxsize=1).query(grid)[1]
        offset = (grid - points[owner] + 0.5) % 1 - 0.5
        points = (points + np.stack([np.bincount(owner, offset[:, k], count) for k in (0, 1)], 1) / np.maximum(np.bincount(owner, minlength=count), 1)[:, None] * 0.8) % 1
    distance, owner = cKDTree(points, boxsize=1).query(grid)
    long = np.clip(rng.normal(0.9, 0.09, count), 0.55, 1.0)
    clump = gaussian_filter(rng.normal(size=(size, size)), 22, mode="wrap")
    long = np.clip(long + 0.07 * (clump / clump.std())[(points[:, 1] * size).astype(int) % size, (points[:, 0] * size).astype(int) % size], 0.5, 1)
    height = long[owner] * (1 - 0.42 * np.clip(distance * np.sqrt(count) / 0.62, 0, 1) ** 1.6)
    frost, tone = rng.uniform(0.3, 1.0, count)[owner], np.clip(rng.normal(0.55, 0.2, count), 0.1, 1)[owner]
    image = np.stack([height, frost, tone], -1).reshape(size, size, 3)
    Image.fromarray((np.clip(gaussian_filter(image, (0.6, 0.6, 0), mode="wrap"), 0, 1) * 255).astype(np.uint8)).save(path, quality=92, method=6)


def light_proxy(x, y, z, height, tile, tiles, sides=16, rows=8):
    """A plain cone that stands in for one tree while baking. Its UVs fill one tile: u = direction, v = height."""
    size = size_class(height)
    a = np.linspace(0, 2 * np.pi, sides + 1)
    t = np.linspace(0, 1, rows + 1)
    r = radius_at(t, size)[:, None] * height * 0.88
    position = np.stack([x + r * np.cos(a), np.broadcast_to(y + height * (FOLIAGE_START + (FOLIAGE_END - FOLIAGE_START) * t)[:, None], (rows + 1, sides + 1)), z + r * np.sin(a)], -1)
    normal = np.broadcast_to(np.stack([np.cos(a) * 0.92, 0 * a + 0.38, np.sin(a) * 0.92], -1), position.shape)
    u, v = np.meshgrid(a / (2 * np.pi), t)
    pad = 0.06
    column, row = tile % tiles, tile // tiles
    uv = np.stack([(column + pad + (1 - 2 * pad) * u) / tiles, (row + pad + (1 - 2 * pad) * v) / tiles], -1)
    i = np.arange((rows + 1) * (sides + 1)).reshape(rows + 1, sides + 1)
    p, q, m, n = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
    return position.reshape(-1, 3), normal.reshape(-1, 3), uv.reshape(-1, 2), np.concatenate([np.stack([p, q, m], 1), np.stack([p, m, n], 1)])
