"""The chalets, the inn, the bakery and the church, built board by board."""
from __future__ import annotations

import numpy as np

import village_layout as layout
from village_kit import (BULB, GLASS, METAL, PAINT, SHINGLE, SNOW, STONE, STUCCO, WINDOW, WOOD, Builder, rgb, shade, smooth_noise,
                         smoothstep)

IRON, BRASS, CARVED = rgb("#1B1E1D"), rgb("#B98A3E"), rgb("#D9CBAE")
WARM = (1.0, 0.56, 0.22)  # linear light of a small filament bulb


class Scene(Builder):
    """A builder that also remembers lights and places where the page adds smoke, halos and light strings."""

    def __init__(self, seed=1):
        super().__init__(seed)
        self.lights, self.smoke, self.halos = [], [], []

    def light(self, p, watts, radius=0.06, colour=WARM, halo=0.0):
        self.lights.append(dict(at=self.world(*p), watts=watts, radius=radius, colour=colour))
        if halo:
            self.halos.append([*self.world(*p), halo])


# ---- parts -------------------------------------------------------------------------------------------------------------

def pane(b: Builder, outline, lit: bool, level=1.0, z=0.02, room=None):
    """A flat window pane. Lit panes show one of the 16 little rooms of the window texture."""
    outline = np.asarray(outline, float)
    low, high = outline.min(0), outline.max(0)
    t = (outline - low) / (high - low)
    room = int(b.rng.integers(16)) if room is None else room
    t = 0.03 + 0.94 * t
    uv = np.stack([(room % 4 + t[:, 0]) / 4, (room // 4 + 1 - t[:, 1]) / 4], 1)
    fan = [(0, i, i + 1) for i in range(1, len(outline) - 1)]
    colour = shade((1, 1, 1), level) if lit else rgb("#0C1318")
    b.add(np.column_stack([outline, np.full(len(outline), z)]), np.tile([0, 0, 1.0], (len(outline), 1)), uv, fan, colour,
          WINDOW if lit else GLASS)


def window(b: Builder, w, h, frame, lit=True, bars=(2, 3), shutters=None, louvred=False, trim=None, level=None, sill_snow=True, head=False, fine=False):
    """A window on a wall in the local plane z = 0; the origin is the middle of its lower edge."""
    level = b.rng.uniform(0.62, 1.0) if level is None else level
    pane(b, [(-w / 2, 0), (w / 2, 0), (w / 2, h), (-w / 2, h)], lit, level)
    if not b.faces_guest():
        for x in (-1, 0, 1):
            b.panel((x * w / 2, h / 2, 0.035), (0.07, h, 0.06), frame, PAINT, 0)
        for y in (0, h * 0.5, h):
            b.panel((0, y, 0.035), (w + 0.1, 0.07, 0.06), frame, PAINT, 0)
        if shutters is not None:
            for x in (-1, 1):
                b.panel((x * (w * 0.75 + 0.1), h / 2, 0.03), (w / 2, h, 0.05), shutters, PAINT, 0)
        return
    t = 0.055 if h < 1.3 else 0.07
    soft = 0.012 if fine else 0.0  # chamfers only pay off close to the guest
    for x in (-1, 1):
        b.panel((x * (w / 2 - t / 2 + 0.01), h / 2, 0.045), (t, h, 0.07), frame, PAINT, soft)
    for y in (t / 2 - 0.01, h - t / 2 + 0.01):
        b.panel((0, y, 0.045), (w, t, 0.07), frame, PAINT, soft)
    for i in range(1, bars[0]):
        b.panel((w * (i / bars[0] - 0.5), h / 2, 0.035), (0.045 if bars[0] == 2 else 0.03, h, 0.045), frame, PAINT, 0)
    for i in range(1, bars[1]):
        b.panel((0, h * i / bars[1], 0.032), (w, 0.028, 0.035), frame, PAINT, 0)
    if trim is not None:
        for x in (-1, 1):
            b.panel((x * (w / 2 + 0.05), h / 2 + 0.03, 0.03), (0.1, h + 0.16, 0.07), trim, PAINT, soft)
        b.panel((0, h + 0.06, 0.035), (w + 0.2, 0.13, 0.09), trim, PAINT, soft)
    if head:
        b.box((0, h + 0.2, 0.09), (w + 0.36, 0.08, 0.2), trim if trim is not None else frame, PAINT, 0.02, skip="-z")
        b.snow_pad((0, h + 0.24, 0.09), (w + 0.36, 0.2), 0.07, (7, 4))
    b.panel((0, -0.04, 0.1), (w + 0.22, 0.07, 0.2), trim if trim is not None else frame, PAINT, 0.015)
    if sill_snow:
        b.snow_pad((b.rng.normal(0, 0.02), -0.006, 0.11), ((w + 0.18) * b.rng.uniform(0.86, 1), 0.17), b.rng.uniform(0.05, 0.1), (6, 4))
    if shutters is not None:
        wide = w / 2 + 0.03
        for side in (-1, 1):
            with b.at(side * (w / 2 + wide / 2 + (0.11 if trim is not None else 0.05)), h / 2, 0.045, ry=side * b.rng.uniform(1, 7), rz=b.rng.normal(0, 0.4)):
                shutter(b, wide, h, shade(shutters, b.rng.uniform(0.9, 1.08)), louvred)


def shutter(b: Builder, w, h, colour, louvred):
    if louvred:
        for x in (-1, 1):
            b.panel((x * (w / 2 - 0.035), 0, 0), (0.07, h, 0.06), colour, PAINT, 0.012)
        for y in (-h / 2 + 0.04, 0, h / 2 - 0.04):
            b.panel((0, y, 0), (w - 0.1, 0.08, 0.05), colour, PAINT, 0.01)
        count = int(h / 0.105)
        for y in np.linspace(-h / 2 + 0.12, h / 2 - 0.12, count):
            if abs(y) > 0.055:
                with b.at(0, y, 0, rx=34):
                    b.box((0, 0, 0), (w - 0.12, 0.085, 0.016), colour, PAINT, 0, skip="-z,-x,+x,-y")
        return
    boards = 3
    for i in range(boards):
        b.panel(((i - 1) * w / boards, 0, 0), (w / boards - 0.014, h, 0.045), shade(colour, b.rng.uniform(0.88, 1.1)), PAINT, 0)
    for y in (-h * 0.32, h * 0.32):
        b.panel((0, y, 0.03), (w - 0.05, 0.075, 0.03), shade(colour, 0.94), PAINT, 0)


def door(b: Scene, w, h, leaf, frame, lamp=True):
    for x in (-1, 1):
        b.box((x * (w / 2 + 0.06), h / 2, 0.05), (0.13, h + 0.1, 0.13), frame, WOOD, 0.02, skip="-z")
    b.box((0, h + 0.07, 0.06), (w + 0.36, 0.16, 0.16), frame, WOOD, 0.025, skip="-z")
    boards = 4
    for i in range(boards):
        b.panel(((i - (boards - 1) / 2) * w / boards, h / 2, 0.03), (w / boards - 0.012, h, 0.05), shade(leaf, b.rng.uniform(0.92, 1.06)), PAINT, 0.01)
    with b.at(0, h * 0.62, 0.045):
        window(b, w * 0.44, h * 0.24, shade(leaf, 0.8), bars=(2, 2), sill_snow=False, level=0.9)
    b.ball((w * 0.36, h * 0.46, 0.1), 0.035, BRASS, METAL, 6, 4)
    with b.at(0, 0, 0.36):
        b.box((0, 0.03, 0), (w + 0.5, 0.16, 0.6), rgb("#8E877B"), STONE, 0.03, skip="-y")
        b.snow_pad((w * 0.38, 0.11, 0.1), (0.35, 0.4), 0.06, (5, 4))
    with b.at(0, h + 0.32, 0.02, rx=24):  # little porch roof
        b.box((0, 0, 0.36), (w + 0.62, 0.05, 0.8), frame, WOOD, 0.012)
        b.snow_pad((0, 0.02, 0.37), (w + 0.66, 0.84), 0.15, (9, 7), 0.2)
        b.icicles((-w / 2 - 0.25, -0.03, 0.76), (w / 2 + 0.25, -0.03, 0.76), 6, (0.05, 0.2), 0.016)
    for x in (-1, 1):
        b.cylinder((x * (w / 2 + 0.16), h - 0.25, 0.08), (x * (w / 2 + 0.16), h + 0.04, 0.56), 0.03, frame, sides=6)
    if lamp:
        with b.at(w / 2 + 0.34, h * 0.8, 0.14):
            wall_lantern(b, 1.0)


def wall_lantern(b: Scene, size=1.0, watts=7.0):
    """A small four-sided lantern hanging on a bracket; the origin is at the wall."""
    s = size
    b.tube([(0, 0.1 * s, -0.12 * s), (0, 0.19 * s, -0.02 * s), (0, 0.16 * s, 0.1 * s)], 0.014 * s, IRON, METAL, 5)
    with b.at(0, 0, 0.1 * s):
        lantern_head(b, 0.16 * s)
        b.light((0, -0.2 * s, 0.06 * s), watts * s * s, 0.05 * s)
        b.halos.append([*b.world(0, 0, 0), 0.35 * s])


def lantern_head(b: Builder, w, sides=8):
    """The glowing box with an iron cage and a hat of snow; the origin is the middle of the glass."""
    h = w * 1.45
    b.lathe([(w * 0.33, -h / 2), (w * 0.47, h / 2)], (1.0, 0.76, 0.45), BULB, 4)
    for a in range(4):
        c, s = np.cos(a * np.pi / 2), np.sin(a * np.pi / 2)
        b.cylinder((w * 0.36 * c, -h / 2, w * 0.36 * s), (w * 0.51 * c, h / 2, w * 0.51 * s), w * 0.05, IRON, METAL, 3, caps=False)
    b.lathe([(0, -h * 0.66), (w * 0.16, -h * 0.6), (w * 0.42, -h / 2), (w * 0.4, -h * 0.46)], IRON, METAL, 6)
    b.lathe([(w * 0.5, h * 0.48), (w * 0.66, h * 0.5), (w * 0.62, h * 0.57), (w * 0.22, h * 0.84), (w * 0.07, h * 1.0), (w * 0.1, h * 1.12), (0, h * 1.2)], IRON, METAL, 6)
    b.lathe([(w * 0.65, h * 0.57), (w * 0.64, h * 0.76), (w * 0.44, h * 0.98), (w * 0.14, h * 1.08), (0, h * 1.09)], (1, 1, 1), SNOW, sides, crease=180)


def plank_wall(b: Builder, y0, y1, half_width, colour, board=0.17, thickness=0.05, groove=0.022):
    """Horizontal boards on the local plane z = 0. half_width(y) gives the outline, so that gables are cut to shape."""
    rows = max(1, int(round((y1 - y0) / board)))
    tall = (y1 - y0) / rows
    for i in range(rows):
        low, high = y0 + i * tall, y0 + (i + 1) * tall
        levels = [(low, 0.0), (low + groove, thickness), (high - groove * 0.4, thickness * 0.94), (high, 0.0)]
        wa, wb = half_width(low), half_width(high)
        points = np.array([[(-(wa + (wb - wa) * (y - low) / tall), y, z) for y, z in levels],
                           [((wa + (wb - wa) * (y - low) / tall), y, z) for y, z in levels]])
        if wa < 0.05:
            continue
        up, down, out = [0, 0.8, 0.6], [0, -0.8, 0.6], [0, 0, 1.0]
        position = np.concatenate([points[:, [0, 1]], points[:, [1, 2]], points[:, [2, 3]]], 1)
        normal = np.tile(np.array([down, out, out, out, out, up]), (2, 1, 1))
        index = []
        for k in (0, 2, 4):
            index += [(k, 6 + k, 6 + k + 1), (k, 6 + k + 1, k + 1)]
        uv = position[..., :2] / np.array([2.0, 0.5]) + b.rng.random(2)
        b.add(position.reshape(-1, 3), normal.reshape(-1, 3), uv.reshape(-1, 2), index, shade(colour, b.rng.uniform(0.8, 1.14)), WOOD)


def roof_snow(b: Builder, half_width, pitch, z0, z1, ridge_y, thickness=0.32, grid=(35, 21)):
    """One thick blanket over both sides of a gable roof whose ridge runs along z."""
    nu, nv = grid
    ease = lambda n, k: np.sign(q := np.linspace(-1, 1, n)) * (1 - (1 - np.abs(q)) ** k)
    s, t = ease(nu, 1.7), ease(nv, 1.9)
    slope = np.tan(np.radians(pitch))
    wobble_u, wobble_v = smooth_noise(b.rng, (2, nv), (0, 1.6)), smooth_noise(b.rng, (nu, 2), (2.0, 0))
    lumps = smooth_noise(b.rng, (nu, nv), 2.4) * 0.42 + smooth_noise(b.rng, (nu, nv), 1.0) * 0.14
    S, T = np.meshgrid(s, t, indexing="ij")
    reach_u = half_width + 0.05 + 0.07 * np.where(S > 0, wobble_u[1][None], wobble_u[0][None])
    reach_v = (z1 - z0) / 2 + 0.09 + 0.06 * np.where(T > 0, wobble_v[:, 1:], wobble_v[:, :1])
    x, z = S * reach_u, (z0 + z1) / 2 + T * reach_v
    dx, dz = reach_u - np.abs(x), reach_v - np.abs(T * reach_v)
    round_ = 0.3
    edge = lambda d: np.sqrt(np.clip(1 - (1 - np.clip(d / round_, 0, 1)) ** 2, 0, 1))
    depth = thickness * edge(dx) * edge(dz) * (1 + lumps) * (1.08 - 0.25 * np.abs(S))
    surface = ridge_y - slope * (np.sqrt(x * x + 0.05) - 0.12)
    base = ridge_y - slope * np.abs(x)
    y = np.where(depth > 0.02, surface + depth, base) - 0.05 * smoothstep(0.18, 0.0, dx)
    out = np.sin(np.radians(pitch)) * depth * np.sign(x) * smoothstep(0, 0.5, np.abs(x)) * 0.7
    b.surface(np.stack([x + out, y, z], -1), (0.985, 0.99, 1.0), SNOW, flip=True)


def gable_roof(b: Scene, width, depth, eave_y, pitch, side=0.7, front=0.85, back=0.45, board=None, snow=0.34, icicles=True, grid=(35, 21)):
    """Two boarded slabs with rafters, barge boards, snow and icicles. The ridge runs along z."""
    board = rgb("#4A2F1E") if board is None else board
    a = np.radians(pitch)
    ridge_y = eave_y + np.tan(a) * width / 2
    half = width / 2 + side
    length = half / np.cos(a)
    z0, z1 = -depth / 2 - back, depth / 2 + front
    for sign in (-1, 1):
        with b.at(0, ridge_y, 0, rz=-sign * pitch):
            b.box((sign * length / 2, 0.06, (z0 + z1) / 2), (length, 0.11, z1 - z0), shade(board, 0.9), SHINGLE, 0.02, grain=2)
            for z in (z0, z1):  # barge board with a scalloped lower edge
                sweep = np.linspace(0, length, 13)
                lower = -0.17 - 0.035 * np.abs(np.sin(sweep / length * np.pi * 3))
                outline = np.concatenate([np.stack([sweep, np.full(13, 0.1)], 1), np.stack([sweep, lower], 1)[::-1]])
                outline[:, 0] *= sign
                with b.at(0, 0, z - (0.03 if z > 0 else 0.03)):
                    b.plate(outline[[0, 12, *range(13, 26)]], 0.06, board, WOOD)
            for z in np.arange(z0 + 0.3, z1 - 0.1, 0.62):  # rafter tails under the eaves
                b.box((sign * (length - 0.45), -0.05, z), (0.9, 0.13, 0.09), shade(board, 0.85), WOOD, 0, skip="+y")
    for x in (-0.5, -0.25, 0, 0.25, 0.5):  # purlins carrying the overhang
        y = eave_y + np.tan(a) * (width / 2 - abs(x) * width) - 0.11
        b.box((x * width, y, z1 / 2 + depth / 4 - 0.02), (0.15, 0.17, z1 - depth / 2 + 0.16), shade(board, 1.08), WOOD, 0.02)
    roof_snow(b, half * 1.0, pitch, z0, z1, ridge_y + 0.13, snow, grid)
    if icicles:
        edge = lambda sign: ridge_y - np.tan(a) * half + 0.02
        for sign in (-1, 1):
            for _ in range(3):
                z = b.rng.uniform(z0 + 0.4, z1 - 0.9)
                b.icicles((sign * half, edge(sign), z), (sign * half, edge(sign), min(z + b.rng.uniform(0.5, 1.6), z1 - 0.05)), 5, (0.08, 0.55), 0.024)
        for sign in (-1, 1):
            b.icicles((sign * half, edge(sign) - 0.1, z1), (sign * half * 0.55, edge(sign) + np.tan(a) * half * 0.45 - 0.1, z1), 5, (0.06, 0.36), 0.02)
    return ridge_y


def chimney(b: Scene, x, z, foot, top, size=0.5, colour="#B9AE9A"):
    b.box((x, (foot + top) / 2, z), (size, top - foot, size), rgb(colour), STUCCO, 0.03, skip="-y")
    b.box((x, top + 0.03, z), (size + 0.14, 0.09, size + 0.14), rgb("#8E877B"), STONE, 0.02)
    for dx in (-1, 1):
        for dz in (-1, 1):
            b.box((x + dx * size * 0.34, top + 0.17, z + dz * size * 0.34), (0.1, 0.2, 0.1), rgb("#6E4A3A"), STONE, 0.01, skip="-y,+y")
    b.box((x, top + 0.29, z), (size + 0.12, 0.06, size + 0.12), rgb("#77706A"), STONE, 0.015)
    b.snow_pad((x, top + 0.32, z), (size + 0.16, size + 0.16), 0.2, (8, 8), 0.12)
    b.snow_pad((x, foot + 0.1 + (top - foot) * 0.0, z + size * 0.5), (size * 1.7, size * 0.9), 0.34, (7, 6))
    b.smoke.append(b.world(x, top + 0.45, z))


def balcony(b: Scene, width, y, depth, colour, style=0, rail=0.72):
    """Carved balcony along the local plane z = 0."""
    b.box((0, y - 0.06, depth / 2), (width, 0.1, depth), shade(colour, 0.85), WOOD, 0.015)
    for x in np.linspace(-width / 2 + 0.25, width / 2 - 0.25, max(3, int(width / 1.5) + 1)):
        b.cylinder((x, y - 0.55, 0.02), (x, y - 0.12, depth * 0.78), 0.055, shade(colour, 0.8), sides=6)
        b.box((x, y - 0.16, depth * 0.46), (0.12, 0.13, depth * 0.95), shade(colour, 0.8), WOOD, 0.015)
    run = [((-width / 2, depth), (width / 2, depth)), ((-width / 2, 0.05), (-width / 2, depth)), ((width / 2, 0.05), (width / 2, depth))]
    for k, (p, q) in enumerate(run):
        p, q = np.array(p), np.array(q)
        long = np.linalg.norm(q - p)
        turn = 0 if k == 0 else (90 if k == 1 else 90)
        with b.at((p[0] + q[0]) / 2, y, (p[1] + q[1]) / 2, ry=turn):
            b.box((0, rail, 0), (long + 0.1, 0.07, 0.12), shade(colour, 1.05), WOOD, 0.018)
            b.box((0, 0.1, 0), (long, 0.05, 0.05), shade(colour, 0.9), WOOD, 0.01)
            count = int(long / 0.17)
            for i in range(count):
                x = (i + 0.5) / count * long - long / 2
                wide = long / count
                profile = {0: [0.42, 0.3, 0.42, 0.24, 0.42], 1: [0.44, 0.44, 0.2, 0.44, 0.44], 2: [0.3, 0.44, 0.44, 0.44, 0.3]}[style]
                ys = np.array([0.09, 0.24, 0.4, 0.54, rail - 0.03])
                right = np.stack([x + np.array(profile) * wide, ys], 1)
                left = np.stack([x - np.array(profile) * wide, ys], 1)[::-1]
                b.plate(np.concatenate([right, left]), 0.03, shade(colour, b.rng.uniform(0.85, 1.12)), WOOD)
            b.snow_pad((0, rail + 0.03, 0), (long + 0.1, 0.15), 0.09, (max(7, int(long * 4)), 4), 0.35)
    for x in (-width / 2, width / 2):
        b.box((x, y + rail / 2, depth), (0.1, rail + 0.08, 0.1), colour, WOOD, 0.015)
    b.snow_pad((width * 0.2, y - 0.01, depth * 0.62), (width * 0.5, depth * 0.55), 0.09, (9, 5))


def woodpile(b: Builder, length, height, colour=rgb("#8D6238")):
    """Split logs stacked along x, cut ends to +z."""
    r = 0.095
    for row in range(int(height / (r * 1.75))):
        for i in range(int(length / (2 * r)) - row % 2):
            x = -length / 2 + r + i * 2 * r + (row % 2) * r
            jitter = b.rng.normal(0, 0.012, 3)
            b.cylinder((x + jitter[0], r + row * r * 1.75 + jitter[1], -0.22), (x + jitter[0], r + row * r * 1.75 + jitter[1], 0.24 + jitter[2] * 3),
                       r * b.rng.uniform(0.82, 1), shade(colour, b.rng.uniform(0.75, 1.2)), WOOD, 6, caps=False)
            b.disc((x + jitter[0], r + row * r * 1.75 + jitter[1], 0.24 + jitter[2] * 3), r * 0.98, shade(rgb("#C79C66"), b.rng.uniform(0.8, 1.1)))
    b.snow_pad((0, height - 0.02, 0.0), (length + 0.12, 0.62), 0.16, (11, 6))


LETTERS = {  # strokes in a 1 x 1.4 cell
    "A": [[(0, 0), (.5, 1.4), (1, 0)], [(.2, .5), (.8, .5)]], "B": [[(0, 0), (0, 1.4), (.7, 1.4), (.9, 1.2), (.9, .92), (.7, .74), (0, .74)], [(.7, .74), (1, .52), (1, .2), (.75, 0), (0, 0)]],
    "C": [[(1, 1.2), (.75, 1.4), (.25, 1.4), (0, 1.1), (0, .3), (.25, 0), (.75, 0), (1, .2)]], "E": [[(.9, 1.4), (0, 1.4), (0, 0), (.9, 0)], [(0, .74), (.75, .74)]],
    "F": [[(.9, 1.4), (0, 1.4), (0, 0)], [(0, .74), (.75, .74)]], "G": [[(1, 1.2), (.75, 1.4), (.25, 1.4), (0, 1.1), (0, .3), (.25, 0), (.75, 0), (1, .2), (1, .62), (.6, .62)]],
    "H": [[(0, 0), (0, 1.4)], [(1, 0), (1, 1.4)], [(0, .72), (1, .72)]], "I": [[(.5, 0), (.5, 1.4)]], "K": [[(0, 0), (0, 1.4)], [(.95, 1.4), (0, .6)], [(.3, .85), (1, 0)]],
    "L": [[(0, 1.4), (0, 0), (.85, 0)]], "M": [[(0, 0), (.05, 1.4), (.55, .45), (1.05, 1.4), (1.1, 0)]], "N": [[(0, 0), (0, 1.4), (1, 0), (1, 1.4)]],
    "O": [[(.3, 0), (.75, 0), (1.05, .35), (1.05, 1.05), (.75, 1.4), (.3, 1.4), (0, 1.05), (0, .35), (.3, 0)]], "R": [[(0, 0), (0, 1.4), (.72, 1.4), (.95, 1.18), (.95, .88), (.72, .68), (0, .68)], [(.45, .68), (1, 0)]],
    "S": [[(.95, 1.2), (.72, 1.4), (.25, 1.4), (0, 1.18), (0, .92), (.22, .74), (.75, .66), (1, .46), (1, .2), (.75, 0), (.25, 0), (0, .2)]], "T": [[(.5, 0), (.5, 1.4)], [(0, 1.4), (1, 1.4)]],
    "Z": [[(.02, 1.4), (1, 1.4), (0, 0), (1, 0)]],
}


def lettering(b: Builder, text, height, colour, layer=METAL, weight=0.16, thickness=0.05, bevel=0.012, spacing=0.42):
    """Hand-cut letters standing on y = 0, centred on x = 0, front at z = thickness. Returns their total width."""
    scale = height / 1.4
    advance = {c: (0.0 if c == "I" else 1.0) + spacing for c in LETTERS} | {" ": 0.75}
    total = sum(advance[c] for c in text) - spacing
    x, step = -total / 2, 0
    for c in text:
        for stroke in LETTERS.get(c, []):
            p = np.array(stroke, float)
            if c == "I":
                p[:, 0] -= 0.5
            p[:, 0] += x
            outline = stroke_outline(p * scale, weight * scale)
            for ring in outline:  # strokes overlap, so each one is a hair thicker than the last
                step += 1
                b.plate(ring, thickness + 0.0015 * (step % 5), colour, layer, bevel)
        x += advance[c]
    return total * scale


def stroke_outline(p, weight):
    """Turns a polyline into plates: one mitred band per open stroke, two halves for a closed one."""
    closed = np.allclose(p[0], p[-1])
    if closed:
        middle = len(p) // 2
        return stroke_outline(p[:middle + 1], weight) + stroke_outline(p[middle:], weight)
    d = np.diff(p, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    corner = np.vstack([n[:1], n[:-1] + n[1:], n[-1:]])
    corner[1:-1] /= np.maximum(np.sum(corner[1:-1] * n[1:], 1, keepdims=True), 0.45)
    q = p.copy()
    q[0] -= d[0] * weight * 0.5
    q[-1] += d[-1] * weight * 0.5
    return [np.vstack([q + corner * weight / 2, (q - corner * weight / 2)[::-1]])]


CAT = [(-.62, 0), (.5, 0), (.62, .1), (.62, .5), (.58, .62), (.66, .74), (.66, .98), (.58, .86), (.46, .86), (.38, .98), (.36, .74), (.3, .56), (.1, .48), (-.3, .46),
       (-.5, .4), (-.62, .3), (-.72, .42), (-.7, .66), (-.8, .82), (-.92, .78), (-.86, .66), (-.86, .4), (-.76, .14)]


# ---- buildings ------------------------------------------------------------------------------------------------------------

def chalet(b: Scene, h: layout.House):
    """A plastered ground floor, a timber floor with a carved balcony and a wide snowy roof. Local +Z is the front."""
    rng = b.rng
    w, d = h.width, h.depth
    stucco, timber, shutters = rgb(h.walls), rgb(h.timber), rgb(h.shutters)
    frame = CARVED
    eave = h.storey + h.upper
    slope = np.tan(np.radians(h.pitch))

    b.box((0, h.storey / 2 - 0.1, 0), (w, h.storey + 0.2, d), stucco, STUCCO, 0.05, skip="-y,+y")
    b.box((0, 0.12, 0), (w + 0.12, 0.62, d + 0.12), rgb("#9A9184"), STONE, 0.05, skip="-y")
    over = 0.07
    gable = lambda y: w / 2 + over if y <= eave else max(0.0, (eave + slope * w / 2 - y) / slope)
    for turn, reach, far in ((0, d / 2, None), (180, d / 2, None), (90, w / 2, d), (-90, w / 2, d)):
        with b.at(0, 0, 0, ry=turn):
            with b.at(0, 0, reach + over - 0.03):
                if far is None:
                    plank_wall(b, h.storey, eave + slope * w / 2, gable, timber)
                else:
                    plank_wall(b, h.storey, eave + 0.02, lambda y: d / 2 + over, timber)
            b.box((0, h.storey, reach + over - 0.02), ((w if far is None else d) + 0.3, 0.2, 0.18), shade(timber, 0.88), WOOD, 0.03)
    for x in (-1, 1):
        for z in (-1, 1):
            b.box((x * (w / 2 + over), (h.storey + eave) / 2 + 0.03, z * (d / 2 + over)), (0.17, h.upper + 0.05, 0.17), shade(timber, 0.95), WOOD, 0.025)

    ridge = gable_roof(b, w, d, eave, h.pitch, side=0.62 + 0.03 * w, front=0.95, board=shade(timber, 0.9), snow=0.3 + 0.012 * w)
    side = -1 if h.seed % 2 else 1
    cx = side * w * 0.2
    chimney(b, cx, -d * 0.16, ridge - slope * w * 0.2 - 0.2, ridge + 0.5, 0.46 + 0.02 * w)

    # Front: a door and windows below, the balcony with its glazed door above, a tiny window under the ridge.
    front = d / 2
    tall = min(1.05, h.storey * 0.5)
    lit = lambda chance=0.72: bool(rng.random() < chance)
    big = h.name in ("inn", "bakery")
    with b.at(0, 0, front):
        door_x = 0 if h.name == "inn" else side * w * 0.2
        with b.at(door_x, 0.1, 0):
            door(b, 0.86 if not big else 1.05, min(1.75, h.storey - 0.5), shutters, timber)
        spots = {"inn": (-2.45, 2.45), "bakery": (door_x - side * 1.95,)}.get(h.name, (door_x - side * w * 0.42,))
        for x in spots:
            wide = 1.5 if big else 0.95
            with b.at(x, h.storey * 0.34, 0):
                window(b, wide, tall * 1.12, frame, True, (4 if big else 2, 3), None if big else shutters, trim=shade(stucco, 1.12), level=1.0 if big else None)
                if h.name == "bakery":
                    awning(b, wide + 0.5, tall * 1.12 + 0.18)
    with b.at(0, 0, front + over):
        balcony(b, w * 0.94, h.storey + 0.12, 0.72, shade(timber, 1.12), h.seed % 3)
        upper = min(1.15, h.upper * 0.62)
        for x, wide in ((-w * 0.3, 0.72), (0, 0.8), (w * 0.3, 0.72)):
            with b.at(x, h.storey + (0.16 if x == 0 else 0.42), 0.01):
                window(b, wide, upper * (1.25 if x == 0 else 0.95), frame, lit(), (2, 3), shutters if x else None, sill_snow=x != 0)
        with b.at(0, eave + slope * w * 0.5 * 0.34, 0.01):
            window(b, 0.52, 0.5, frame, lit(0.6), (2, 2), shutters if w > 5 else None)

    # Sides and back.
    for turn, reach, long in ((90, w / 2, d), (-90, w / 2, d), (180, d / 2, w)):
        with b.at(0, 0, 0, ry=turn):
            for x in (-long * 0.26, long * 0.26):
                with b.at(x, h.storey * 0.36, reach):
                    window(b, 0.82, tall, frame, lit(0.55), (2, 3), shutters, trim=shade(stucco, 1.12))
                with b.at(x, h.storey + 0.42, reach + over + 0.01):
                    window(b, 0.72, min(0.95, h.upper * 0.55), frame, lit(0.5), (2, 2), shutters)

    if big:  # the name board hangs on the front of the balcony
        text, colour, size = ("GASTHOF", "#1F3B33", 0.36) if h.name == "inn" else ("BACKEREI", "#5A1422", 0.3)
        with b.at(0, h.storey + 0.3, front + over + 0.8):
            b.box((0, 0.13, 0), (size * 9.6, size * 1.65, 0.06), rgb(colour), PAINT, 0.02, skip="-z")
            b.snow_pad((0, 0.13 + size * 0.82, 0), (size * 9.6, 0.12), 0.07, (13, 4), 0.4)
            with b.at(0, 0.13 - size / 2, 0.03):
                lettering(b, text, size, BRASS, METAL, thickness=0.035, bevel=0.008)
                if h.name == "bakery":  # the umlaut
                    for dx in (-0.055, 0.055):
                        b.panel((-3.86 * size / 1.4 + dx, size * 1.16, 0.015), (0.045, 0.045, 0.035), BRASS, METAL, 0.008)
        for x in (-size * 3.9, size * 3.9):
            with b.at(x, h.storey + 1.02, front + over + 0.78):
                wall_lantern(b, 0.8, watts=3)
    if h.name in ("clockmaker", "doctor", "weaver", "postman"):
        with b.at(-side * (w / 2 + 0.36), 0.02, -0.2, ry=-side * 90):
            woodpile(b, 2.2, 0.95)
    if h.name in ("postman", "woodcutter"):
        with b.at(side * w * 0.46, 0.05, front + 0.62, rz=-side * 7, rx=-9):  # skis leaning at the wall
            for x in (-0.07, 0.07):
                b.plate([(x - .04, 0), (x + .04, 0), (x + .04, 1.5), (x + .012, 1.68), (x - .012, 1.68), (x - .04, 1.5)], 0.025, rgb("#A8392B"), PAINT)
    return ridge


def awning(b: Builder, width, y):
    """A striped shop awning with a snow cushion."""
    stripes = int(width / 0.19)
    for i in range(stripes):
        x0, x1 = width * (i / stripes - 0.5), width * ((i + 1) / stripes - 0.5)
        colour = rgb("#A32A28") if i % 2 else rgb("#E9DFC9")
        s = np.linspace(0, 1, 5)
        drop = np.array([(z, yy) for z, yy in zip(0.72 * s, -0.42 * s ** 1.25)] + [(0.725, -0.55)])
        b.surface(np.array([[(x, y + dy, 0.02 + dz) for dz, dy in drop] for x in (x0, x1)]), colour, PAINT, flip=True)
    with b.at(0, y - 0.13, 0.3, rx=27):
        b.snow_pad((0, 0, 0), (width * 0.97, 0.5), 0.12, (13, 6))


def church(b: Scene):
    """White plaster, a steep nave and a slim onion spire with a clock that is always early."""
    plaster, timber, copper = rgb("#EAE4D6"), rgb("#4A2F1E"), rgb("#5E8574")
    t, high = 2.3, 6.3  # tower side and height
    with b.at(0, 0, -3.5):
        w, d, eave = 3.7, 4.6, 2.7
        b.box((0, eave / 2 - 0.1, 0), (w, eave + 0.2, d), plaster, STUCCO, 0.05, skip="-y,+y")
        b.box((0, 0.1, 0), (w + 0.14, 0.6, d + 0.14), rgb("#9A9184"), STONE, 0.05, skip="-y")
        gable = np.array([(-w / 2, eave), (w / 2, eave), (0, eave + w / 2 * np.tan(np.radians(48)))])
        for turn in (0, 180):
            with b.at(0, 0, 0, ry=turn):
                with b.at(0, 0, d / 2 - 0.05):
                    b.plate(gable, 0.05, plaster, STUCCO)
        gable_roof(b, w, d, eave, 48, side=0.34, front=0.25, back=0.3, board=timber, snow=0.26)
        for turn in (90, -90):
            with b.at(0, 0, 0, ry=turn):
                for x in (-1.5, 0, 1.5):
                    with b.at(x, 0.95, w / 2):
                        arched_window(b, 0.5, 1.3, plaster)
                for x in (-0.75, 0.75):  # buttresses
                    b.box((x, 0.75, w / 2 + 0.1), (0.26, 1.7, 0.36), plaster, STUCCO, 0.03)
                    b.snow_pad((x, 1.6, w / 2 + 0.12), (0.3, 0.36), 0.1, (5, 5))
    b.box((0, high / 2 - 0.1, 0), (t, high + 0.2, t), plaster, STUCCO, 0.05, skip="-y,+y")
    b.box((0, 0.12, 0), (t + 0.16, 0.7, t + 0.16), rgb("#9A9184"), STONE, 0.05, skip="-y")
    for y in (2.6, 4.35):
        b.box((0, y, 0), (t + 0.12, 0.1, t + 0.12), rgb("#CFC3AC"), STUCCO, 0.03)
        for turn in range(4):
            with b.at(0, 0, 0, ry=turn * 90):
                b.snow_pad((0, y + 0.05, t / 2 + 0.03), (t + 0.1, 0.1), 0.05, (9, 3), 0.4)
    for turn in range(4):
        with b.at(0, 0, 0, ry=turn * 90):
            for x in (-1, 1):  # painted corner stones
                for i, y in enumerate(np.arange(0.6, high - 0.2, 0.36)):
                    wide = 0.3 if i % 2 else 0.2
                    b.panel((x * (t / 2 - wide / 2 + 0.012), y, t / 2), (wide, 0.3, 0.035), rgb("#B9A98C"), STUCCO, 0)
            with b.at(0, 4.62, t / 2):
                arched_window(b, 0.82, 1.2, plaster, lit=True, level=0.5, louvres=True)
            if turn < 2:
                with b.at(0, 3.45, t / 2):
                    clock(b, 0.56)
            if turn in (1, 3):
                with b.at(0, 1.2, t / 2):
                    arched_window(b, 0.42, 0.95, plaster)
    b.light((0, 5.2, 0), 3)
    with b.at(0, 0.1, t / 2):  # portal
        b.plate([(-.62, 0), (.62, 0), (.62, 1.25), (.45, 1.6), (0, 1.86), (-.45, 1.6), (-.62, 1.25)], 0.09, rgb("#A99A80"), STONE, 0.02)
        with b.at(0, 0, 0.06):
            b.plate([(-.46, 0), (.46, 0), (.46, 1.2), (.33, 1.46), (0, 1.66), (-.33, 1.46), (-.46, 1.2)], 0.06, rgb("#6B2A20"), PAINT, 0.02)
            b.box((0, 0.8, 0.065), (0.03, 1.56, 0.02), rgb("#2E1510"), PAINT, 0.005)
            for x in (-0.1, 0.1):
                b.ball((x, 0.75, 0.09), 0.035, BRASS, METAL, 6, 4)
        b.box((0, -0.02, 0.32), (1.6, 0.16, 0.6), rgb("#8E877B"), STONE, 0.03)
        for x in (-0.86, 0.86):
            with b.at(x, 1.35, 0.1):
                wall_lantern(b, 0.95)

    # Cornice, skirt roof, onion, lantern, spire.
    b.box((0, high + 0.06, 0), (t + 0.3, 0.16, t + 0.3), rgb("#D8CDB6"), STUCCO, 0.05)
    with b.at(0, high + 0.12, 0, ry=22.5):
        onion = np.array([(1.42, 0), (1.34, 0.08), (1.02, 0.34), (0.76, 0.7), (0.58, 1.05), (0.56, 1.2), (0.7, 1.42), (0.86, 1.68), (0.88, 1.92), (0.78, 2.2), (0.56, 2.5),
                          (0.33, 2.78), (0.19, 3.06), (0.1, 3.45), (0.05, 3.95), (0.03, 4.3)])
        b.lathe(onion, copper, METAL, 24, crease=60)
        for k in range(8):  # standing seams
            a = np.radians(k * 45)
            b.tube([(r * 1.01 * np.cos(a), y, r * 1.01 * np.sin(a)) for r, y in onion[1:-3]], 0.022, shade(copper, 0.8), METAL, 3, cap=False)
        clinging_snow(b, onion, 0.02, 0.75, 0.14)
        clinging_snow(b, onion, 1.95, 2.95, 0.09)
    top = high + 4.4
    b.ball((0, top + 0.08, 0), 0.13, BRASS, METAL, 10, 7)
    b.cylinder((0, top, 0), (0, top + 0.75, 0), 0.018, BRASS, METAL, 5)
    with b.at(0, top + 0.5, 0, ry=-38):  # the weather vane is not a cockerel
        b.plate(np.array(CAT) * 0.46, 0.025, BRASS, METAL, 0.006)


def clinging_snow(b: Builder, profile, low, high, thickness, sides=28):
    """Snow that sticks to a turned roof between two heights, with a ragged edge and most of it on the weather side."""
    angle = np.linspace(0, 2 * np.pi, sides + 1)
    ragged = smooth_noise(b.rng, (sides,), 1.2)
    ragged = np.append(ragged, ragged[0])
    weather = 0.62 + 0.38 * np.cos(angle - 1.2) + 0.25 * ragged
    rows = []
    for t in np.linspace(0, 1, 7):
        y = low + (high - low) * (0.42 * (1.25 - weather) * (1 - t) + t)
        r = np.interp(y, profile[:, 1], profile[:, 0])
        swell = thickness * np.sqrt(max(1 - (2 * t - 1) ** 4, 0)) * np.clip(weather, 0.15, 1.2)
        rows.append(np.stack([(r + swell - 0.015) * np.cos(angle), y + swell * 0.6, (r + swell - 0.015) * np.sin(angle)], 1))
    b.surface(np.array(rows).transpose(1, 0, 2), (1, 1, 1), SNOW, wrap_u=True, flip=True)


def arched_window(b: Builder, w, h, stone, lit=True, level=0.75, louvres=False):
    arch = np.linspace(0, np.pi, 9)
    outline = np.concatenate([[(-w / 2, 0), (w / 2, 0)], np.stack([w / 2 * np.cos(arch), h - w / 2 + w / 2 * np.sin(arch)], 1)])
    pane(b, outline, lit, level)
    path = np.concatenate([[(-w / 2, 0)], outline[2:][::-1], [(w / 2, 0)]])
    b.tube(np.column_stack([path, np.full(len(path), 0.03)]), 0.05, shade(stone, 0.92), STUCCO, 5)
    b.box((0, -0.03, 0.06), (w + 0.2, 0.07, 0.14), shade(stone, 0.92), STUCCO, 0.02)
    b.snow_pad((0, 0.0, 0.07), (w + 0.12, 0.12), 0.06, (6, 4))
    if louvres:
        for y in np.arange(0.1, h - 0.1, 0.15):
            half = w / 2 if y < h - w / 2 else np.sqrt(max((w / 2) ** 2 - (y - h + w / 2) ** 2, 0))
            with b.at(0, y, 0.04, rx=35):
                b.box((0, 0, 0), (2 * half, 0.11, 0.02), rgb("#5A3A24"), WOOD, 0, skip="-z")
    else:
        b.box((0, h / 2, 0.035), (0.03, h, 0.03), IRON, METAL, 0.006)
        for y in np.arange(0.26, h - 0.15, 0.27):
            b.box((0, y, 0.032), (w, 0.022, 0.025), IRON, METAL, 0.005)


def clock(b: Builder, r):
    """It is a few minutes to midnight, here too."""
    circle = lambda q, n=28: [(q * np.cos(a), q * np.sin(a)) for a in np.linspace(0, 2 * np.pi, n, endpoint=False)]
    b.plate(circle(r + 0.07), 0.05, BRASS, METAL, 0.02)
    with b.at(0, 0, 0.035):
        b.plate(circle(r), 0.022, (0.31, 0.255, 0.16), BULB)
        with b.at(0, 0, 0.022):
            for k in range(12):
                with b.at(0, 0, 0, rz=-30 * k):
                    b.panel((0, r * 0.84, 0.006), (0.055 if k % 3 == 0 else 0.03, r * 0.2, 0.012), IRON, PAINT, 0)
            for angle, long, wide in ((-(11 + 56 / 60) * 30, 0.52, 0.06), (-56 * 6, 0.8, 0.042)):
                with b.at(0, 0, 0.014, rz=angle):
                    b.plate([(-wide / 2, -0.09), (wide / 2, -0.09), (wide / 2, r * long * 0.8), (0, r * long), (-wide / 2, r * long * 0.8)], 0.014, IRON, METAL)
            b.ball((0, 0, 0.03), 0.045, BRASS, METAL, 8, 4)


def build_houses() -> dict[str, Scene]:
    """One scene per building, so that light map charts can be packed building by building."""
    scenes = {}
    for h in layout.HOUSES:
        b = Scene(h.seed)
        with b.at(h.x, layout.GROUND_Y, h.z, ry=h.turn):
            chalet(b, h)
        scenes[h.name] = b
    b = Scene(40)
    x, z, turn = layout.CHURCH
    with b.at(x, layout.GROUND_Y, z, ry=turn):
        church(b)
    scenes["church"] = b
    return scenes
